"""
GR Central — área restrita da empresa (central.grsoftware.com.br; também central.legislagov.com.br).

Quem entra: os sócios (Ricardo e Geraldo). No primeiro acesso a senha é a MESMA do painel da Câmara de
Neves Paulista (o resumo PBKDF2 é copiado de lá; nenhuma senha fica no código). Depois cada um pode
trocar a sua aqui.

O que tem:
  - a lista de sistemas para abrir (Câmara, Rural, E-mails, site...);
  - demonstrações que expiram: o sócio gera um link/QR code de demonstração de um sistema; quem abre
    entra direto, com dados fictícios, até o prazo acabar (ou até o sócio encerrar / sair da conta).
    Depois do prazo o app mostra "Demonstração encerrada" e apaga o que guardou no aparelho.

Rotas (prefixo /api/central/):
  POST entrar          {usuario, senha} -> {token, sessao}
  POST sair            encerra a sessão (e as demonstrações "até eu sair")
  GET  eu              sessão + sistemas + demonstrações
  POST minha-senha     {atual, nova}
  POST demos           {sistema, cliente, horas | ateSair} -> demonstração criada
  POST demos/encerrar  {id}
Demonstração do Rural: GET /api/rural/demo?c=CÓDIGO[&perfil=vendedor] (em lgrural.py).
"""
import hashlib
import json
import re
import secrets
import threading
import time
from urllib.parse import parse_qs

import lgapi

SESSAO_DIAS = 30
SENHA_MIN = 8
SOCIOS = {"ricardo": "Ricardo Saravalli", "geraldo": "Geraldo José de Almeida Neto"}
CAMARA_SENHA = "neves-paulista-sp"   # de onde vem a senha no primeiro acesso
PRAZOS = {2: "2 horas", 24: "1 dia", 72: "3 dias", 168: "7 dias"}

# Quadros da tela inicial da Central, em grupos. "acessos" = as outras entradas de cada sistema
# (tipo: site, celular, cardapio, teste, caixa, pedido; qr=True mostra o botão do QR code).
SISTEMAS = [
    {"id": "camara", "grupo": "camaras", "nome": "LegislaGov Câmara", "icone": "em-camara.png", "cor": "#22b8e6",
     "desc": "Matérias, protocolo, sessões, Portal do Vereador e Transparência.",
     "abrir": ["Abrir o painel de Neves Paulista", "https://neves.legislagov.com.br/painel/"],
     "acessos": [{"nome": "Site da Câmara", "tipo": "site", "url": "https://neves.legislagov.com.br/"},
                 {"nome": "Ambiente de teste", "tipo": "teste", "url": "https://teste.legislagov.com.br/painel/"}], "demo": False},
    {"id": "email", "grupo": "camaras", "nome": "Painel de e-mails", "icone": "em-email.png", "cor": "#7a4fd6",
     "desc": "Caixas de e-mail institucionais: criar, trocar senha e mandar avisos.",
     "abrir": ["Abrir o painel de e-mails", "https://email.legislagov.com.br/"],
     "acessos": [{"nome": "Endereço de teste", "tipo": "teste", "url": "https://teste.legislagov.com.br/email/"}], "demo": False},
    {"id": "area-legislagov", "grupo": "camaras", "nome": "Área restrita LegislaGov", "icone": "em-site.png", "cor": "#7b8796",
     "desc": "Login das Câmaras. Fica no menu LegislaGov do site da GR.",
     "abrir": ["Abrir a área restrita", "https://legislagov.com.br/cliente/"],
     "acessos": [{"nome": "legislagov.com.br", "tipo": "site", "url": "https://legislagov.com.br/", "dica": "Agora abre o site da GR"}], "demo": False},
    {"id": "restaurante", "grupo": "comercio", "nome": "GR Restaurante", "icone": "em-restaurante.png", "cor": "#d32f2f",
     "desc": "Caixa, mesas, delivery, estoque, relatórios e app do garçom.",
     "abrir": ["Abrir o caixa do restaurante", "https://casasaravalli.grsoftware.com.br/sistema"],
     "acessos": [{"nome": "App do garçom", "tipo": "celular", "url": "https://casasaravalli.grsoftware.com.br/garcom", "qr": True},
                 {"nome": "Cardápio digital", "tipo": "cardapio", "url": "https://casasaravalli.grsoftware.com.br/", "qr": True}],
     "acoes": ["clientes-comercio", "aulas"], "demo": False},
    {"id": "acougue", "grupo": "comercio", "nome": "GR Açougue", "icone": "em-acougue.png", "cor": "#e0a21b",
     "desc": "Caixa por quilo e grama, balança, clientes com crédito e pedido digital.",
     "abrir": ["Abrir o caixa do açougue", "https://acougue.grsoftware.com.br/"],
     "acessos": [{"nome": "Instalar o app", "tipo": "celular", "url": "https://acougue.grsoftware.com.br/", "qr": True}],
     "acoes": ["clientes-comercio", "aulas"], "demo": False},
    {"id": "papelaria", "grupo": "comercio", "nome": "GR Papelaria", "icone": "em-papelaria.svg", "cor": "#1e6fd9",
     "desc": "Caixa com leitor, estoque, listas de material escolar, cópias com preço por quantidade e crediário.",
     "abrir": ["Abrir o caixa da papelaria", "https://papelaria.grsoftware.com.br/"],
     "acessos": [{"nome": "Instalar o app", "tipo": "celular", "url": "https://papelaria.grsoftware.com.br/", "qr": True}],
     "acoes": ["clientes-comercio", "aulas"], "demo": False},
    {"id": "clinica", "grupo": "clinicas", "nome": "GR Saúde", "icone": "gr-clinicas.svg", "cor": "#6d4fd8",
     "desc": "Em construção: gestão de hospital, Santa Casa e clínica, separada por módulos (recepção, triagem, médicos, painel da TV, assistência, farmácia, financeiro, recursos públicos, pessoas e gestão). O botão abre o modelo navegável, com dados fictícios.",
     "abrir": ["Abrir o modelo do GR Saúde", "https://clinica.grsoftware.com.br/modelo/"],
     "acessos": [{"nome": "GR Saúde atual (consultório)", "tipo": "site", "url": "https://clinica.grsoftware.com.br/", "dica": "O sistema que já funciona: agenda, pacientes, prontuário e financeiro"},
                 {"nome": "Instalar o app da clínica atual", "tipo": "celular", "url": "https://clinica.grsoftware.com.br/", "qr": True}], "demo": False},
    {"id": "barbearia-pedro", "grupo": "personalizados", "nome": "GR Barbearia", "icone": "em-barbearia.svg", "cor": "#8b5e34",
     "desc": "Cliente: Pedro Negueba. Personalizado (base GR Comércio), feito para o celular: serviços e produtos, lançamento rápido do atendimento, clientes e quantas vezes vêm, relatório do dia e do mês. Entra com PIN.",
     "abrir": ["Abrir o sistema da barbearia", "https://barbearia.grsoftware.com.br/?c=barbearia-pedro"],
     "acessos": [{"nome": "Instalar no celular do Pedro (entra com PIN)", "tipo": "celular", "url": "https://pedrobarbearia.grsoftware.com.br/", "qr": True}],
     "acoes": ["clientes-barbearia"], "demo": False},
    {"id": "rural", "grupo": "personalizados", "nome": "GR Rural", "icone": "em-rural.png", "cor": "#3fae4f",
     "desc": "Rotas, vendedores, troco, trocas, fiado, despesas e rastreio da horta.",
     "abrir": ["Abrir o Rural", "https://rural.grsoftware.com.br/"],
     "acessos": [{"nome": "Endereço de teste", "tipo": "teste", "url": "https://teste.legislagov.com.br/rural/"}],
     "acoes": ["clientes-rural"], "demo": True},
    {"id": "site-gr", "grupo": "sites", "nome": "Site GR Software", "icone": "gr-emblema.webp", "cor": "#19e3d0",
     "desc": "Portal da empresa: seu sistema, do seu jeito.",
     "abrir": ["Abrir o site", "https://grsoftware.com.br/"], "acessos": [], "demo": False},
]


# ---------------- GR Saúde: hospitais e quem acessa cada módulo ----------------
# Por enquanto é o cadastro mestre (a GR decide quem entra em qual módulo de cada hospital).
# O sistema do hospital vai ler daqui quando sair do modelo; nenhuma senha fica nesta tabela.
CL_MODULOS = ["recepcao", "enfermagem", "medicos", "pediatria", "transporte", "farmacia", "patrimonio", "financeiro", "dp", "diretoria"]
# nomes antigos (antes de juntar os módulos em 09/12/2026) -> nome novo
CL_ANTIGOS = {"triagem": "enfermagem", "assistencia": "enfermagem", "tv": "recepcao", "suprimentos": "farmacia",
              "recursos": "financeiro", "pessoas": "dp", "portal-func": "dp", "apoio": "patrimonio", "gestao": "diretoria",
              "portal-pref": "financeiro"}


def _cl_mods(lista):
    r = []
    for m in lista or []:
        m = CL_ANTIGOS.get(m, m)
        if m in CL_MODULOS and m not in r:
            r.append(m)
    return r
CL_FUNCOES = ["medico", "pediatra", "samu", "motorista", "transporte", "recepcao", "triagem", "medicacao", "enfermagem", "farmacia", "financeiro",
              "contabilidade", "dp", "compras", "patrimonio", "diretoria", "administrador", "prefeitura"]


