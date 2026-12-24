"""
GR Saúde — servidor do sistema de clínicas (agenda, pacientes, prontuário, financeiro).

Mesmo banco SQLite do servidor (LG_BANCO=1), tabelas próprias cl_*. Cada clínica é uma "empresa"
(código em cl_empresas ou em ferramentas/aws/clinica.txt). Demonstrações: cada visitante ganha uma
clínica de exemplo só dele (demo-xxxx), apagada depois de 3 dias.

Perfis: adm (tudo), recepcao (tudo menos prontuário), prof (tudo menos financeiro).
Dados de saúde: o prontuário (col "evolucoes") nunca é enviado para a recepção.

Rotas (prefixo /api/clinica/):
  GET  entrada?e=            nome da clínica e se falta o 1º administrador
  POST primeiro              {e, nome, usuario, senha}
  POST entrar                {e?, usuario, senha, captcha…, aceite?, codigo?}
  POST demo                  cria uma clínica de demonstração e entra como administrador
  POST sair
  GET  dados                 tudo o que o perfil pode ver + seq
  GET  mudancas?desde=N      o que mudou desde N
  POST gravar                {docs:[{col,id,json}|{col,id,apagar:true}]}
  GET/POST usuarios          (adm) listar / salvar / {acao:'remover', id}
  POST minha-senha           {atual, nova}
  POST nova-clinica          (master LegislaGov) {codigo, nome}
"""
import hashlib
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta

import lgapi

PASTA = os.path.dirname(os.path.abspath(__file__))
ARQ_EMPRESAS = os.path.join(PASTA, "ferramentas", "aws", "clinica.txt")
COLS = ("config", "profissionais", "procedimentos", "convenios", "pacientes", "agenda", "evolucoes", "financeiro", "tarefas")
SEM = {"recepcao": {"evolucoes"}, "prof": {"financeiro"}, "adm": set()}
PERFIS = {"adm": "Administrador", "recepcao": "Recepção", "prof": "Profissional"}
SESSAO_DIAS = 30
SENHA_MIN = 8
DEMO_DIAS = 3
_estado = {"pronto": False, "lidas": 0.0, "empresas": set(), "limpeza": 0.0}


# hash da senha de teste do modelo GR Saúde (a senha não fica no código)
_MODELO_SENHA_H = "38350a7842a28b669b1ec2f69b0a38785d878f72bf3ca9f1a21cfa6c37247022"