def _cl_db(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS ct_cl_hosp(id TEXT PRIMARY KEY, nome TEXT NOT NULL, cidade TEXT, cnpj TEXT, modulos TEXT NOT NULL DEFAULT '[]',
        ativo INTEGER NOT NULL DEFAULT 1, criado REAL, por TEXT);
    CREATE TABLE IF NOT EXISTS ct_cl_user(id TEXT PRIMARY KEY, hosp TEXT NOT NULL, nome TEXT NOT NULL, email TEXT, cpf TEXT,
        funcoes TEXT NOT NULL DEFAULT '[]', modulos TEXT NOT NULL DEFAULT '[]', registro TEXT, ativo INTEGER NOT NULL DEFAULT 1,
        criado REAL, alterado REAL, por TEXT);
    """)
    for t, col, tipo in (("ct_cl_user", "pendente", "INTEGER NOT NULL DEFAULT 0"), ("ct_cl_user", "pedido", "TEXT"),
                         ("ct_cl_hosp", "impressao", "TEXT NOT NULL DEFAULT '{}'")):
        if col not in [r[1] for r in c.execute("PRAGMA table_info(" + t + ")")]:
            c.execute("ALTER TABLE " + t + " ADD COLUMN " + col + " " + tipo)


def _cpf_ok(v):
    d = re.sub(r"\D", "", v or "")
    if len(d) != 11 or d == d[0] * 11:
        return False
    for n in (9, 10):
        s = sum(int(d[i]) * (n + 1 - i) for i in range(n))
        if (s * 10 % 11) % 10 != int(d[n]):
            return False
    return True


def _txt(v, n=120):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


CL_PADRAO = ("santa-casa-neves", "Santa Casa de Neves Paulista", "Neves Paulista-SP", "45.145.208/0001-37")


def cl_lista(c):
    _cl_db(c)
    # a Santa Casa de Neves Paulista já vem cadastrada, como a Câmara de Neves Paulista no LegislaGov (24/12/2026)
    if not c.execute("SELECT 1 FROM ct_cl_hosp LIMIT 1").fetchone():
        c.execute("INSERT OR IGNORE INTO ct_cl_hosp(id, nome, cidade, cnpj, modulos, ativo, criado, por) VALUES(?,?,?,?,?,1,?,?)",
                  CL_PADRAO + (json.dumps(CL_MODULOS), time.time(), "implantação"))
    hs = [dict(r) for r in c.execute("SELECT * FROM ct_cl_hosp ORDER BY nome")]
    us = [dict(r) for r in c.execute("SELECT * FROM ct_cl_user ORDER BY nome")]
    for x in hs + us:
        for k in ("modulos", "funcoes"):
            if k in x:
                x[k] = json.loads(x[k] or "[]")
        if "modulos" in x:
            x["modulos"] = _cl_mods(x["modulos"])
        if "impressao" in x:
            x["impressao"] = json.loads(x["impressao"] or "{}")
    for u in us:
        d = re.sub(r"\D", "", u.get("cpf") or "")
        u["cpf"] = ("•••." + d[3:6] + ".•••-••") if len(d) == 11 else ""
    return 200, {"ok": True, "hospitais": hs, "usuarios": us, "modulos": CL_MODULOS, "funcoes": CL_FUNCOES, "impressao": CL_IMP}


def cl_hosp(c, d, por):
    _cl_db(c)
    nome = _txt(d.get("nome"))
    if len(nome) < 3:
        return 400, {"ok": False, "erro": "Informe o nome do hospital ou da clínica."}
    mods = _cl_mods(d.get("modulos"))
    hid = str(d.get("id") or "")
    if hid:
        if not c.execute("SELECT 1 FROM ct_cl_hosp WHERE id=?", (hid,)).fetchone():
            return 404, {"ok": False, "erro": "Hospital não encontrado."}
        c.execute("UPDATE ct_cl_hosp SET nome=?, cidade=?, cnpj=?, modulos=?, ativo=? WHERE id=?",
                  (nome, _txt(d.get("cidade"), 80), _txt(d.get("cnpj"), 20), json.dumps(mods), 0 if d.get("ativo") is False else 1, hid))
    else:
        hid = secrets.token_hex(6)
        c.execute("INSERT INTO ct_cl_hosp(id, nome, cidade, cnpj, modulos, ativo, criado, por) VALUES(?,?,?,?,?,1,?,?)",
                  (hid, nome, _txt(d.get("cidade"), 80), _txt(d.get("cnpj"), 20), json.dumps(mods), time.time(), por))
    return 200, {"ok": True, "id": hid}


def cl_usuario(c, d, por):
    _cl_db(c)
    hid = str(d.get("hosp") or "")
    h = c.execute("SELECT modulos FROM ct_cl_hosp WHERE id=?", (hid,)).fetchone()
    if not h:
        return 404, {"ok": False, "erro": "Hospital não encontrado."}
    nome = _txt(d.get("nome"))
    if len(nome) < 3:
        return 400, {"ok": False, "erro": "Informe o nome completo."}
    email = _txt(d.get("email"), 160).lower()
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return 400, {"ok": False, "erro": "E-mail inválido."}
    cpf = re.sub(r"\D", "", d.get("cpf") or "")
    uid = str(d.get("id") or "")
    if cpf and not _cpf_ok(cpf):
        return 400, {"ok": False, "erro": "CPF inválido. Confira os números."}
    if not email and not cpf and not uid:
        return 400, {"ok": False, "erro": "Informe o e-mail ou o CPF: é com eles que a pessoa entra."}
    contratados = _cl_mods(json.loads(h["modulos"] or "[]"))
    mods = _cl_mods(d.get("modulos"))
    fora = [m for m in mods if m not in contratados]
    if fora:
        return 400, {"ok": False, "erro": "Este hospital não contratou: " + ", ".join(fora) + "."}
    funs = [f for f in (d.get("funcoes") or []) if f in CL_FUNCOES]
    reg = _txt(d.get("registro"), 40)
    agora = time.time()
    if uid:
        u = c.execute("SELECT cpf FROM ct_cl_user WHERE id=? AND hosp=?", (uid, hid)).fetchone()
        if not u:
            return 404, {"ok": False, "erro": "Usuário não encontrado."}
        c.execute("UPDATE ct_cl_user SET nome=?, email=?, cpf=?, funcoes=?, modulos=?, registro=?, ativo=?, pendente=0, alterado=?, por=? WHERE id=?",
                  (nome, email, cpf or u["cpf"], json.dumps(funs), json.dumps(mods), reg, 0 if d.get("ativo") is False else 1, agora, por, uid))
    else:
        dup = c.execute("SELECT 1 FROM ct_cl_user WHERE hosp=? AND ((?<>'' AND email=?) OR (?<>'' AND cpf=?))", (hid, email, email, cpf, cpf)).fetchone()
        if dup:
            return 400, {"ok": False, "erro": "Já existe uma pessoa com este e-mail ou CPF neste hospital."}
        uid = secrets.token_hex(6)
        c.execute("INSERT INTO ct_cl_user(id, hosp, nome, email, cpf, funcoes, modulos, registro, ativo, criado, alterado, por) VALUES(?,?,?,?,?,?,?,?,1,?,?,?)",
                  (uid, hid, nome, email, cpf, json.dumps(funs), json.dumps(mods), reg, agora, agora, por))
    return 200, {"ok": True, "id": uid}


CL_IMP = {
    "senha": ["Térmica 80 mm", "Térmica 58 mm", "Não usa"],
    "pulseira": ["Térmica de pulseira", "Não usa"],
    "etiqueta": ["Adesiva 100 × 50 mm", "Adesiva 100 × 75 mm", "Adesiva 90 × 60 mm", "Crachá 86 × 54 mm", "Não usa"],
    "campos": ["nome", "senha", "data", "nascimento", "prontuario", "setor", "leito", "acompanhante", "qrcode"],
}


def cl_impressao(c, d, por):
    """Configuração interna de impressoras e etiquetas do hospital (só a GR mexe)."""
    _cl_db(c)
    hid = str(d.get("hosp") or "")
    if not c.execute("SELECT 1 FROM ct_cl_hosp WHERE id=?", (hid,)).fetchone():
        return 404, {"ok": False, "erro": "Hospital não encontrado."}
    cfg = {}
    for k in ("senha", "pulseira", "etiqueta"):
        v = str(d.get(k) or "")
        cfg[k] = v if v in CL_IMP[k] else CL_IMP[k][-1]
    cfg["campos"] = [x for x in (d.get("campos") or []) if x in CL_IMP["campos"]]
    try:
        cfg["copias"] = max(1, min(5, int(d.get("copias") or 1)))
    except (TypeError, ValueError):
        cfg["copias"] = 1
    cfg["modelo"] = _txt(d.get("modelo"), 80)
    cfg["obs"] = _txt(d.get("obs"), 300)
    c.execute("UPDATE ct_cl_hosp SET impressao=? WHERE id=?", (json.dumps(cfg, ensure_ascii=False), hid))
    return 200, {"ok": True, "impressao": cfg}


_pronto = {"ok": False, "limpo": 0.0}


def _db():
    c = lgapi._db()
    if not _pronto["ok"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS ct_usuarios(id TEXT PRIMARY KEY, usuario TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, senha TEXT NOT NULL,
            falhas INTEGER NOT NULL DEFAULT 0, janela REAL NOT NULL DEFAULT 0, bloqueio REAL NOT NULL DEFAULT 0, criado REAL);
        CREATE TABLE IF NOT EXISTS ct_sess(token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, expira REAL NOT NULL, criado REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS ct_demos(id TEXT PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, sistema TEXT NOT NULL, cliente TEXT,
            criado_por TEXT NOT NULL, criado REAL NOT NULL, expira REAL, ate_sair INTEGER NOT NULL DEFAULT 0,
            encerrada REAL, acessos INTEGER NOT NULL DEFAULT 0, ultimo REAL);
        CREATE TABLE IF NOT EXISTS ct_log(id INTEGER PRIMARY KEY AUTOINCREMENT, quando REAL, por TEXT, acao TEXT, detalhe TEXT, ip TEXT);
        """)
        _pronto["ok"] = True
    return c


def _resumo(t):
    return hashlib.sha256(("central:" + str(t)).encode()).hexdigest()


def _log(c, por, acao, detalhe="", ip=""):
    c.execute("INSERT INTO ct_log(quando, por, acao, detalhe, ip) VALUES(?,?,?,?,?)", (time.time(), por, acao, str(detalhe)[:300], ip))


def _pub(u):
    return {"id": u["id"], "usuario": u["usuario"], "nome": u["nome"]}


def _nova_sessao(c, uid):
    t = secrets.token_urlsafe(32)
    c.execute("INSERT INTO ct_sess(token, usuario_id, expira, criado) VALUES(?,?,?,?)", (_resumo(t), uid, time.time() + SESSAO_DIAS * 86400, time.time()))
    return t


def sessao(c, token):
    if not token:
        return None
    r = c.execute("SELECT * FROM ct_sess WHERE token=?", (_resumo(token),)).fetchone()
    if not r or r["expira"] < time.time():
        return None
    u = c.execute("SELECT * FROM ct_usuarios WHERE id=?", (r["usuario_id"],)).fetchone()
    if not u:
        return None
    s = _pub(u)
    s["_token"] = r["token"]
    return s


def _senha_da_camara(login):
    r = lgapi._cam(CAMARA_SENHA).execute("SELECT senha FROM usuarios WHERE camara=? AND lower(usuario)=?", (CAMARA_SENHA, login)).fetchone()
    return r["senha"] if r and str(r["senha"]).startswith("pbkdf2$") else None


def entrar(c, login, senha, ip=""):
    login = str(login or "").strip().lower()
    senha = str(senha or "")
    agora = time.time()
    u = c.execute("SELECT * FROM ct_usuarios WHERE usuario=?", (login,)).fetchone()
    if not u and login in SOCIOS:
        h = _senha_da_camara(login)
        if h and lgapi.confere_senha(senha, h):
            uid = "ct-" + login
            c.execute("INSERT INTO ct_usuarios(id, usuario, nome, senha, criado) VALUES(?,?,?,?,?)", (uid, login, SOCIOS[login], h, agora))
            _log(c, login, "Primeiro acesso (senha do painel da Câmara)", "", ip)
            u = c.execute("SELECT * FROM ct_usuarios WHERE id=?", (uid,)).fetchone()
            return 200, {"ok": True, "token": _nova_sessao(c, uid), "sessao": _pub(u)}
    if not u:
        lgapi.hash_senha("x")
        return 401, {"ok": False, "erro": "Usuário ou senha incorretos."}
    if u["bloqueio"] > agora:
        return 429, {"ok": False, "erro": f"Muitas tentativas erradas. Tente de novo em {int((u['bloqueio'] - agora) // 60) + 1} minuto(s)."}
    import lgacesso
    if login in lgacesso.MASTERS and lgacesso.master(login, senha):
        c.execute("UPDATE ct_usuarios SET falhas=0, bloqueio=0 WHERE id=?", (u["id"],))
        _log(c, login, "Entrou (senha master)", "", ip)
        return 200, {"ok": True, "token": _nova_sessao(c, u["id"]), "sessao": _pub(u)}
    if not lgapi.confere_senha(senha, u["senha"]):
        dentro = agora - u["janela"] < 900
        falhas = (u["falhas"] if dentro else 0) + 1
        c.execute("UPDATE ct_usuarios SET falhas=?, janela=?, bloqueio=? WHERE id=?",
                  (falhas, u["janela"] if dentro else agora, agora + 1800 if falhas >= 3 else 0, u["id"]))
        _log(c, login, "Senha errada", "", ip)
        return 401, {"ok": False, "erro": "Usuário ou senha incorretos."}
    c.execute("UPDATE ct_usuarios SET falhas=0, bloqueio=0 WHERE id=?", (u["id"],))
    _log(c, login, "Entrou", "", ip)
    return 200, {"ok": True, "token": _nova_sessao(c, u["id"]), "sessao": _pub(u)}


def sair(c, s, ip=""):
    c.execute("DELETE FROM ct_sess WHERE token=?", (s["_token"],))
    # demonstrações "até eu sair": acabam quando o sócio sai de todas as sessões
    if not c.execute("SELECT 1 FROM ct_sess WHERE usuario_id=? AND expira>?", (s["id"], time.time())).fetchone():
        n = c.execute("UPDATE ct_demos SET encerrada=? WHERE criado_por=? AND ate_sair=1 AND encerrada IS NULL", (time.time(), s["usuario"])).rowcount
        if n:
            _log(c, s["usuario"], "Demonstrações encerradas ao sair", str(n), ip)
            _avisar_apps()
    return 200, {"ok": True}


def minha_senha(c, s, atual, nova):
    u = c.execute("SELECT * FROM ct_usuarios WHERE id=?", (s["id"],)).fetchone()
    if not lgapi.confere_senha(str(atual or ""), u["senha"]):
        return 400, {"ok": False, "erro": "A senha atual não confere."}
    if len(str(nova or "")) < SENHA_MIN:
        return 400, {"ok": False, "erro": f"A nova senha precisa ter pelo menos {SENHA_MIN} caracteres."}
    c.execute("UPDATE ct_usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(nova), u["id"]))
    c.execute("DELETE FROM ct_sess WHERE usuario_id=? AND token<>?", (u["id"], s["_token"]))
    _log(c, s["usuario"], "Trocou a senha")
    return 200, {"ok": True}


# ---------------------------------------------------------------- demonstrações
def _ativa(d, agora=None):
    agora = agora or time.time()
    return d is not None and d["encerrada"] is None and (d["expira"] is None or d["expira"] > agora)


def demo(c, codigo):
    """A demonstração (linha) se o código existe; None se não existe."""
    if not re.fullmatch(r"[a-z0-9]{6,16}", codigo or ""):
        return None
    return c.execute("SELECT * FROM ct_demos WHERE codigo=?", (codigo,)).fetchone()


def demo_ativa(c, codigo):
    return _ativa(demo(c, codigo))


def empresas_demo(c):
    agora = time.time()
    return {"demo-" + d["codigo"] for d in c.execute("SELECT * FROM ct_demos WHERE sistema='rural' AND encerrada IS NULL") if _ativa(d, agora)}


def _demo_pub(d):
    agora = time.time()
    return {"id": d["id"], "codigo": d["codigo"], "sistema": d["sistema"], "cliente": d["cliente"] or "", "criadoPor": d["criado_por"],
            "criado": d["criado"], "expira": d["expira"], "ateSair": bool(d["ate_sair"]), "encerrada": d["encerrada"],
            "ativa": _ativa(d, agora), "acessos": d["acessos"], "ultimo": d["ultimo"]}


def criar_demo(c, s, d, ip=""):
    sistema = str(d.get("sistema") or "")
    if not any(x["id"] == sistema and x["demo"] for x in SISTEMAS):
        return 400, {"ok": False, "erro": "Este sistema ainda não tem demonstração."}
    ate_sair = bool(d.get("ateSair"))
    try:
        horas = int(d.get("horas") or 24)
    except (TypeError, ValueError):
        horas = 24
    if not ate_sair and horas not in PRAZOS:
        return 400, {"ok": False, "erro": "Escolha um prazo da lista."}
    agora = time.time()
    # "até eu sair" também tem limite (7 dias) para nunca ficar esquecida aberta
    expira = agora + (7 * 86400 if ate_sair else horas * 3600)
    codigo = "".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10))
    did = "dm" + secrets.token_hex(6)
    c.execute("INSERT INTO ct_demos(id, codigo, sistema, cliente, criado_por, criado, expira, ate_sair) VALUES(?,?,?,?,?,?,?,?)",
              (did, codigo, sistema, str(d.get("cliente") or "").strip()[:80], s["usuario"], agora, expira, 1 if ate_sair else 0))
    if sistema == "rural":
        import lgrural
        lgrural.semear_demo(lgrural._db(), "demo-" + codigo, str(d.get("cliente") or "").strip()[:60])
    _log(c, s["usuario"], "Demonstração criada", f"{sistema} {codigo} {d.get('cliente') or ''}", ip)
    return 200, {"ok": True, "demo": _demo_pub(c.execute("SELECT * FROM ct_demos WHERE id=?", (did,)).fetchone())}


def encerrar_demo(c, s, did, ip=""):
    n = c.execute("UPDATE ct_demos SET encerrada=? WHERE id=? AND encerrada IS NULL", (time.time(), str(did))).rowcount
    if n:
        _log(c, s["usuario"], "Demonstração encerrada", did, ip)
        _avisar_apps()
    return 200, {"ok": True}


def _avisar_apps():
    try:
        import lgrural
        lgrural.esquecer_demos()
    except Exception:
        pass


def registrar_acesso(c, codigo):
    c.execute("UPDATE ct_demos SET acessos=acessos+1, ultimo=? WHERE codigo=?", (time.time(), codigo))


def _limpar(c):
    """Uma vez por hora: apaga os dados das demonstrações terminadas há mais de 3 dias."""
    if time.time() - _pronto["limpo"] < 3600:
        return
    _pronto["limpo"] = time.time()
    limite = time.time() - 3 * 86400
    velhas = [r["codigo"] for r in c.execute("SELECT codigo FROM ct_demos WHERE coalesce(encerrada, expira) < ?", (limite,))]
    if velhas:
        try:
            import lgrural
            for cod in velhas:
                lgrural.apagar_empresa(lgrural._db(), "demo-" + cod)
        except Exception as e:
            print("central: limpeza de demonstrações", repr(e), flush=True)
    c.execute("DELETE FROM ct_sess WHERE expira < ?", (time.time(),))