def _db():
    c = lgapi._db()
    if not _estado["pronto"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS cl_docs(empresa TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, json TEXT,
            seq INTEGER NOT NULL, apagado INTEGER NOT NULL DEFAULT 0, quando REAL, por TEXT, PRIMARY KEY(empresa, col, id));
        CREATE INDEX IF NOT EXISTS ix_cl_docs_seq ON cl_docs(empresa, seq);
        CREATE TABLE IF NOT EXISTS cl_seq(empresa TEXT PRIMARY KEY, seq INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS cl_usuarios(empresa TEXT NOT NULL, id TEXT PRIMARY KEY, usuario TEXT NOT NULL, nome TEXT NOT NULL,
            perfil TEXT NOT NULL, prof TEXT NOT NULL DEFAULT '', senha TEXT NOT NULL, falhas INTEGER NOT NULL DEFAULT 0,
            janela REAL NOT NULL DEFAULT 0, bloqueio REAL NOT NULL DEFAULT 0, criado REAL, UNIQUE(empresa, usuario));
        CREATE TABLE IF NOT EXISTS cl_sess(token TEXT PRIMARY KEY, empresa TEXT NOT NULL, usuario_id TEXT NOT NULL, expira REAL NOT NULL, criado REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS cl_empresas(codigo TEXT PRIMARY KEY, nome TEXT, bloqueada REAL, motivo TEXT, criado REAL, por TEXT);
        """)
        _estado["pronto"] = True
    if time.time() - _estado["limpeza"] > 3600:   # demonstrações vencidas e sessões velhas
        _estado["limpeza"] = time.time()
        lim = time.time() - DEMO_DIAS * 86400
        velhas = [r[0] for r in c.execute("SELECT codigo FROM cl_empresas WHERE codigo LIKE 'demo-%' AND criado < ?", (lim,))]
        for e in velhas:
            for t in ("cl_docs", "cl_seq", "cl_usuarios", "cl_sess"):
                c.execute(f"DELETE FROM {t} WHERE empresa=?", (e,))
            c.execute("DELETE FROM cl_empresas WHERE codigo=?", (e,))
        c.execute("DELETE FROM cl_sess WHERE expira < ?", (time.time(),))
        _estado["lidas"] = 0
    return c


def empresas():
    if time.time() - _estado["lidas"] > 20:
        cods = set()
        try:
            with open(ARQ_EMPRESAS, encoding="utf-8") as f:
                for linha in f:
                    p = linha.split("#", 1)[0].split()
                    if p and re.fullmatch(r"[a-z0-9-]{3,40}", p[0]):
                        cods.add(p[0])
        except OSError:
            pass
        try:
            cods |= {r[0] for r in _db().execute("SELECT codigo FROM cl_empresas")}
        except Exception:
            pass
        _estado.update(empresas=cods, lidas=time.time())
    return _estado["empresas"]


def _bloqueada(c, e):
    return bool(c.execute("SELECT 1 FROM cl_empresas WHERE codigo=? AND bloqueada IS NOT NULL", (e,)).fetchone())


def _resumo(token):
    return hashlib.sha256(("clinica:" + str(token)).encode()).hexdigest()


def _prox_seq(c, e):
    c.execute("INSERT INTO cl_seq(empresa, seq) VALUES(?, 1) ON CONFLICT(empresa) DO UPDATE SET seq = seq + 1", (e,))
    return c.execute("SELECT seq FROM cl_seq WHERE empresa=?", (e,)).fetchone()[0]


def _put(c, e, col, obj, por=""):
    c.execute("INSERT OR REPLACE INTO cl_docs(empresa, col, id, json, seq, apagado, quando, por) VALUES(?,?,?,?,?,0,?,?)",
              (e, col, obj["id"], json.dumps(obj, ensure_ascii=False), _prox_seq(c, e), time.time(), por))


def _docs(c, e, col):
    out = []
    for r in c.execute("SELECT json FROM cl_docs WHERE empresa=? AND col=? AND apagado=0", (e, col)):
        try:
            out.append(json.loads(r["json"]))
        except Exception:
            pass
    return out


# ---------------------------------------------------------------- sessões e login
def _criar_sessao(c, e, uid):
    token = secrets.token_urlsafe(32)
    c.execute("INSERT INTO cl_sess VALUES(?,?,?,?,?)", (_resumo(token), e, uid, time.time() + SESSAO_DIAS * 86400, time.time()))
    return token


def _sessao_de(u):
    return {"uid": u["id"], "nome": u["nome"], "usuario": u["usuario"], "perfil": u["perfil"], "prof": u["prof"] or ""}


def sessao(c, token):
    if not token:
        return None
    r = c.execute("SELECT * FROM cl_sess WHERE token=?", (_resumo(token),)).fetchone()
    if not r or r["expira"] < time.time() or r["empresa"] not in empresas() or _bloqueada(c, r["empresa"]):
        return None
    if r["usuario_id"].startswith("master:"):
        import lgacesso
        return {"empresa": r["empresa"], "uid": r["usuario_id"], "perfil": "adm", "prof": "", "master": True,
                "nome": lgacesso.MASTERS.get(r["usuario_id"][7:], "GR") + " (GR Software)", "usuario": r["usuario_id"][7:]}
    u = c.execute("SELECT * FROM cl_usuarios WHERE empresa=? AND id=?", (r["empresa"], r["usuario_id"])).fetchone()
    if not u:
        return None
    return {"empresa": r["empresa"], **_sessao_de(u)}


def entrada(c, e):
    cfg = next(iter(_docs(c, e, "config")), {}) or {}
    tem = c.execute("SELECT 1 FROM cl_usuarios WHERE empresa=? AND perfil='adm' LIMIT 1", (e,)).fetchone()
    return {"ok": True, "empresa": e, "nome": cfg.get("nome") or "", "primeiroAcesso": not tem}


def _login_ok(login):
    return bool(re.fullmatch(r"[A-Za-zÀ-ÿ0-9._@-]{2,40}", login or ""))


def primeiro(c, e, nome, login, senha):
    if c.execute("SELECT 1 FROM cl_usuarios WHERE empresa=? AND perfil='adm' LIMIT 1", (e,)).fetchone():
        return 409, {"ok": False, "erro": "O administrador já foi criado. Entre com o usuário e a senha."}
    login = str(login or "").strip().lower()
    if not _login_ok(login):
        return 400, {"ok": False, "erro": "Usuário: de 2 a 40 letras ou números, sem espaço."}
    if len(str(senha or "")) < SENHA_MIN:
        return 400, {"ok": False, "erro": f"A senha precisa ter pelo menos {SENHA_MIN} caracteres."}
    uid = "u" + secrets.token_hex(6)
    c.execute("INSERT INTO cl_usuarios(empresa, id, usuario, nome, perfil, prof, senha, criado) VALUES(?,?,?,?, 'adm', '', ?, ?)",
              (e, uid, login, str(nome or login).strip()[:60], lgapi.hash_senha(senha), time.time()))
    u = c.execute("SELECT * FROM cl_usuarios WHERE id=?", (uid,)).fetchone()
    return 200, {"ok": True, "empresa": e, "token": _criar_sessao(c, e, uid), "sessao": _sessao_de(u)}


def entrar(c, e, login, senha):
    login = str(login or "").strip().lower()
    import lgacesso
    if login in lgacesso.MASTERS and lgacesso.master(login, senha):
        if e not in empresas():
            lista = sorted(x for x in empresas() if not x.startswith("demo-"))
            e = lista[0] if lista else ""
        if not e:
            return 404, {"ok": False, "erro": "Nenhuma clínica cadastrada. Crie uma pela demonstração ou pela Central."}
        uid = "master:" + login
        return 200, {"ok": True, "empresa": e, "token": _criar_sessao(c, e, uid),
                     "sessao": {"uid": uid, "nome": lgacesso.MASTERS[login] + " (GR Software)", "usuario": login, "perfil": "adm", "prof": ""}}
    q = "SELECT * FROM cl_usuarios WHERE usuario=?" + (" AND empresa=?" if e else "")
    u = c.execute(q, (login, e) if e else (login,)).fetchone()
    agora = time.time()
    if not u or u["empresa"] not in empresas():
        lgapi.hash_senha("x")
        return 401, {"ok": False, "erro": "Usuário ou senha incorretos."}
    if _bloqueada(c, u["empresa"]):
        return 423, {"ok": False, "erro": "O acesso desta clínica está suspenso. Fale com a GR Software."}
    if u["bloqueio"] > agora:
        return 429, {"ok": False, "erro": f"Muitas tentativas erradas. Tente de novo em {int((u['bloqueio'] - agora) // 60) + 1} minuto(s)."}
    if not lgapi.confere_senha(str(senha or ""), u["senha"]):
        dentro = agora - u["janela"] < 900
        falhas = (u["falhas"] if dentro else 0) + 1
        bloq = agora + 1800 if falhas >= 5 else 0
        c.execute("UPDATE cl_usuarios SET falhas=?, janela=?, bloqueio=? WHERE id=?", (falhas, u["janela"] if dentro else agora, bloq, u["id"]))
        return (429 if bloq else 401), {"ok": False, "erro": "Muitas tentativas erradas. Espere 30 minutos." if bloq else "Usuário ou senha incorretos."}
    c.execute("UPDATE cl_usuarios SET falhas=0, bloqueio=0 WHERE id=?", (u["id"],))
    return 200, {"ok": True, "empresa": u["empresa"], "token": _criar_sessao(c, u["empresa"], u["id"]), "sessao": _sessao_de(u)}


# ---------------------------------------------------------------- dados
def _cols(s):
    return [x for x in COLS if x not in SEM.get(s["perfil"], set(COLS))]


def dados(c, s):
    e = s["empresa"]
    seq = c.execute("SELECT seq FROM cl_seq WHERE empresa=?", (e,)).fetchone()
    return {"ok": True, "seq": seq[0] if seq else 0, "sessao": {k: s[k] for k in ("nome", "perfil", "prof", "usuario", "uid")},
            "empresa": e, "demo": e.startswith("demo-"), "cols": {col: _docs(c, e, col) for col in _cols(s)}}


def mudancas(c, s, desde):
    e, ok = s["empresa"], set(_cols(s))
    seq = c.execute("SELECT seq FROM cl_seq WHERE empresa=?", (e,)).fetchone()
    seq = seq[0] if seq else 0
    docs = []
    for r in c.execute("SELECT col, id, json, apagado FROM cl_docs WHERE empresa=? AND seq>? ORDER BY seq LIMIT 2000", (e, desde)):
        if r["col"] in ok:
            docs.append({"col": r["col"], "id": r["id"], "apagado": bool(r["apagado"]), "json": None if r["apagado"] else json.loads(r["json"])})
    return {"ok": True, "seq": seq, "docs": docs}


def gravar(c, s, docs):
    e, ok, n = s["empresa"], set(_cols(s)), 0
    if not isinstance(docs, list) or len(docs) > 500:
        return 400, {"ok": False, "erro": "Pedido inválido."}
    for d in docs:
        col, did = str(d.get("col") or ""), str(d.get("id") or "")
        if col not in ok or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,64}", did):
            continue
        if col == "config" and s["perfil"] != "adm":
            continue
        if d.get("apagar"):
            c.execute("UPDATE cl_docs SET apagado=1, json=NULL, seq=?, quando=?, por=? WHERE empresa=? AND col=? AND id=?",
                      (_prox_seq(c, e), time.time(), s["uid"], e, col, did))
        else:
            obj = d.get("json")
            if not isinstance(obj, dict):
                continue
            obj["id"] = did
            txt = json.dumps(obj, ensure_ascii=False)
            if len(txt) > 3_000_000:
                continue
            _put(c, e, col, obj, s["uid"])
        n += 1
    seq = c.execute("SELECT seq FROM cl_seq WHERE empresa=?", (e,)).fetchone()
    return 200, {"ok": True, "gravados": n, "seq": seq[0] if seq else 0}


# ---------------------------------------------------------------- usuários
def listar_usuarios(c, s):
    return [{"id": r["id"], "nome": r["nome"], "usuario": r["usuario"], "perfil": r["perfil"], "prof": r["prof"]}
            for r in c.execute("SELECT * FROM cl_usuarios WHERE empresa=? ORDER BY nome", (s["empresa"],))]


def salvar_usuario(c, s, d):
    e, uid = s["empresa"], str(d.get("id") or "")
    nome, login, perfil = str(d.get("nome") or "").strip()[:60], str(d.get("usuario") or "").strip().lower(), d.get("perfil")
    senha = str(d.get("senha") or "")
    if not nome or not _login_ok(login) or perfil not in PERFIS:
        return 400, {"ok": False, "erro": "Preencha nome, usuário (sem espaço) e perfil."}
    dono = c.execute("SELECT id FROM cl_usuarios WHERE empresa=? AND usuario=?", (e, login)).fetchone()
    if dono and dono["id"] != uid:
        return 409, {"ok": False, "erro": "Já existe alguém com esse usuário."}
    if senha and len(senha) < SENHA_MIN:
        return 400, {"ok": False, "erro": f"A senha precisa ter pelo menos {SENHA_MIN} caracteres."}
    if uid:
        u = c.execute("SELECT * FROM cl_usuarios WHERE empresa=? AND id=?", (e, uid)).fetchone()
        if not u:
            return 404, {"ok": False, "erro": "Usuário não encontrado."}
        if u["perfil"] == "adm" and perfil != "adm" and c.execute("SELECT COUNT(*) FROM cl_usuarios WHERE empresa=? AND perfil='adm'", (e,)).fetchone()[0] < 2:
            return 400, {"ok": False, "erro": "A clínica precisa de pelo menos um administrador."}
        c.execute("UPDATE cl_usuarios SET nome=?, usuario=?, perfil=?, prof=? WHERE id=?", (nome, login, perfil, str(d.get("prof") or "")[:40], uid))
        if senha:
            c.execute("UPDATE cl_usuarios SET senha=?, falhas=0, bloqueio=0 WHERE id=?", (lgapi.hash_senha(senha), uid))
            c.execute("DELETE FROM cl_sess WHERE usuario_id=?", (uid,))
    else:
        if not senha:
            return 400, {"ok": False, "erro": "Crie uma senha para o novo usuário."}
        uid = "u" + secrets.token_hex(6)
        c.execute("INSERT INTO cl_usuarios(empresa, id, usuario, nome, perfil, prof, senha, criado) VALUES(?,?,?,?,?,?,?,?)",
                  (e, uid, login, nome, perfil, str(d.get("prof") or "")[:40], lgapi.hash_senha(senha), time.time()))
    return 200, {"ok": True, "id": uid}


def remover_usuario(c, s, uid):
    u = c.execute("SELECT * FROM cl_usuarios WHERE empresa=? AND id=?", (s["empresa"], uid)).fetchone()
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    if uid == s["uid"]:
        return 400, {"ok": False, "erro": "Você não pode remover a si mesmo."}
    c.execute("DELETE FROM cl_usuarios WHERE id=?", (uid,))
    c.execute("DELETE FROM cl_sess WHERE usuario_id=?", (uid,))
    return 200, {"ok": True}


def minha_senha(c, s, atual, nova):
    u = c.execute("SELECT * FROM cl_usuarios WHERE id=?", (s["uid"],)).fetchone()
    if not u or not lgapi.confere_senha(str(atual or ""), u["senha"]):
        return 400, {"ok": False, "erro": "A senha atual não confere."}
    if len(str(nova or "")) < SENHA_MIN:
        return 400, {"ok": False, "erro": f"A nova senha precisa ter pelo menos {SENHA_MIN} caracteres."}
    c.execute("UPDATE cl_usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(nova), u["id"]))
    return 200, {"ok": True}


# ---------------------------------------------------------------- demonstração (dados fictícios)
NOMES = ["Ana Paula Souza", "Bruno Henrique Lima", "Carla Mendes", "Diego Martins", "Eduarda Rocha", "Fernando Alves", "Gabriela Costa",
         "Helena Ribeiro", "Igor Nascimento", "Juliana Pereira", "Lucas Oliveira", "Mariana Santos", "Natália Barbosa", "Otávio Ferreira",
         "Patrícia Gomes", "Rafael Cardoso", "Sabrina Teixeira", "Thiago Moreira", "Vanessa Duarte", "Wagner Carvalho", "Yasmin Freitas",
         "Roberto Antunes", "Sônia Prado", "Márcio Vieira"]


def semear_demo(c, e):
    import random
    rnd = random.Random(e)
    hoje = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    _put(c, e, "config", {"id": "geral", "nome": "Clínica Bem Viver", "especialidade": "Clínica multiprofissional", "telefone": "(17) 3200-0000",
                          "endereco": "Rua das Flores, 120 — Centro", "abre": "08:00", "fecha": "18:00", "intervalo": 30,
                          "msgConfirma": "Olá, {nome}! 😊 Aqui é da {clinica}. Passando para confirmar sua consulta {quando} com {profissional}. Podemos confirmar?",
                          "demo": True}, "demo")
    profs = [{"id": "p1", "nome": "Dra. Letícia Moraes", "especialidade": "Dentista", "conselho": "CRO-SP 12345", "cor": "#7c5cdb"},
             {"id": "p2", "nome": "Dr. Paulo Henrique Reis", "especialidade": "Clínico geral", "conselho": "CRM-SP 54321", "cor": "#1f9d8a"},
             {"id": "p3", "nome": "Camila Torres", "especialidade": "Fisioterapeuta", "conselho": "CREFITO-3 98765", "cor": "#e0832b"}]
    for p in profs:
        _put(c, e, "profissionais", p, "demo")
    procs = [("Consulta", 30, 180, "p2"), ("Retorno", 30, 0, "p2"), ("Avaliação odontológica", 30, 120, "p1"), ("Limpeza (profilaxia)", 45, 220, "p1"),
             ("Restauração", 60, 280, "p1"), ("Clareamento (sessão)", 60, 450, "p1"), ("Sessão de fisioterapia", 50, 120, "p3"), ("Avaliação fisioterapêutica", 60, 150, "p3")]
    pids = []
    for i, (n, d, v, pr) in enumerate(procs):
        pid = f"s{i + 1}"
        pids.append((pid, n, d, v, pr))
        _put(c, e, "procedimentos", {"id": pid, "nome": n, "duracao": d, "valor": v, "prof": pr}, "demo")
    convs = {"v1": {"id": "v1", "nome": "Unimed (exemplo)", "ans": "", "codPrest": "12345", "portal": "https://www.unimed.coop.br/", "prazo": 30, "retorno": 30, "autoriza": True,
                    "precos": {"s1": 95, "s2": 0, "s7": 45, "s8": 60}, "tuss": {"s1": "10101012"}},
             "v2": {"id": "v2", "nome": "Odontoprev (exemplo)", "ans": "", "codPrest": "98765", "portal": "https://www.odontoprev.com.br/", "prazo": 45, "retorno": 0, "autoriza": True,
                    "precos": {"s3": 40, "s4": 70, "s5": 90}, "tuss": {}}}
    for v in convs.values():
        _put(c, e, "convenios", v, "demo")
    conv_proc = {"v1": {"s1", "s2", "s7", "s8"}, "v2": {"s3", "s4", "s5"}}
    conv_pac = {}
    pacs = []
    for i, n in enumerate(NOMES):
        nasc = datetime(rnd.randint(1958, 2016), rnd.randint(1, 12), rnd.randint(1, 28))
        if i in (2, 9, 15):   # aniversariantes de hoje e dos próximos dias
            alvo = hoje + timedelta(days={2: 0, 9: 1, 15: 4}[i])
            try:
                nasc = nasc.replace(month=alvo.month, day=alvo.day)
            except ValueError:
                nasc = nasc.replace(month=alvo.month, day=28)
        pid = f"c{i + 1}"
        pacs.append(pid)
        _put(c, e, "pacientes", {"id": pid, "nome": n, "nascimento": nasc.strftime("%Y-%m-%d"), "telefone": f"(17) 9{rnd.randint(8100, 9999)}-{rnd.randint(1000, 9999)}",
                                 "convenio": conv_pac.setdefault(f"c{i + 1}", rnd.choice(["", "", "v1", "v2"])), "cidade": "Neves Paulista",
                                 "carteirinha": str(rnd.randint(10 ** 15, 10 ** 16 - 1)) if conv_pac[f"c{i + 1}"] else "", "plano": "Enfermaria" if conv_pac[f"c{i + 1}"] == "v1" else "",
                                 "validade": (hoje + timedelta(days=rnd.randint(40, 700))).strftime("%Y-%m-%d") if conv_pac[f"c{i + 1}"] else "",
                                 "alergias": rnd.choice(["", "", "Dipirona", "Penicilina"]), "criado": (hoje - timedelta(days=rnd.randint(5, 400))).isoformat(),
                                 "obs": "", "lgpd": True}, "demo")
    n = 0
    for dia in range(-12, 8):
        d = hoje + timedelta(days=dia)
        if d.weekday() == 6:
            continue
        for p in profs:
            horas = sorted(rnd.sample([8, 9, 10, 11, 13, 14, 15, 16, 17], rnd.randint(2, 5) if dia else 4))
            for hh in horas:
                proc = rnd.choice([x for x in pids if x[4] == p["id"]])
                ini = d.replace(hour=hh, minute=rnd.choice([0, 30]))
                pac = rnd.choice(pacs)
                if dia < 0:
                    st = rnd.choice(["atendido"] * 6 + ["faltou"])
                elif dia == 0:
                    st = "atendido" if hh < datetime.now().hour else rnd.choice(["confirmado", "confirmado", "agendado"])
                else:
                    st = rnd.choice(["agendado", "agendado", "confirmado"])
                n += 1
                aid = f"a{n}"
                cv = conv_pac.get(pac, "")
                cv = cv if cv and proc[0] in conv_proc[cv] else ""
                guia = str(rnd.randint(10 ** 8, 10 ** 9)) if cv else ""
                valor = convs[cv]["precos"][proc[0]] if cv else proc[3]
                _put(c, e, "agenda", {"id": aid, "paciente": pac, "prof": p["id"], "proc": proc[0], "inicio": ini.strftime("%Y-%m-%dT%H:%M"),
                                      "duracao": proc[2], "valor": valor, "status": st, "obs": "", "conv": cv,
                                      "guia": guia, "senha": str(rnd.randint(10 ** 6, 10 ** 7)) if cv and dia >= -1 else "",
                                      "aut": "autorizada" if cv else ""}, "demo")
                if cv and st == "atendido" and valor:
                    _put(c, e, "financeiro", {"id": "f" + aid, "tipo": "receita", "descricao": proc[1], "valor": valor, "data": ini.strftime("%Y-%m-%d"),
                                              "competencia": ini.strftime("%Y-%m"), "forma": "Convênio", "pago": False, "convenio": cv, "fst": "afaturar",
                                              "guia": guia, "paciente": pac, "agenda": aid, "prof": p["id"]}, "demo")
                elif st == "atendido" and proc[3] and not (dia >= -3 and rnd.random() < 0.2):   # alguns ficam "a receber"
                    _put(c, e, "financeiro", {"id": "f" + aid, "tipo": "receita", "descricao": proc[1], "valor": proc[3], "data": ini.strftime("%Y-%m-%d"),
                                              "forma": rnd.choice(["Pix", "Cartão de crédito", "Cartão de débito", "Dinheiro"]), "pago": True,
                                              "paciente": pac, "agenda": aid, "prof": p["id"]}, "demo")
                if st == "atendido":
                    _put(c, e, "evolucoes", {"id": "e" + aid, "paciente": pac, "prof": p["id"], "data": ini.strftime("%Y-%m-%dT%H:%M"), "agenda": aid,
                                             "texto": rnd.choice(["Paciente sem queixas. Conduta mantida.", "Procedimento realizado sem intercorrências. Orientado sobre cuidados.",
                                                                  "Melhora da dor relatada (EVA 3/10). Exercícios domiciliares orientados.", "Solicitados exames de rotina. Retorno em 30 dias."])}, "demo")
    for i, (desc, v, dd) in enumerate([("Aluguel", 2800, 5), ("Energia elétrica", 640, 10), ("Material de consumo", 920, 15), ("Contador", 450, 20)]):
        _put(c, e, "financeiro", {"id": f"d{i}", "tipo": "despesa", "descricao": desc, "valor": v, "data": hoje.replace(day=dd).strftime("%Y-%m-%d"),
                                  "forma": "Boleto", "pago": dd <= hoje.day}, "demo")
    for i, (t, feito) in enumerate([("Ligar para confirmar os pacientes de amanhã", False), ("Repor luvas e máscaras", False), ("Enviar notas fiscais ao contador", True)]):
        _put(c, e, "tarefas", {"id": f"t{i}", "texto": t, "feito": feito, "criado": hoje.isoformat()}, "demo")


def criar_demo(c):
    e = "demo-" + secrets.token_hex(4)
    c.execute("INSERT INTO cl_empresas(codigo, nome, criado, por) VALUES(?,?,?,?)", (e, "Clínica Bem Viver (demonstração)", time.time(), "demo"))
    semear_demo(c, e)
    uid = "u" + secrets.token_hex(6)
    c.execute("INSERT INTO cl_usuarios(empresa, id, usuario, nome, perfil, prof, senha, criado) VALUES(?,?,?,?, 'adm', '', ?, ?)",
              (e, uid, e, "Letícia (demonstração)", lgapi.hash_senha(secrets.token_urlsafe(12)), time.time()))
    _estado["lidas"] = 0
    u = c.execute("SELECT * FROM cl_usuarios WHERE id=?", (uid,)).fetchone()
    return {"ok": True, "empresa": e, "token": _criar_sessao(c, e, uid), "sessao": _sessao_de(u), "demo": True}


# ---------------------------------------------------------------- HTTP
def _resp(h, cod, dados_):
    corpo = json.dumps(dados_, ensure_ascii=False).encode("utf-8")
    h.send_response(cod)
    h.send_header("Content-Type", "application/json; charset=utf-8")
    h.send_header("Content-Length", str(len(corpo)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(corpo)
    return True


def _ip(h):
    return (h.headers.get("X-Forwarded-For") or h.client_address[0]).split(",")[0].strip()


def rota(h, metodo):
    caminho = h.path.split("?", 1)[0]
    if not caminho.startswith("/api/clinica/"):
        return False
    if not lgapi.ativo():
        return _resp(h, 503, {"ok": False, "erro": "Banco de dados desligado neste servidor."})
    acao = caminho[len("/api/clinica/"):].strip("/")
    from urllib.parse import parse_qs
    q = {k: v[0] for k, v in parse_qs(h.path.split("?", 1)[1] if "?" in h.path else "").items()}
    corpo = {}
    if metodo == "POST":
        tam = int(h.headers.get("Content-Length", "0") or 0)
        if tam > 4_000_000:
            return _resp(h, 413, {"ok": False, "erro": "Conteúdo grande demais."})
        try:
            corpo = json.loads(h.rfile.read(tam).decode("utf-8") or "{}") if tam > 0 else {}
        except Exception:
            return _resp(h, 400, {"ok": False, "erro": "Pedido inválido."})
    try:
        if acao == "modelo-entrar" and metodo == "POST":
            # GR Saúde (modelo): entra com o login de administrador da GR, o mesmo da GR Central (24/12/2026)
            import lgcentral
            with lgapi._trava:
                cc = lgcentral._db()
                cod, u = lgcentral.confere_admin(cc, corpo.get("usuario"), corpo.get("senha"), _ip(h))
                if cod == 429:
                    return _resp(h, 429, {"ok": False, "erro": f"Muitas tentativas erradas. Tente de novo em {u} minuto(s)."})
                if cod != 200:
                    return _resp(h, 401, {"ok": False, "erro": "Usuário ou senha incorretos."})
                c = _db()
                c.execute("CREATE TABLE IF NOT EXISTS cl_modelo_sess(token TEXT PRIMARY KEY, usuario TEXT, expira REAL)")
                c.execute("DELETE FROM cl_modelo_sess WHERE expira < ?", (time.time(),))
                tok = secrets.token_urlsafe(32)
                c.execute("INSERT INTO cl_modelo_sess(token, usuario, expira) VALUES(?,?,?)", (tok, u.get("usuario"), time.time() + 12 * 3600))
                c.commit()
                return _resp(h, 200, {"ok": True, "token": tok, "nome": u.get("nome") or ""})
        if acao == "modelo-estado":
            # teste do GR Saúde (modelo): guarda o que foi lançado para quem testa com a senha de teste
            # ou entrou com o login de administrador da GR (sessão de 12 horas)
            ok = hashlib.sha256((h.headers.get("X-Teste") or "").encode("utf-8")).hexdigest() == _MODELO_SENHA_H
            tk = h.headers.get("X-Token") or ""
            if not ok and tk:
                with lgapi._trava:
                    c = _db()
                    c.execute("CREATE TABLE IF NOT EXISTS cl_modelo_sess(token TEXT PRIMARY KEY, usuario TEXT, expira REAL)")
                    ok = bool(c.execute("SELECT 1 FROM cl_modelo_sess WHERE token=? AND expira > ?", (tk, time.time())).fetchone())
            if not ok:
                return _resp(h, 401, {"ok": False, "erro": "Senha de teste incorreta."})
            with lgapi._trava:
                c = _db()
                c.execute("CREATE TABLE IF NOT EXISTS cl_modelo_estado(id TEXT PRIMARY KEY, json TEXT, quando REAL, ip TEXT)")
                if metodo == "GET":
                    r = c.execute("SELECT json, quando FROM cl_modelo_estado WHERE id='saude'").fetchone()
                    return _resp(h, 200, {"ok": True, "estado": json.loads(r[0]) if r else None, "quando": r[1] if r else None})
                if corpo.get("limpar"):
                    c.execute("DELETE FROM cl_modelo_estado WHERE id='saude'")
                    c.commit()
                    return _resp(h, 200, {"ok": True})
                est = corpo.get("estado")
                if not isinstance(est, dict):
                    return _resp(h, 400, {"ok": False, "erro": "Estado inválido."})
                c.execute("INSERT OR REPLACE INTO cl_modelo_estado(id, json, quando, ip) VALUES('saude', ?, ?, ?)",
                          (json.dumps(est, ensure_ascii=False), time.time(), _ip(h)))
                c.commit()
                return _resp(h, 200, {"ok": True, "quando": time.time()})
        if acao == "demo" and metodo == "POST":
            hist = [t for t in _estado.setdefault("demos_ip", {}).get(_ip(h), []) if time.time() - t < 3600]
            if len(hist) >= 6:
                return _resp(h, 429, {"ok": False, "erro": "Muitas demonstrações seguidas. Tente mais tarde."})
            _estado["demos_ip"][_ip(h)] = hist + [time.time()]
            with lgapi._trava:
                return _resp(h, 200, criar_demo(_db()))
        if acao in ("entrada", "primeiro", "entrar"):
            e = str((q.get("e") if metodo == "GET" else corpo.get("e")) or "").strip().lower()
            with lgapi._trava:
                c = _db()
                if e and e not in empresas():
                    return _resp(h, 404, {"ok": False, "erro": "Este link não é de uma clínica cadastrada."})
                if acao == "entrada" and metodo == "GET":
                    return _resp(h, 200, entrada(c, e) if e else {"ok": True, "empresa": "", "nome": "", "primeiroAcesso": False})
                if acao == "primeiro" and metodo == "POST":
                    if not e:
                        return _resp(h, 400, {"ok": False, "erro": "Abra pelo link da sua clínica."})
                    return _resp(h, *primeiro(c, e, corpo.get("nome"), corpo.get("usuario"), corpo.get("senha")))
                if acao == "entrar" and metodo == "POST":
                    import lgseg
                    sk = {**corpo, "usuario": f"{e}/{corpo.get('usuario') or ''}"}
                    pc = lgseg.portao("clinica", sk, _ip(h))
                    if pc:
                        return _resp(h, *pc)
                    cod, r = entrar(c, e, corpo.get("usuario"), corpo.get("senha"))
                    if cod == 200 and not str((r.get("sessao") or {}).get("uid", "")).startswith("master:"):
                        conta = "clinica:" + r["sessao"]["uid"]
                        barra = lgseg.termos_porta("clinica", conta, corpo.get("aceite"), _ip(h), h.headers.get("User-Agent", ""), r["sessao"]["nome"])
                        if barra:
                            c.execute("DELETE FROM cl_sess WHERE token=?", (_resumo(r["token"]),))
                            cod, r = barra
                    cod, r = lgseg.depois("clinica", sk, _ip(h), cod, r)
                    lgapi.registrar("clinica:" + (r.get("empresa") or e or "?"), str(corpo.get("usuario"))[:40],
                                    "Clínica: entrou" if cod == 200 else "Clínica: não entrou", "", _ip(h))
                    if cod in (401, 429):
                        lgapi._falha_ip(_ip(h), None, "Clínica")
                    return _resp(h, cod, r)
            return _resp(h, 405, {"ok": False})

        auth = h.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        with lgapi._trava:
            s = sessao(_db(), token)
        if not s:
            return _resp(h, 401, {"ok": False, "erro": "Sua sessão terminou. Entre de novo."})
        if acao == "dados" and metodo == "GET":
            with lgapi._trava:
                return _resp(h, 200, dados(_db(), s))
        if acao == "mudancas" and metodo == "GET":
            try:
                desde = int(q.get("desde", "0"))
            except ValueError:
                desde = 0
            with lgapi._trava:
                return _resp(h, 200, mudancas(_db(), s, desde))
        if acao == "gravar" and metodo == "POST":
            with lgapi._trava:
                return _resp(h, *gravar(_db(), s, corpo.get("docs") or []))
        if acao == "sair" and metodo == "POST":
            with lgapi._trava:
                _db().execute("DELETE FROM cl_sess WHERE token=?", (_resumo(token),))
            return _resp(h, 200, {"ok": True})
        if acao == "minha-senha" and metodo == "POST":
            if s.get("master"):
                return _resp(h, 400, {"ok": False, "erro": "Use a senha da GR Software."})
            with lgapi._trava:
                return _resp(h, *minha_senha(_db(), s, corpo.get("atual"), corpo.get("nova")))
        if acao == "usuarios":
            if s["perfil"] != "adm":
                return _resp(h, 403, {"ok": False, "erro": "Só o administrador mexe nos usuários."})
            with lgapi._trava:
                c = _db()
                if metodo == "GET":
                    return _resp(h, 200, {"ok": True, "usuarios": listar_usuarios(c, s)})
                if corpo.get("acao") == "remover":
                    return _resp(h, *remover_usuario(c, s, str(corpo.get("id") or "")))
                return _resp(h, *salvar_usuario(c, s, corpo))
        if acao == "nova-clinica" and metodo == "POST":
            if not s.get("master"):
                return _resp(h, 403, {"ok": False, "erro": "Só a GR Software cria clínicas."})
            cod_e = str(corpo.get("codigo") or "").strip().lower()
            if not re.fullmatch(r"[a-z0-9-]{3,40}", cod_e) or cod_e.startswith("demo-"):
                return _resp(h, 400, {"ok": False, "erro": "Código: de 3 a 40 letras minúsculas, números ou hífen."})
            with lgapi._trava:
                c = _db()
                if c.execute("SELECT 1 FROM cl_empresas WHERE codigo=?", (cod_e,)).fetchone():
                    return _resp(h, 409, {"ok": False, "erro": "Já existe uma clínica com esse código."})
                c.execute("INSERT INTO cl_empresas(codigo, nome, criado, por) VALUES(?,?,?,?)", (cod_e, str(corpo.get("nome") or "")[:80], time.time(), s["usuario"]))
                _put(c, cod_e, "config", {"id": "geral", "nome": str(corpo.get("nome") or "")[:80], "abre": "08:00", "fecha": "18:00", "intervalo": 30,
                                          "msgConfirma": "Olá, {nome}! 😊 Aqui é da {clinica}. Passando para confirmar sua consulta {quando} com {profissional}. Podemos confirmar?"}, s["usuario"])
                _estado["lidas"] = 0
            return _resp(h, 200, {"ok": True, "codigo": cod_e, "link": f"https://clinica.grsoftware.com.br/?e={cod_e}"})
        return _resp(h, 404, {"ok": False, "erro": "Rota não encontrada."})
    except Exception as erro:
        print("clinica:", caminho, repr(erro), flush=True)
        return _resp(h, 400, {"ok": False, "erro": "Não foi possível concluir: " + str(erro)[:160]})


# Quem está conectado (Central → Conectados)
import lgpresenca as _pres
_sessao_sem_presenca = sessao


def sessao(c, token):
    s = _sessao_sem_presenca(c, token)
    if s:
        _pres.marcar("clinica", s.get("empresa"), s.get("uid"), s.get("nome", ""), s.get("usuario", ""), token)
    return s