def painel(c, s):
    _limpar(c)
    demos = [_demo_pub(d) for d in c.execute("SELECT * FROM ct_demos ORDER BY criado DESC LIMIT 60")]
    try:
        bloq = sum(1 for x in lgapi.ip_lista() if x["ativo"])
    except Exception:
        bloq = 0
    try:
        import lgmonitor
        r = lgmonitor.resumo(lgmonitor._db())
        vistos = set(r["msgsVistas"])
        adm = {"alertas": len(r["alertas"]), "criticos": sum(1 for a in r["alertas"] if a["nivel"] == "critico"),
               "vencimentos": len(r["vencimentos"]), "mensagens": sum(1 for m in r["mensagens"] if m.get("id") not in vistos),
               "itens": [{"nivel": a["nivel"], "titulo": a["titulo"]} for a in r["alertas"]][:6] + [{"nivel": v["nivel"], "titulo": v["titulo"]} for v in r["vencimentos"]][:6]}
    except Exception as e:
        print("central: resumo da administração", repr(e), flush=True)
        adm = None
    return {"ok": True, "bloqueados": bloq, "sessao": {k: v for k, v in s.items() if not k.startswith("_")}, "sistemas": SISTEMAS,
            "prazos": [{"horas": h, "nome": n} for h, n in PRAZOS.items()], "demos": demos, "admin": adm,
            "aparelhosPend": _ap_pend(), "chamadosAbertos": _chamados_abertos()}


def _chamados_abertos():
    try:
        return sum(1 for x in lgapi.suporte_lista() if x.get("status") == "aberto")
    except Exception:
        return 0


def _ap_pend():
    try:
        import lgacesso
        return lgacesso.aparelhos_pendentes(lgacesso._db())
    except Exception:
        return 0


# ---------------------------------------------------------------- HTTP
def _resp(h, cod, d, cors=False):
    corpo = json.dumps(d, ensure_ascii=False).encode("utf-8")
    h.send_response(cod)
    if cors:
        h.send_header("Access-Control-Allow-Origin", "*")
    h.send_header("Content-Type", "application/json; charset=utf-8")
    h.send_header("Content-Length", str(len(corpo)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(corpo)
    return True


def _ip(h):
    return (h.headers.get("X-Forwarded-For") or h.client_address[0]).split(",")[0].strip()


def manifest(base):
    base = base if re.fullmatch(r"/([a-z0-9-]+/)?", base or "") else "/"
    return {"name": "GR Central", "short_name": "GR Central", "description": "Área restrita da GR Software: sistemas e demonstrações.",
            "lang": "pt-BR", "id": base, "start_url": base, "scope": base, "display": "standalone", "background_color": "#f3f5f8", "theme_color": "#10233d",
            "icons": [{"src": base + "icone-192.png", "sizes": "192x192", "type": "image/png"},
                      {"src": base + "icone-512.png", "sizes": "512x512", "type": "image/png"}]}


_KIT = {"t": 0, "zip": b""}
_KIT_DIR = __import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "ferramentas", "kit-impressao")


def kit_impressao():
    """Zip com o instalador da impressão direta (QZ Tray + certificado público da GR)."""
    import io, os, zipfile, urllib.request
    if _KIT["zip"] and time.time() - _KIT["t"] < 3600:
        return _KIT["zip"]
    cert = b""
    try:
        with urllib.request.urlopen("https://restaurante.grsoftware.com.br/api/qz-cert", timeout=10) as r:
            cert = r.read()
    except Exception:
        cert = b""
    cp = os.path.join(_KIT_DIR, "gr-impressao.crt")
    if b"BEGIN CERTIFICATE" in cert:
        try:
            open(cp, "wb").write(cert)
        except Exception:
            pass
    elif os.path.exists(cp):
        cert = open(cp, "rb").read()
    if b"BEGIN CERTIFICATE" not in cert:
        raise RuntimeError("certificado indisponível")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for nome in ("INSTALAR-IMPRESSAO-GR.bat", "instalar.ps1", "LEIA-ME.txt"):
            z.write(os.path.join(_KIT_DIR, nome), "GR-Impressao/" + nome)
        z.writestr("GR-Impressao/gr-impressao.crt", cert)
    _KIT.update(t=time.time(), zip=buf.getvalue())
    return _KIT["zip"]


def _nomes_clientes(c):
    """Nome de cada Câmara/cliente para a tela Conectados (lido uma vez por pedido)."""
    nomes = {}
    try:
        nomes.update({("camara", x["id"]): x.get("nome") or x["id"] for x in lgapi.camaras()})
    except Exception:
        pass
    try:
        import lgacesso
        for r in lgacesso._db().execute("SELECT sistema, id, nome FROM ct_clientes"):
            nomes[("comercio" if r["sistema"] == "restaurante" else r["sistema"], r["id"])] = r["nome"] or r["id"]
    except Exception:
        pass
    try:
        import lgemail
        for r in lgemail._db().execute("SELECT id, nome FROM em_orgs"):
            nomes[("email", r["id"])] = r["nome"]
    except Exception:
        pass
    nomes[("central", "GR")] = "Sócios da GR"
    return lambda s, cli: nomes.get((s, cli), cli)


def rota(h, metodo):
    caminho = h.path.split("?", 1)[0]
    if not caminho.startswith("/api/central/"):
        return False
    if not lgapi.ativo():
        return _resp(h, 503, {"ok": False, "erro": "Banco de dados desligado neste servidor."})
    acao = caminho[len("/api/central/"):].strip("/")
    q = {k: v[0] for k, v in parse_qs(h.path.split("?", 1)[1] if "?" in h.path else "").items()}
    corpo = {}
    if metodo == "POST":
        if h.headers.get("X-LG") != "1" and acao != "fale":   # "fale" vem de outros sites (sem cookie, sem login)
            return _resp(h, 403, {"ok": False, "erro": "Requisição recusada."})
        tam = int(h.headers.get("Content-Length", "0") or 0)
        if tam > 50_000:
            return _resp(h, 413, {"ok": False, "erro": "Pedido grande demais."})
        try:
            corpo = json.loads(h.rfile.read(tam).decode("utf-8") or "{}") if tam else {}
        except Exception:
            return _resp(h, 400, {"ok": False, "erro": "Pedido inválido."})
    ip = _ip(h)
    try:
        if acao == "manifest.json":
            b = json.dumps(manifest(q.get("b", "/")), ensure_ascii=False).encode("utf-8")
            h.send_response(200)
            h.send_header("Content-Type", "application/manifest+json; charset=utf-8")
            h.send_header("Content-Length", str(len(b)))
            h.end_headers()
            h.wfile.write(b)
            return True
        if acao == "kit-impressao" and metodo in ("GET", "HEAD"):
            try:
                b = kit_impressao()
            except Exception:
                return _resp(h, 503, {"ok": False, "erro": "Kit indisponível agora. Tente de novo em instantes."})
            h.send_response(200)
            h.send_header("Content-Type", "application/zip")
            h.send_header("Content-Disposition", 'attachment; filename="GR-Impressao.zip"')
            h.send_header("Content-Length", str(len(b)))
            h.send_header("Cache-Control", "no-cache")
            h.end_headers()
            if metodo == "GET":
                h.wfile.write(b)
            return True
        if acao == "rest/socio" and metodo == "POST":
            # o Lambda confere se quem mexe na configuração do WhatsApp da GR está logado na Central
            with lgapi._trava:
                u = _sessao_sem_presenca(_db(), str(corpo.get("token") or ""))
            return _resp(h, 200 if u else 403, {"ok": bool(u), "nome": (u or {}).get("nome", "")})
        if acao.startswith("rest/") and metodo == "POST":
            # chamado pelo servidor do LegislaGov Restaurante (Lambda na Amazon)
            import lgacesso
            with lgapi._trava:
                rc = lgacesso._db()
                if acao == "rest/cadastro":   # "Crie uma conta" do GR Comércio (fica esperando a GR ligar a um comércio)
                    corpo["ua"] = h.headers.get("User-Agent", "")
                    cod, r = lgacesso.rest_cadastro(rc, corpo, ip)
                    if cod == 200:
                        _log(_db(), "cadastro", "Comércio: conta criada", f"{str(corpo.get('nome'))[:60]} ({str(corpo.get('usuario'))[:30]})", ip)
                    return _resp(h, cod, r)
                if acao == "rest/entrar":
                    import lgseg
                    rip = str(corpo.get("ip") or "")[:64]
                    if not corpo.get("ponte"):
                        pc = lgseg.portao("restaurante", corpo, rip)
                        if pc:
                            return _resp(h, *pc)
                    cod, r = lgacesso.rest_entrar(rc, corpo.get("usuario"), corpo.get("senha"), corpo.get("tipo"),
                                                  corpo.get("dev"), rip, str(corpo.get("ua") or "")[:300],
                                                  corpo.get("codigo"), corpo.get("ponte"), corpo.get("aceite"))
                    if not corpo.get("ponte"):
                        cod, r = lgseg.depois("restaurante", corpo, rip, cod, r)
                    return _resp(h, cod, r)
                if acao in ("rest/plano", "rest/chave"):   # o caixa vê o plano e ativa uma chave (pela sessão do usuário)
                    import lgassin
                    cod, ss = lgacesso.rest_sessao(rc, str(corpo.get("token") or ""))
                    if not ss.get("ok"):
                        return _resp(h, 401, {"ok": False, "erro": "Entre de novo no sistema."})
                    if acao == "rest/plano":
                        return _resp(h, 200, {"ok": True, **lgassin.info(rc, ss["cliente"])})
                    if ss.get("perfil") not in (None, "adm"):
                        return _resp(h, 403, {"ok": False, "erro": "Só o administrador do comércio pode ativar a chave."})
                    return _resp(h, *lgassin.usar_chave(rc, ss["cliente"], corpo.get("chave"), ss.get("nome", "")))
                if acao == "rest/sessao":
                    return _resp(h, *lgacesso.rest_sessao(rc, str(corpo.get("token") or "")))
                if acao == "rest/appinfo":   # tela de entrada do app de celular: o cliente entra com PIN?
                    return _resp(h, *lgacesso.rest_appinfo(rc, str(corpo.get("cliente") or "")[:60]))
                if acao == "rest/atendimento":   # Ajustes › WhatsApp: horário de atendimento do robô (25/12/2026)
                    return _resp(h, *lgacesso.rest_atendimento(rc, str(corpo.get("token") or ""), corpo.get("atend")))
                if acao == "rest/pin":   # o dono troca o PIN de entrada (Ajustes do app)
                    return _resp(h, *lgacesso.rest_pin(rc, str(corpo.get("token") or ""), corpo.get("atual"), corpo.get("novo")))
                if acao == "rest/sair":
                    return _resp(h, *lgacesso.rest_sair(rc, str(corpo.get("token") or "")))
                if acao == "rest/ativo":   # o app do garçom (entra com nome + PIN) confere se o cliente está liberado
                    cli = str(corpo.get("cliente") or "")
                    return _resp(h, 200, {"ok": True, "ativo": not lgacesso.bloqueado("restaurante", cli),
                                          "tipo": lgacesso.tipo_cliente(rc, cli), "whatsapp": lgacesso.whatsapp_cliente(rc, cli),
                                          "atend": lgacesso.atend_cliente(rc, cli), "ajustes": lgacesso.ajustes_cliente(rc, cli)})
                if acao == "rest/saida":   # o Lambda busca o e-mail que este servidor pediu para enviar
                    import lgenvio
                    m = lgenvio.retirar(corpo.get("id"))
                    return _resp(h, 200 if m else 404, {"ok": bool(m), **({k: m[k] for k in ("para", "assunto", "texto", "de")} if m else {})})
            return _resp(h, 404, {"ok": False})
        if acao == "captcha" and metodo == "GET":   # imagem nova (botão "trocar imagem" das telas de login)
            import lgseg
            with lgapi._trava:
                return _resp(h, 200, {"ok": True, "captcha": lgseg.captcha_novo()}, cors=True)
        if acao == "termos" and metodo == "GET":
            import lgseg
            return _resp(h, 200, {"ok": True, **lgseg.termos_info()}, cors=True)
        if acao == "fale" and metodo == "POST":   # Fale com o desenvolvedor (todos os sistemas)
            import lgseg
            with lgapi._trava:
                return _resp(h, *lgseg.fale_receber(corpo, ip, h.headers.get("User-Agent", "")), cors=True)
        if acao == "licenca" and metodo == "GET":
            # consultado pelo servidor do LegislaGov Restaurante (e futuros sistemas fora deste servidor)
            import lgacesso
            sis, cli = str(q.get("s", "")), str(q.get("c", ""))
            if sis not in lgacesso.SISTEMAS or not re.fullmatch(r"[a-z0-9-]{1,60}", cli):
                return _resp(h, 400, {"ok": False})
            r = {"ok": True, "ativo": not lgacesso.bloqueado(sis, cli)}
            if sis == "restaurante":   # aviso de vencimento dentro do caixa (só os dias que faltam, nada pessoal)
                import lgassin
                with lgapi._trava:
                    a = lgassin.info(lgacesso._db(), cli)
                if a["dias"] is not None and a["dias"] <= 7:
                    r.update({"dias": a["dias"], "vence": a["venceTxt"], "teste": a["plano"] == "teste"})
            return _resp(h, 200, r, cors=True)
        if acao.startswith("aulas/"):
            # videoaulas: página pública grsoftware.com.br/aulas/ (código de acesso de quem comprou)
            import lgaulas
            with lgapi._trava:
                c = _db()
                if acao == "aulas/vitrine" and metodo == "GET":
                    return _resp(h, *lgaulas.vitrine(c))
                if acao == "aulas/entrar" and metodo == "POST":
                    return _resp(h, *lgaulas.entrar(c, corpo.get("codigo"), ip))
                tok = h.headers.get("Authorization", "")
                tok = tok[7:].strip() if tok.lower().startswith("bearer ") else ""
                if acao == "aulas/ativar" and metodo == "POST":
                    return _resp(h, *lgaulas.ativar(c, corpo, ip))
                if acao == "aulas/login" and metodo == "POST":
                    return _resp(h, *lgaulas.login(c, corpo, ip))
                if acao == "aulas/painel" and metodo == "GET":
                    return _resp(h, *lgaulas.painel(c, tok))
                if acao == "aulas/sair" and metodo == "POST":
                    return _resp(h, *lgaulas.sair(c, tok))
                if acao == "aulas/lista" and metodo == "GET":
                    auth = h.headers.get("Authorization", "")
                    return _resp(h, *lgaulas.lista(c, auth[7:].strip() if auth.lower().startswith("bearer ") else ""))
            return _resp(h, 404, {"ok": False})
        with lgapi._trava:
            c = _db()
            if acao == "entrar" and metodo == "POST":
                import lgseg
                pc = lgseg.portao("central", corpo, ip)
                if pc:
                    return _resp(h, *pc)
                cod, r = entrar(c, corpo.get("usuario"), corpo.get("senha"), ip)
                cod, r = lgseg.depois("central", corpo, ip, cod, r)
                if cod in (401, 429):
                    lgapi._falha_ip(ip, None, "Central")
                return _resp(h, cod, r)
            auth = h.headers.get("Authorization", "")
            s = sessao(c, auth[7:].strip() if auth.lower().startswith("bearer ") else "")
            if not s:
                return _resp(h, 401, {"ok": False, "erro": "Sua sessão terminou. Entre de novo."})
            if acao == "eu" and metodo == "GET":
                return _resp(h, 200, painel(c, s))
            if acao == "sair" and metodo == "POST":
                return _resp(h, *sair(c, s, ip))
            if acao == "minha-senha" and metodo == "POST":
                return _resp(h, *minha_senha(c, s, corpo.get("atual"), corpo.get("nova")))
            if acao == "demos" and metodo == "POST":
                return _resp(h, *criar_demo(c, s, corpo, ip))
            # ---- videoaulas: códigos de acesso e aulas
            if acao.startswith("admin/aulas"):
                import lgaulas
                if acao == "admin/aulas" and metodo == "GET":
                    return _resp(h, *lgaulas.admin(c))
                if acao == "admin/aulas/codigo" and metodo == "POST":
                    cod, r = lgaulas.novo_codigo(c, s["usuario"], corpo)
                    if cod == 200:
                        _log(c, s["usuario"], "Código de videoaulas criado", f"{r['nome']} · {corpo.get('cliente') or ''} · final {r['codigo'][-4:]}", ip)
                    return _resp(h, cod, r)
                if acao == "admin/aulas/revogar" and metodo == "POST":
                    _log(c, s["usuario"], "Código de videoaulas revogado", str(corpo.get("id")), ip)
                    return _resp(h, *lgaulas.revogar(c, corpo.get("id")))
                if acao == "admin/aulas/aula" and metodo == "POST":
                    return _resp(h, *lgaulas.salvar_aula(c, corpo))
                if acao == "admin/aulas/aula/excluir" and metodo == "POST":
                    return _resp(h, *lgaulas.excluir_aula(c, corpo.get("id")))
            # ---- Fale com o desenvolvedor (mensagens dos sistemas) e aceites dos Termos de uso
            if acao.startswith("admin/fale") or acao == "admin/termos":
                import lgseg
                if acao == "admin/fale" and metodo == "GET":
                    return _resp(h, 200, lgseg.fale_lista())
                if acao == "admin/fale/acao" and metodo == "POST":
                    cod, r = lgseg.fale_acao(corpo, s["usuario"])
                    if cod == 200 and corpo.get("acao") in ("responder", "apagar"):
                        _log(c, s["usuario"], "Mensagem " + ("respondida" if corpo.get("acao") == "responder" else "apagada"), str(corpo.get("id")), ip)
                    return _resp(h, cod, r)
                if acao == "admin/fale/modelos" and metodo == "POST":
                    return _resp(h, 200, {"ok": True, "modelos": lgseg.salvar_modelos(corpo.get("modelos"))})
                if acao == "admin/termos" and metodo == "GET":
                    return _resp(h, 200, {"ok": True, "versao": lgseg.TERMOS_VERSAO, "aceites": lgseg.termos_lista()})
            # ---- chamados de suporte das Câmaras (31/12/2026): a Câmara abre pelo painel; a GR responde aqui
            if acao == "chamados" and metodo == "GET":
                return _resp(h, 200, {"ok": True, "itens": lgapi.suporte_lista()})
            if acao == "chamados/responder" and metodo == "POST":
                erro, ch = lgapi.suporte_responder(str(corpo.get("camara") or ""), str(corpo.get("id") or ""), corpo.get("texto"),
                                                   str(corpo.get("status") or ""), s["usuario"], s.get("nome") or SOCIOS.get(s["usuario"], ""))
                if erro:
                    return _resp(h, 400, {"ok": False, "erro": erro})
                _log(c, s["usuario"], "Chamado de suporte respondido" if str(corpo.get("texto") or "").strip() else "Situação do chamado mudada", f"{corpo.get('camara')} · {corpo.get('id')} · {ch.get('status')}", ip)
                return _resp(h, 200, {"ok": True, "chamado": ch})
            if acao == "demos/encerrar" and metodo == "POST":
                return _resp(h, *encerrar_demo(c, s, corpo.get("id"), ip))
            # ---- aparelhos autorizados por usuário (até 3) e registro de acessos com IP
            # ---- quem está conectado agora em cada sistema
            if acao == "conectados" and metodo == "GET":
                import lgpresenca
                return _resp(h, 200, lgpresenca.lista(nome_cliente=_nomes_clientes(c)))
            # ---- histórico de entradas e saídas por dia (horário de Brasília), por sistema
            if acao == "conectados/historico" and metodo == "GET":
                import lgpresenca
                import datetime as _dt
                br = _dt.timezone(_dt.timedelta(hours=-3))
                try:
                    d0 = _dt.datetime.strptime(str(q.get("dia") or ""), "%Y-%m-%d").replace(tzinfo=br)
                except Exception:
                    d0 = _dt.datetime.now(br).replace(hour=0, minute=0, second=0, microsecond=0)
                dias = max(1, min(31, int(q.get("dias") or 1) if str(q.get("dias") or "1").isdigit() else 1))
                ini = d0.timestamp() - (dias - 1) * 86400
                r = lgpresenca.historico(ini, d0.timestamp() + 86400, str(q.get("sistema") or "")[:20], nome_cliente=_nomes_clientes(c))
                r["dia"] = d0.strftime("%Y-%m-%d")
                return _resp(h, 200, r)
            # ---- auditoria (23/12/2026): o que foi feito pela Central, só leitura. Filtra por termos (código, nome do cliente, nomes dos usuários)
            if acao == "admin/auditoria" and metodo == "GET":
                import lgacesso
                termos = [t.strip() for t in str(q.get("q") or "").split("|") if len(t.strip()) >= 2][:30]
                try:
                    dias = max(1, min(365, int(str(q.get("dias") or "90"))))
                except Exception:
                    dias = 90
                sql, args = "SELECT quando, por, acao, detalhe, ip FROM ct_log WHERE quando >= ?", [time.time() - dias * 86400]
                if termos:
                    sql += " AND (" + " OR ".join(["detalhe LIKE ?"] * len(termos)) + ")"
                    args += ["%" + t.replace("%", "").replace("_", "") + "%" for t in termos]
                sql += " ORDER BY id DESC LIMIT 300"
                master = s["usuario"] in lgacesso.MASTERS
                itens = [{"quando": r["quando"], "por": r["por"], "acao": r["acao"], "detalhe": r["detalhe"], "ip": (r["ip"] or "") if master else ""}
                         for r in c.execute(sql, args)]
                return _resp(h, 200, {"ok": True, "dias": dias, "itens": itens})
            # ---- contas da própria Central (sócios): só o master cria, troca senha ou exclui (02/12/2026)
            if acao == "admin/socios" and metodo == "GET":
                import lgacesso
                l = []
                for u in c.execute("SELECT * FROM ct_usuarios ORDER BY criado"):
                    e = c.execute("SELECT max(quando) m FROM ct_log WHERE por=? AND acao LIKE 'Entrou%'", (u["usuario"],)).fetchone()
                    n = c.execute("SELECT count(*) n FROM ct_sess WHERE usuario_id=? AND expira>?", (u["id"], time.time())).fetchone()
                    l.append({"id": u["id"], "usuario": u["usuario"], "nome": u["nome"], "criado": u["criado"], "ultimo": e["m"] if e else None,
                              "sessoes": n["n"] if n else 0, "master": u["usuario"] in lgacesso.MASTERS, "bloqueado": (u["bloqueio"] or 0) > time.time()})
                return _resp(h, 200, {"ok": True, "eu_master": s["usuario"] in lgacesso.MASTERS, "socios": l})
            if acao == "admin/socio" and metodo == "POST":
                import lgacesso
                if s["usuario"] not in lgacesso.MASTERS:
                    return _resp(h, 403, {"ok": False, "erro": "Só o usuário master cria ou muda contas da Central."})
                op = str(corpo.get("acao") or "")
                login = re.sub(r"[^a-z0-9._-]", "", str(corpo.get("usuario") or "").strip().lower())[:40]
                nome = str(corpo.get("nome") or "").strip()[:80]
                if not login:
                    return _resp(h, 400, {"ok": False, "erro": "Escreva o usuário (só letras minúsculas, números, ponto ou traço)."})
                u = c.execute("SELECT * FROM ct_usuarios WHERE usuario=?", (login,)).fetchone()
                senha = str(corpo.get("senha") or "").strip() or "".join(secrets.choice("abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(12))
                if op in ("criar", "senha") and len(senha) < SENHA_MIN:
                    return _resp(h, 400, {"ok": False, "erro": f"A senha precisa ter pelo menos {SENHA_MIN} caracteres."})
                if op == "criar":
                    if u:
                        return _resp(h, 409, {"ok": False, "erro": "Esse usuário já existe. Use “Senha nova”."})
                    if len(nome) < 2:
                        return _resp(h, 400, {"ok": False, "erro": "Escreva o nome da pessoa."})
                    c.execute("INSERT INTO ct_usuarios(id, usuario, nome, senha, criado) VALUES(?,?,?,?,?)",
                              ("ct-" + login, login, nome, lgapi.hash_senha(senha), time.time()))
                    _log(c, s["usuario"], "Conta da Central criada", login, ip)
                    return _resp(h, 200, {"ok": True, "usuario": login, "senha": senha})
                if not u:
                    return _resp(h, 404, {"ok": False, "erro": "Usuário não encontrado."})
                if login in lgacesso.MASTERS or u["id"] == s["id"]:
                    return _resp(h, 400, {"ok": False, "erro": "A conta master muda a senha em “Senha”, no topo."})
                if op == "senha":
                    c.execute("UPDATE ct_usuarios SET senha=?, falhas=0, bloqueio=0 WHERE id=?", (lgapi.hash_senha(senha), u["id"]))
                    c.execute("DELETE FROM ct_sess WHERE usuario_id=?", (u["id"],))
                    _log(c, s["usuario"], "Senha nova na conta da Central", login, ip)
                    return _resp(h, 200, {"ok": True, "usuario": login, "senha": senha})
                if op == "excluir":
                    c.execute("DELETE FROM ct_sess WHERE usuario_id=?", (u["id"],))
                    c.execute("DELETE FROM ct_usuarios WHERE id=?", (u["id"],))
                    _log(c, s["usuario"], "Conta da Central excluída", login, ip)
                    return _resp(h, 200, {"ok": True})
                return _resp(h, 400, {"ok": False, "erro": "Ação inválida."})
            if acao == "seguranca/aparelhos" and metodo == "GET":
                import lgacesso
                return _resp(h, 200, lgacesso.aparelhos_lista(lgacesso._db()))
            if acao == "seguranca/aparelho" and metodo == "POST":
                import lgacesso
                cod, r = lgacesso.aparelho_acao(lgacesso._db(), corpo)
                if cod == 200:
                    _log(c, s["usuario"], "Aparelho " + {"liberar": "liberado", "recusar": "recusado", "remover": "removido"}.get(corpo.get("acao"), "?"),
                         f"{r['rotulo']} · {r['nome']}", ip)
                return _resp(h, cod, r)
            # ---- endereços (IP) bloqueados no servidor
            if acao == "seguranca/ips" and metodo == "GET":
                return _resp(h, 200, {"ok": True, "ips": lgapi.ip_lista(), "voce": ip})
            if acao == "seguranca/ip" and metodo == "POST":
                alvo = str(corpo.get("ip", "")).strip()
                import ipaddress
                try:
                    ipaddress.ip_address(alvo)
                except ValueError:
                    return _resp(h, 400, {"ok": False, "erro": "Endereço inválido."})
                if alvo == ip and corpo.get("acao") != "desbloquear":
                    return _resp(h, 400, {"ok": False, "erro": "Esse é o endereço que você está usando agora."})
                if corpo.get("acao") == "desbloquear":
                    lgapi.ip_desbloquear(alvo, s["usuario"])
                else:
                    lgapi.ip_bloquear(alvo, str(corpo.get("motivo") or "bloqueado na Central")[:200], s["usuario"],
                                      segundos=None if corpo.get("acao") == "sempre" else int(corpo.get("horas") or 24) * 3600,
                                      sempre=corpo.get("acao") == "sempre")
                _log(c, s["usuario"], "Endereço " + ("desbloqueado" if corpo.get("acao") == "desbloquear" else "bloqueado"), alvo, ip)
                return _resp(h, 200, {"ok": True})
            # ---- sistemas e clientes: liga e desliga o acesso
            if acao in ("admin/sistemas", "admin/acesso", "admin/cliente", "admin/cliente/whatsapp", "admin/cliente/atendimento", "admin/cliente/ajustes"):
                import lgacesso
                ac = lgacesso._db()
                if acao == "admin/sistemas" and metodo == "GET":
                    out = lgacesso.painel(ac)
                    import lgassin
                    for x in out.get("restaurante", []):
                        x["assin"] = lgassin.info(ac, x["id"])
                    return _resp(h, 200, out)
                if acao == "admin/acesso" and metodo == "POST":
                    bloq = bool(corpo.get("bloquear"))
                    cod, r = lgacesso.definir(str(corpo.get("sistema", "")), str(corpo.get("cliente", "")), str(corpo.get("usuario", "")),
                                              bloq, corpo.get("motivo"), s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Acesso " + ("cortado" if bloq else "liberado"),
                             f"{corpo.get('sistema')}/{corpo.get('cliente')}" + (f"/{corpo.get('nome') or corpo.get('usuario')}" if corpo.get("usuario") else ""), ip)
                    return _resp(h, cod, r)
                if acao == "admin/cliente/ajustes" and metodo == "POST":   # 25/12/2026: o que o comércio vê nos Ajustes + modalidade de atendimento
                    cli = str(corpo.get("cliente") or "")
                    if not ac.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone():
                        return _resp(h, 404, {"ok": False, "erro": "Cliente não encontrado."})
                    antes = lgacesso.ajustes_cliente(ac, cli) or {"bloq": ["licenca", "tipo", "waTec"], "delModo": "ambos"}
                    novo = lgacesso.limpar_ajustes(corpo.get("ajustes"))
                    ac.execute("UPDATE ct_clientes SET ajustes=? WHERE sistema='restaurante' AND id=?", (json.dumps(novo), cli))
                    lib = sorted(set(antes.get("bloq") or []) - set(novo["bloq"])); blq = sorted(set(novo["bloq"]) - set(antes.get("bloq") or []))
                    det = cli + (" · liberou: " + ",".join(lib) if lib else "") + (" · bloqueou: " + ",".join(blq) if blq else "") + (" · modalidade: " + str(antes.get("delModo") or "ambos") + " → " + novo["delModo"] if (antes.get("delModo") or "ambos") != novo["delModo"] else "")
                    _log(c, s["usuario"], "Comércio: ajustes do cliente", det, ip)
                    return _resp(h, 200, {"ok": True, "ajustes": novo})
                if acao == "admin/cliente/atendimento" and metodo == "POST":   # 24/12/2026: dias e horário de atendimento do comércio
                    cli = str(corpo.get("cliente") or "")
                    if not ac.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone():
                        return _resp(h, 404, {"ok": False, "erro": "Cliente não encontrado."})
                    a = lgacesso.limpar_atend(corpo.get("atend")) if corpo.get("atend") else None
                    if corpo.get("atend") and not a:
                        return _resp(h, 400, {"ok": False, "erro": "Escolha pelo menos um dia e os horários de início e fim."})
                    ac.execute("UPDATE ct_clientes SET atend=? WHERE sistema='restaurante' AND id=?", (json.dumps(a) if a else "", cli))
                    _log(c, s["usuario"], "Comércio: horário de atendimento " + ("salvo" if a else "retirado"), cli + (" · " + ",".join(map(str, a["dias"])) + " " + a["ini"] + "-" + a["fim"] + " · fora: " + a["fora"] if a else ""), ip)
                    return _resp(h, 200, {"ok": True, "atend": a})
                if acao == "admin/cliente/whatsapp" and metodo == "POST":   # só a GR liga o pacote WhatsApp com robô
                    cli, on = str(corpo.get("cliente") or ""), bool(corpo.get("on"))
                    if not ac.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone():
                        return _resp(h, 404, {"ok": False, "erro": "Cliente não encontrado."})
                    ac.execute("UPDATE ct_clientes SET whatsapp=? WHERE sistema='restaurante' AND id=?", (1 if on else 0, cli))
                    _log(c, s["usuario"], "Comércio: WhatsApp com robô " + ("liberado" if on else "desligado"), cli, ip)
                    return _resp(h, 200, {"ok": True})
                if acao == "admin/cliente" and metodo == "POST":
                    cod, r = lgacesso.salvar_cliente(ac, corpo)
                    if cod == 200:
                        _log(c, s["usuario"], "Comércio: cliente " + ("alterado" if corpo.get("id") else "criado"),
                             f"{corpo.get('nome')} ({lgacesso.TIPOS.get(corpo.get('tipo'), 'Restaurante')})", ip)
                    return _resp(h, cod, r)
            if acao in ("admin/chaves", "admin/chaves/nova", "admin/chaves/revogar", "admin/rest/abrir", "admin/rest/teste"):
                import lgacesso
                import lgassin
                ac = lgacesso._db()
                if acao == "admin/chaves" and metodo == "GET":
                    return _resp(h, 200, {"ok": True, "chaves": lgassin.listar_chaves(ac)})
                if acao == "admin/chaves/nova" and metodo == "POST":
                    cod, r = lgassin.gerar_chave(ac, corpo.get("plano"), s["usuario"], corpo.get("obs"), corpo.get("tipo"))
                    if cod == 200:
                        _log(c, s["usuario"], "Chave de acesso gerada", f"{r['planoNome']} · final {r['final']}", ip)
                    return _resp(h, cod, r)
                if acao == "admin/chaves/revogar" and metodo == "POST":
                    return _resp(h, *lgassin.revogar_chave(ac, corpo.get("final")))
                if acao == "admin/rest/abrir" and metodo == "POST":
                    CASA_DE = {"restaurante-1": "https://casasaravalli.grsoftware.com.br/sistema", "quitanda-da-roca": "https://quitandavonena.grsoftware.com.br/painel",
                               "esfiharia-carol": "https://esfihariadacarol.grsoftware.com.br/painel", "barbearia-pedro": "https://pedrobarbearia.grsoftware.com.br/"}
                    cli = str(corpo.get("cliente") or "")
                    k = ac.execute("SELECT nome, tipo FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone()
                    if not k:
                        return _resp(h, 404, {"ok": False, "erro": "Comércio não encontrado."})
                    cod = lgacesso.ponte_criar(ac, s["usuario"], cli)
                    _log(c, s["usuario"], "Entrou no caixa pelo suporte", k["nome"], ip)
                    app = str(corpo.get("app") or "")
                    nm = (k["nome"] or "").lower()
                    base = ("https://papelaria.grsoftware.com.br/" if "papelaria" in nm else "https://barbearia.grsoftware.com.br/" if "barbearia" in nm else "https://acougue.grsoftware.com.br/") if (k["tipo"] or "") == "acougue" else "https://restaurante.grsoftware.com.br/"
                    if "layout novo" in nm:   # cópia da Casa para o layout novo (07/12/2026)
                        base = "https://restaurante.grsoftware.com.br/novo"
                    if cli in CASA_DE:   # 30/12/2026: empresa com endereço próprio abre no endereço dela
                        base = CASA_DE[cli]
                    return _resp(h, 200, {"ok": True, "url": base + "?entrar=" + cod, "nome": k["nome"]})
                if acao == "admin/rest/teste" and metodo == "POST":
                    pap = corpo.get("tipo") == "papelaria"   # papelaria = comércio aberto no endereço papelaria.
                    tipo = "acougue" if pap else (corpo.get("tipo") if corpo.get("tipo") in lgacesso.TIPOS else "restaurante")
                    from datetime import datetime as _dt
                    nome = "Teste " + ("papelaria" if pap else {"acougue": "comércio", "restaurante": "restaurante"}.get(tipo, tipo)) + " " + _dt.now(lgassin.BR).strftime("%d/%m %H:%M")
                    cod, r = lgacesso.salvar_cliente(ac, {"sistema": "restaurante", "nome": nome, "tipo": tipo, "responsavel": "GR (teste)", "obs": "ambiente de teste"})
                    if cod != 200:
                        return _resp(h, cod, r)
                    lgassin.renovar(ac, r["id"], "cortesia")
                    p = lgacesso.ponte_criar(ac, s["usuario"], r["id"])
                    base = "https://papelaria.grsoftware.com.br/" if pap else "https://acougue.grsoftware.com.br/" if tipo == "acougue" else "https://restaurante.grsoftware.com.br/"
                    _log(c, s["usuario"], "Criou ambiente de teste", nome, ip)
                    return _resp(h, 200, {"ok": True, "url": base + "?entrar=" + p, "nome": nome, "cliente": r["id"]})
            if acao in ("admin/assin/venda", "admin/assin/renovar") and metodo == "POST":
                import lgacesso
                import lgassin
                ac = lgacesso._db()
                if acao == "admin/assin/venda":
                    cod, r = lgassin.provisionar(ac, corpo, s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Venda rápida: comércio criado", f"{corpo.get('nome')} · {r['plano']} · vence {r['venceTxt']}", ip)
                    return _resp(h, cod, r)
                cod, r = lgassin.renovar(ac, corpo.get("cliente"), corpo.get("plano"), corpo.get("dias"), corpo.get("ate"))
                if cod == 200:
                    _log(c, s["usuario"], "Assinatura renovada", f"{corpo.get('cliente')} · {corpo.get('plano')} · vence {r['venceTxt']}", ip)
                return _resp(h, cod, r)
            if acao == "admin/email" and metodo == "POST":
                import lgacesso
                cod, r = lgacesso.email_admin(lgacesso._db(), corpo)
                if cod == 200:
                    _log(c, s["usuario"], "E-mail do usuário definido", f"{corpo.get('sistema')}/{corpo.get('id')}: {corpo.get('email') or '(sem e-mail)'}", ip)
                return _resp(h, cod, r)
            if acao == "admin/camara/salvar" and metodo == "POST":
                cod, r = lgapi.salvar_camara(corpo, s["usuario"])
                if cod == 200:
                    _log(c, s["usuario"], "Câmara " + ("alterada" if corpo.get("id") else "cadastrada"), f"{r['camara']['nome']} ({r['camara']['id']})", ip)
                return _resp(h, cod, r)
            if acao in ("admin/camara/lista", "admin/camara/aprovar", "admin/camara/areas", "admin/camara/link") and metodo == "POST":
                import lgacesso
                ac = lgacesso._db()
                with lgapi._trava:
                    if acao == "admin/camara/lista":
                        cod, r = lgacesso.camara_lista(ac, corpo)
                    else:
                        cod, r = {"admin/camara/aprovar": lgacesso.camara_aprovar, "admin/camara/areas": lgacesso.camara_areas,
                                  "admin/camara/link": lgacesso.camara_link}[acao](ac, corpo, s["usuario"])
                if cod == 200 and acao != "admin/camara/lista":
                    _log(c, s["usuario"], {"admin/camara/aprovar": "Câmara: cadastro " + ("recusado" if corpo.get("acao") == "recusar" else "aprovado"),
                                           "admin/camara/areas": "Câmara: painéis do usuário", "admin/camara/link": "Câmara: link de senha enviado"}[acao],
                         f"{corpo.get('camara')}/{corpo.get('id')}", ip)
                return _resp(h, cod, r)
            if acao in ("admin/camara/usuario", "admin/camara/editar", "admin/camara/senha", "admin/rest/perfil") and metodo == "POST":
                import lgacesso
                ac = lgacesso._db()
                if acao == "admin/rest/perfil":
                    cod, r = lgacesso.rest_perfil(ac, corpo.get("id"), corpo.get("perfil"))
                    if cod == 200:
                        _log(c, s["usuario"], "Restaurante: função alterada", f"{r['nome']} → {r['perfil']}", ip)
                    return _resp(h, cod, r)
                f = {"admin/camara/usuario": lgacesso.camara_criar, "admin/camara/editar": lgacesso.camara_editar,
                     "admin/camara/senha": lgacesso.camara_senha}[acao]
                cod, r = f(ac, corpo, s["usuario"])
                if cod == 200:
                    _log(c, s["usuario"], {"admin/camara/usuario": "Câmara: usuário criado", "admin/camara/editar": "Câmara: cargo alterado",
                                           "admin/camara/senha": "Câmara: senha nova"}[acao], str(corpo.get("usuario") or corpo.get("id")), ip)
                return _resp(h, cod, r)
            if acao == "admin/rest/menus" and metodo == "POST":   # telas liberadas por usuário do caixa (17/12/2026)
                import lgacesso
                cod, r = lgacesso.rest_menus(lgacesso._db(), corpo.get("id"), corpo.get("menus"))
                if cod == 200:
                    _log(c, s["usuario"], "Comércio: telas do usuário", f"{r['nome']}: {', '.join(r['menus']) if r['menus'] else 'todas'}", ip)
                return _resp(h, cod, r)
            if acao == "admin/rest/menus/lista":
                import lgacesso
                return _resp(h, 200, {"ok": True, "menus": lgacesso.MENUS_REST})
            if acao in ("admin/rest/cadastros", "admin/rest/cadastro/vincular", "admin/rest/cadastro/recusar"):
                import lgacesso
                ac = lgacesso._db()
                if acao == "admin/rest/cadastros":
                    return _resp(h, *lgacesso.rest_cad_lista(ac))
                if metodo != "POST":
                    return _resp(h, 405, {"ok": False})
                if acao == "admin/rest/cadastro/vincular":
                    cod, r = lgacesso.rest_cad_vincular(ac, corpo, s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Comércio: conta nova liberada", f"{r['nome']} ({r['usuario']}) → {r['clienteNome']} · {r['perfil']}", ip)
                    return _resp(h, cod, r)
                cod, r = lgacesso.rest_cad_recusar(ac, corpo, s["usuario"])
                if cod == 200:
                    _log(c, s["usuario"], "Comércio: conta nova recusada", r["nome"], ip)
                return _resp(h, cod, r)
            if acao in ("admin/rest/usuario", "admin/rest/senha", "admin/rest/excluir") and metodo == "POST":
                import lgacesso
                ac = lgacesso._db()
                if acao == "admin/rest/usuario":
                    cod, r = lgacesso.rest_criar(ac, corpo)
                    if cod == 200:
                        _log(c, s["usuario"], "Restaurante: usuário criado", str(corpo.get("usuario")), ip)
                    return _resp(h, cod, r)
                if acao == "admin/rest/senha":
                    cod, r = lgacesso.rest_senha(ac, corpo.get("id"), corpo.get("senha"))
                    if cod == 200:
                        _log(c, s["usuario"], "Restaurante: senha nova", r["usuario"], ip)
                    return _resp(h, cod, r)
                _log(c, s["usuario"], "Restaurante: usuário excluído", str(corpo.get("id")), ip)
                return _resp(h, *lgacesso.rest_excluir(ac, corpo.get("id")))
            # ---- administração geral: monitoramento, gastos e vencimentos, mensagens da equipe técnica
            if acao == "admin/clinicas/impressao" and metodo == "POST":
                cod, r = cl_impressao(c, corpo, s["usuario"])
                if cod == 200:
                    _log(c, s["usuario"], "GR Saúde: impressoras e etiquetas", str(corpo.get("hosp")), ip)
                return _resp(h, cod, r)
            if acao in ("admin/clinicas", "admin/clinicas/hospital", "admin/clinicas/usuario"):
                if acao == "admin/clinicas" and metodo == "GET":
                    return _resp(h, *cl_lista(c))
                if metodo == "POST":
                    f = cl_hosp if acao == "admin/clinicas/hospital" else cl_usuario
                    cod, r = f(c, corpo, s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "GR Saúde: " + ("hospital salvo" if f is cl_hosp else "acesso salvo"), _txt(corpo.get("nome"), 80), ip)
                    return _resp(h, cod, r)
            if acao.startswith("admin/"):
                import lgmonitor
                mc = lgmonitor._db()
                if acao == "admin/resumo" and metodo == "GET":
                    return _resp(h, 200, lgmonitor.resumo(mc))
                if metodo != "POST":
                    return _resp(h, 404, {"ok": False, "erro": "Rota não encontrada."})
                if acao == "admin/verificar":
                    threading.Thread(target=lgmonitor.verificar, daemon=True).start()
                    return _resp(h, 200, {"ok": True, "rodando": True})
                if acao == "admin/visto":
                    return _resp(h, *lgmonitor.marcar_visto(mc, [str(i) for i in (corpo.get("ids") or [])][:200]))
                if acao == "admin/gasto":
                    cod, r = lgmonitor.salvar_gasto(mc, corpo, s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Gasto salvo", str(corpo.get("nome", ""))[:80], ip)
                    return _resp(h, cod, r)
                if acao == "admin/gasto/excluir":
                    _log(c, s["usuario"], "Gasto excluído", str(corpo.get("id")), ip)
                    return _resp(h, *lgmonitor.excluir_gasto(mc, corpo.get("id")))
                if acao == "admin/pagar":
                    cod, r = lgmonitor.pagar(mc, corpo, s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Pagamento registrado", str(corpo.get("gasto")), ip)
                    return _resp(h, cod, r)
                if acao == "admin/pagamento/excluir":
                    _log(c, s["usuario"], "Pagamento excluído", str(corpo.get("id")), ip)
                    return _resp(h, *lgmonitor.excluir_pagamento(mc, corpo.get("id")))
                if acao == "admin/dolar":
                    return _resp(h, *lgmonitor.definir_dolar(mc, corpo.get("valor")))
            # ---- administração do LegislaGov Rural (todas as hortas)
            if acao.startswith("rural/"):
                import lgrural
                rc = lgrural._db()
                if acao == "rural/hortas" and metodo == "GET":
                    return _resp(h, 200, {"ok": True, "hortas": lgrural.central_hortas(rc)})
                if acao == "rural/usuarios" and metodo == "GET":
                    us, vend = lgrural.central_usuarios(rc, str(q.get("e", "")))
                    return _resp(h, 200, {"ok": True, "usuarios": us, "vendedores": vend})
                if acao == "rural/senha" and metodo == "POST":
                    cod, r = lgrural.central_senha(rc, str(corpo.get("id", "")), corpo.get("senha"))
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: senha nova", f"{r['empresa']}/{r['usuario']}", ip)
                    return _resp(h, cod, r)
                if acao == "rural/usuario" and metodo == "POST" and corpo.get("id"):
                    cod, r = lgrural.central_editar_usuario(rc, str(corpo.get("e", "")), corpo)
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: usuário alterado", f"{corpo.get('e')}/{corpo.get('usuario')} ({corpo.get('perfil')})", ip)
                    return _resp(h, cod, r)
                if acao == "rural/excluir" and metodo == "POST":
                    cod, r = lgrural.central_excluir_usuario(rc, str(corpo.get("e", "")), corpo.get("id"))
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: usuário excluído", f"{corpo.get('e')}/{corpo.get('usuario') or corpo.get('id')}", ip)
                    return _resp(h, cod, r)
                if acao == "rural/horta/editar" and metodo == "POST":
                    cod, r = lgrural.central_renomear_horta(rc, str(corpo.get("e", "")), corpo.get("nome"), s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: horta renomeada", f"{corpo.get('e')} → {corpo.get('nome')}", ip)
                    return _resp(h, cod, r)
                if acao == "rural/usuario" and metodo == "POST":
                    import lgacesso
                    if str(corpo.get("email") or "").strip() and not lgacesso.email_ok(corpo.get("email")):
                        return _resp(h, 400, {"ok": False, "erro": "E-mail inválido."})
                    cod, r = lgrural.central_criar_usuario(rc, str(corpo.get("e", "")), corpo)
                    if cod == 200 and str(corpo.get("email") or "").strip():
                        lgacesso.email_definir(lgacesso._db(), "rural", "rural:" + r["id"], corpo.get("email"))
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: usuário criado", f"{corpo.get('e')}/{corpo.get('usuario')} ({corpo.get('perfil')})", ip)
                    return _resp(h, cod, r)
                if acao == "rural/suspender" and metodo == "POST":
                    cod, r = lgrural.central_suspender(rc, str(corpo.get("e", "")), bool(corpo.get("suspender")), corpo.get("motivo"), s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: acesso " + ("suspenso" if corpo.get("suspender") else "liberado"), str(corpo.get("e")), ip)
                    return _resp(h, cod, r)
                if acao == "rural/horta" and metodo == "POST":
                    cod, r = lgrural.central_nova_horta(rc, corpo.get("nome"), s["usuario"])
                    if cod == 200:
                        _log(c, s["usuario"], "Rural: horta criada", r["codigo"], ip)
                    return _resp(h, cod, r)
        return _resp(h, 404, {"ok": False, "erro": "Rota não encontrada."})
    except Exception as e:
        print("central:", acao, repr(e), flush=True)
        return _resp(h, 400, {"ok": False, "erro": "Não foi possível concluir."})


# Quem está conectado (Central → Conectados)
import lgpresenca as _pres
_sessao_sem_presenca = sessao


def sessao(c, token):
    s = _sessao_sem_presenca(c, token)
    if s:
        _pres.marcar("central", "GR", s.get("id"), s.get("nome", ""), s.get("usuario", ""), token)
    return s
