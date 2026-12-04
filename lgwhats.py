"""
LegislaGov — Atendimento WhatsApp (Cloud API oficial da Meta), só biblioteca padrão do Python.

Usa o mesmo banco SQLite do LegislaGov (LG_BANCO=1), em tabelas próprias (wa_*): nada das
tabelas da Câmara é lido ou alterado. Os logins são os mesmos usuários da Câmara (ou da
Prefeitura), separados por endereço (cada domínio de ferramentas/aws/dominios.txt é um "cliente").

O que tem:
  - vários números por Câmara (ex.: atendimento geral e Ouvidoria), cada um ligado à Meta;
  - setores e filas: o robô mostra o menu de setores e cada opção cai na fila daquele setor;
    quem é membro de um setor vê as conversas dele (administrador e supervisor veem todos);
  - setor sigiloso (Ouvidoria): só os membros veem; cada manifestação ganha protocolo OUV-AAAA-NNNNN;
  - transferência entre setores e entre servidores; histórico guardado 5 anos;
  - fotos, áudios, vídeos e documentos: recebidos (baixados da Meta e guardados no servidor) e enviados;
  - horário de atendimento (mensagem automática fora do horário);
  - mensagens iniciadas pela Câmara com modelos aprovados pela Meta;
  - relatórios (por setor, servidor, número e dia; tempo de 1ª resposta) e exportação completa.
Na Prefeitura de Neves (câmara "prefeitura-*", sem setores configurados) continua o menu antigo da Tributação.

Rotas (GET/POST):
  /api/whatsapp/webhook        Meta (verificação e avisos; assinatura X-Hub-Signature-256)
  /api/whatsapp/conversas      conversas que o usuário pode ver
  /api/whatsapp/enviar         {conversa, texto}
  /api/whatsapp/arquivo        {conversa, nome, tipo, dados(base64), legenda}
  /api/whatsapp/midia?m=ID     arquivo de uma mensagem
  /api/whatsapp/acao           {conversa, acao: lida|assumir|encerrar|fila|transferir, setor, para, nota}
  /api/whatsapp/modelos        modelos aprovados na Meta (por número)
  /api/whatsapp/iniciar        {numero, tel, modelo, idioma, parametros}
  /api/whatsapp/relatorio      ?ini=AAAA-MM-DD&fim=AAAA-MM-DD[&formato=csv]   — administrador/supervisor
  /api/whatsapp/exportar       ZIP com conversas, mensagens e arquivos          — administrador
  /api/whatsapp/config         configuração (sem os segredos)                   — administrador
  /api/whatsapp/equipe         logins do atendimento                            — administrador
"""
import base64
import csv
import datetime
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http.cookies import SimpleCookie

import lgapi

try:
    from zoneinfo import ZoneInfo
    FUSO = ZoneInfo("America/Sao_Paulo")
except Exception:   # pragma: no cover
    FUSO = datetime.timezone(datetime.timedelta(hours=-3))

GRAPH = "https://graph.facebook.com/v21.0"
GUARDA_ANOS = 5
MAX_ARQUIVO = 16 * 1024 * 1024          # limite da Meta para áudio e vídeo; vale para tudo que a equipe envia
MAX_BAIXAR = 25 * 1024 * 1024
_limpeza = {"ultima": 0.0}

# ---------------------------------------------------------------- textos
ASSUNTOS = {"1": "IPTU", "2": "ISS", "3": "Taxa de Licença", "4": "ITBI", "5": "Receitas Diversas", "6": "Água e Esgoto"}

PADRAO = {   # Prefeitura (menu antigo da Tributação)
    "municipio": "Prefeitura de Neves Paulista",
    "msg_boas_vindas": "Olá! Este é o atendimento digital da {municipio}.\nEscolha o setor (responda só com o número):\n1 – Tributação",
    "msg_tributacao": "Tributação. Sobre o que deseja falar?\n1 – IPTU\n2 – ISS\n3 – Taxa de Licença\n4 – ITBI\n5 – Receitas Diversas\n6 – Água e Esgoto\n9 – Falar com atendente\n0 – Voltar",
    "msg_encaminhado": "Certo: {assunto}. A segunda via e a consulta automática de débitos serão ligadas em breve ao sistema da Prefeitura. Já passei sua conversa para um atendente; aguarde, por favor.",
    "msg_atendente": "Já passei sua conversa para um atendente. Aguarde, por favor.",
    "msg_fora": "Este canal atende exclusivamente o setor de Tributação no momento.",
    "msg_encerrada": "Atendimento encerrado. Se precisar de algo mais, é só mandar uma mensagem.",
    "msg_itbi": "Para calcular o ITBI, envie aqui o contrato, a minuta ou a escritura (PDF ou foto). Um atendente confere e envia a guia.",
}

PADRAO_CAMARA = {   # Câmaras (menu de setores)
    "municipio": "Câmara Municipal",
    "msg_boas_vindas": "Olá! Este é o atendimento oficial da {municipio} pelo WhatsApp.\nEscolha uma opção (responda só com o número):\n{menu}",
    "msg_setor": "Certo: {setor}. Sua conversa já está com a equipe; aguarde, por favor. Se quiser, já pode escrever sua dúvida ou enviar documentos.",
    "msg_ouvidoria": "Você está na Ouvidoria da {municipio}. Sua manifestação recebeu o protocolo {protocolo}.\nEscreva aqui o que deseja registrar (pode enviar fotos e documentos). Só a equipe da Ouvidoria tem acesso a esta conversa.",
    "msg_fora": "Não entendi. Responda só com o número de uma das opções:\n{menu}",
    "msg_fora_horario": "Nosso atendimento funciona {dias}, das {inicio} às {fim}. Sua mensagem ficou registrada e será respondida no próximo horário de atendimento.",
    "msg_encerrada": "Atendimento encerrado. Obrigado pelo contato! Se precisar de algo mais, é só mandar uma mensagem.",
}

SETORES_PADRAO = [
    {"id": "secretaria", "nome": "Secretaria e Protocolo", "sigiloso": False, "membros": [], "ativo": True},
    {"id": "ouvidoria", "nome": "Ouvidoria", "sigiloso": True, "membros": [], "ativo": True},
    {"id": "gabinetes", "nome": "Gabinetes dos vereadores", "sigiloso": False, "membros": [], "ativo": True},
    {"id": "presidencia", "nome": "Presidência", "sigiloso": False, "membros": [], "ativo": True},
]
DIAS_NOME = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]


# ---------------------------------------------------------------- banco
def _db():
    c = lgapi._db()
    if not getattr(_db, "_pronto", False):
        c.executescript("""
        CREATE TABLE IF NOT EXISTS wa_conversas(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT NOT NULL, tel TEXT NOT NULL,
            nome TEXT, status TEXT NOT NULL DEFAULT 'bot', menu TEXT, assunto TEXT, atendente TEXT, atendente_nome TEXT,
            nao_lidas INTEGER NOT NULL DEFAULT 0, aberta REAL NOT NULL, atualizada REAL NOT NULL, encerrada REAL, ultima_entrada REAL);
        CREATE INDEX IF NOT EXISTS ix_wa_conv ON wa_conversas(camara, tel, status);
        CREATE INDEX IF NOT EXISTS ix_wa_conv_data ON wa_conversas(camara, atualizada);
        CREATE TABLE IF NOT EXISTS wa_mensagens(id INTEGER PRIMARY KEY AUTOINCREMENT, conversa INTEGER NOT NULL, camara TEXT NOT NULL,
            origem TEXT NOT NULL, texto TEXT, tipo TEXT, wa_id TEXT UNIQUE, autor TEXT, quando REAL NOT NULL, erro TEXT);
        CREATE INDEX IF NOT EXISTS ix_wa_msg ON wa_mensagens(conversa, id);
        CREATE TABLE IF NOT EXISTS wa_config(camara TEXT PRIMARY KEY, valor TEXT NOT NULL);
        """)
        novas = {"wa_conversas": [("numero", "TEXT"), ("setor", "TEXT"), ("protocolo", "TEXT"), ("sigilosa", "INTEGER NOT NULL DEFAULT 0"),
                                  ("primeira_resposta", "REAL"), ("assumida", "REAL"), ("transferencias", "INTEGER NOT NULL DEFAULT 0"),
                                  ("aviso_horario", "REAL")],
                 "wa_mensagens": [("midia", "TEXT"), ("autor_id", "TEXT")]}
        for tab, cols in novas.items():
            tem = {r[1] for r in c.execute(f"PRAGMA table_info({tab})").fetchall()}
            for nome, tipo in cols:
                if nome not in tem:
                    c.execute(f"ALTER TABLE {tab} ADD COLUMN {nome} {tipo}")
        _db._pronto = True
    return c


def _prefeitura(camara, cfg):
    """Menu antigo (Tributação) só para a Prefeitura que ainda não configurou setores."""
    return str(camara).startswith("prefeitura") and not cfg.get("setores")


def _padroes(camara, cfg):
    return PADRAO if _prefeitura(camara, cfg) else PADRAO_CAMARA


def config(camara):
    r = _db().execute("SELECT valor FROM wa_config WHERE camara=?", (camara,)).fetchone()
    cfg = {}
    if r:
        try:
            cfg = json.loads(r["valor"])
        except Exception:
            cfg = {}
    mudou = False
    if not cfg.get("verify_token"):
        cfg["verify_token"] = "lg-" + secrets.token_hex(12)
        mudou = True
    if "setores" not in cfg and not str(camara).startswith("prefeitura"):
        cfg["setores"] = json.loads(json.dumps(SETORES_PADRAO))
        mudou = True
    if mudou:
        _gravar_config(camara, cfg)
    return cfg


def _gravar_config(camara, cfg):
    _db().execute("INSERT INTO wa_config(camara, valor) VALUES(?,?) ON CONFLICT(camara) DO UPDATE SET valor=excluded.valor",
                  (camara, json.dumps(cfg, ensure_ascii=False)))


def _setores(cfg):
    return [s for s in (cfg.get("setores") or []) if isinstance(s, dict) and s.get("id")]


def _setor(cfg, sid):
    return next((s for s in _setores(cfg) if s["id"] == sid), None)


def _numeros(cfg):
    """Números ligados à Meta. Configuração antiga (um número só) vira a lista de um item."""
    nums = [n for n in (cfg.get("numeros") or []) if isinstance(n, dict) and n.get("id")]
    if not nums and cfg.get("phone_number_id"):
        nums = [{"id": str(cfg["phone_number_id"]), "nome": "Principal", "numero": cfg.get("numero", ""),
                 "waba_id": cfg.get("waba_id", ""), "setor": ""}]
    return nums


def _numero(cfg, pnid):
    nums = _numeros(cfg)
    return next((n for n in nums if n["id"] == str(pnid or "")), nums[0] if nums else None)


def _credenciais(cfg, pnid=None):
    n = _numero(cfg, pnid)
    return ((n or {}).get("token") or cfg.get("token"), (n or {}).get("id") or cfg.get("phone_number_id"))


def _texto(camara, cfg, chave, **campos):
    pad = _padroes(camara, cfg)
    t = (cfg.get(chave) or pad.get(chave) or PADRAO_CAMARA.get(chave) or "")
    campos.setdefault("municipio", cfg.get("municipio") or pad["municipio"])
    for k, v in campos.items():
        t = t.replace("{" + k + "}", str(v))
    return t


def _menu_setores(cfg):
    ativos = [s for s in _setores(cfg) if s.get("ativo", True)]
    return ativos, "\n".join(f"{i} – {s['nome']}" for i, s in enumerate(ativos, 1))


def _limpar_antigas():
    """Guarda do histórico: apaga conversas encerradas há mais de 5 anos (uma vez por dia), com os arquivos."""
    if time.time() - _limpeza["ultima"] < 86400:
        return
    _limpeza["ultima"] = time.time()
    limite = time.time() - GUARDA_ANOS * 365.25 * 86400
    c = _db()
    ids = [r[0] for r in c.execute("SELECT id FROM wa_conversas WHERE status='encerrada' AND encerrada < ?", (limite,)).fetchall()]
    for i in ids:
        for m in c.execute("SELECT midia FROM wa_mensagens WHERE conversa=? AND midia IS NOT NULL", (i,)).fetchall():
            try:
                os.remove(_caminho_midia(json.loads(m[0])["arq"]))
            except Exception:
                pass
        c.execute("DELETE FROM wa_mensagens WHERE conversa=?", (i,))
        c.execute("DELETE FROM wa_conversas WHERE id=?", (i,))
    if ids:
        lgapi.registrar("sistema", "sistema", "WhatsApp: limpeza do histórico", f"{len(ids)} conversa(s) com mais de {GUARDA_ANOS} anos")


def _conversa_ativa(camara, tel, nome=None, numero=""):
    c = _db()
    r = c.execute("SELECT * FROM wa_conversas WHERE camara=? AND tel=? AND COALESCE(numero,'')=? AND status!='encerrada' ORDER BY id DESC LIMIT 1",
                  (camara, tel, numero or "")).fetchone()
    if r:
        if nome and nome != r["nome"]:
            c.execute("UPDATE wa_conversas SET nome=? WHERE id=?", (nome, r["id"]))
        return dict(r), False
    agora = time.time()
    cur = c.execute("INSERT INTO wa_conversas(camara, tel, nome, status, menu, aberta, atualizada, numero) VALUES(?,?,?,?,?,?,?,?)",
                    (camara, tel, nome or "", "bot", "", agora, agora, numero or ""))
    return dict(c.execute("SELECT * FROM wa_conversas WHERE id=?", (cur.lastrowid,)).fetchone()), True


def _guardar(conv_id, camara, origem, texto, tipo="text", wa_id=None, autor=None, quando=None, erro=None, midia=None, autor_id=None):
    try:
        cur = _db().execute("INSERT INTO wa_mensagens(conversa, camara, origem, texto, tipo, wa_id, autor, quando, erro, midia, autor_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                            (conv_id, camara, origem, texto, tipo, wa_id, autor, quando or time.time(), erro,
                             json.dumps(midia, ensure_ascii=False) if midia else None, autor_id))
        _db().execute("UPDATE wa_conversas SET atualizada=? WHERE id=?", (time.time(), conv_id))
        return cur.lastrowid
    except Exception:   # mensagem repetida (a Meta reenvia quando não recebe resposta rápida)
        return None


def _novo_protocolo(camara, cfg, conv_id):
    """A manifestação entra no Painel da Ouvidoria (lgo_v1) com o mesmo protocolo que o cidadão recebe."""
    c = _db()
    r = c.execute("SELECT * FROM wa_conversas WHERE id=?", (conv_id,)).fetchone()
    msgs = [m["texto"] for m in c.execute("SELECT texto FROM wa_mensagens WHERE conversa=? AND origem='in' ORDER BY id", (conv_id,)).fetchall()]
    texto = "\n".join(t for t in msgs if t and not re.fullmatch(r"\s*\d{1,2}\s*", t))[:4000]
    try:
        return lgapi.ouvidoria_registrar(camara, {
            "canal": "whatsapp", "categoria": "Manifestação", "assunto": "Manifestação pelo WhatsApp",
            "texto": texto or "(a pessoa ainda vai escrever a manifestação pelo WhatsApp)",
            "nome": (r["nome"] if r else "") or "", "telefone": "+" + (r["tel"] if r else ""), "anonimo": False,
            "whatsapp": {"conversa": conv_id, "numero": (r["numero"] if r else "") or ""}}, "whatsapp")
    except Exception as e:   # sem o painel (ex.: banco da Câmara indisponível), numera aqui mesmo
        print("whatsapp ouvidoria:", repr(e)[:200], flush=True)
        ano = datetime.datetime.now(FUSO).year
        k = f"seq_ouvidoria_{ano}"
        cfg[k] = int(cfg.get(k, 0)) + 1
        _gravar_config(camara, cfg)
        return f"OUV-{ano}-W{cfg[k]:04d}"


def _por_no_setor(camara, cfg, conv_id, setor):
    """Coloca a conversa num setor (fila). Ouvidoria: marca sigilosa e dá protocolo. Devolve o protocolo (ou None)."""
    s = _setor(cfg, setor)
    if not s:
        return None
    c = _db()
    r = c.execute("SELECT protocolo FROM wa_conversas WHERE id=?", (conv_id,)).fetchone()
    prot = None
    if s.get("sigiloso"):
        prot = (r["protocolo"] if r else None) or _novo_protocolo(camara, cfg, conv_id)
        c.execute("UPDATE wa_conversas SET setor=?, assunto=?, sigilosa=1, protocolo=? WHERE id=?", (s["id"], s["nome"], prot, conv_id))
    else:
        c.execute("UPDATE wa_conversas SET setor=?, assunto=? WHERE id=?", (s["id"], s["nome"], conv_id))
    return prot


# ---------------------------------------------------------------- horário
def _fora_do_horario(cfg, agora=None):
    h = cfg.get("horario") or {}
    if not h.get("ativo"):
        return False
    d = datetime.datetime.fromtimestamp(agora or time.time(), FUSO)
    dias = h.get("dias") if isinstance(h.get("dias"), list) else [0, 1, 2, 3, 4]
    if d.weekday() not in dias:
        return True
    hm = d.strftime("%H:%M")
    return not (str(h.get("inicio", "08:00")) <= hm < str(h.get("fim", "17:00")))


def _texto_horario(camara, cfg):
    h = cfg.get("horario") or {}
    dias = sorted(h.get("dias") if isinstance(h.get("dias"), list) else [0, 1, 2, 3, 4])
    if dias == [0, 1, 2, 3, 4, 5, 6]:
        dtxt = "todos os dias"
    elif dias == [0, 1, 2, 3, 4]:
        dtxt = "de segunda a sexta"
    elif dias == [0, 1, 2, 3, 4, 5]:
        dtxt = "de segunda a sábado"
    else:
        nomes = [DIAS_NOME[i] for i in dias if 0 <= i < 7]
        dtxt = "às " + ", ".join(nomes[:-1]) + (" e " + nomes[-1] if len(nomes) > 1 else (nomes[0] if nomes else ""))
    return _texto(camara, cfg, "msg_fora_horario", dias=dtxt, inicio=h.get("inicio", "08:00"), fim=h.get("fim", "17:00"))


# ---------------------------------------------------------------- envio pela Meta
def _erro_meta(e):
    try:
        info = json.loads(e.read().decode("utf-8")).get("error", {})
        msg = info.get("error_user_msg") or info.get("message") or str(e)
        if info.get("code") == 131047:
            msg = "Passaram 24 horas desde a última mensagem desta pessoa; a Meta só deixa responder com modelo aprovado."
        return msg
    except Exception:
        return str(e)


def _post_meta(token, caminho, corpo, tipo="application/json"):
    req = urllib.request.Request(f"{GRAPH}/{caminho}", data=corpo, method="POST",
                                 headers={"Authorization": "Bearer " + token, "Content-Type": tipo})
    try:
        with urllib.request.urlopen(req, timeout=40) as resp:
            return json.loads(resp.read().decode("utf-8")), None
    except urllib.error.HTTPError as e:
        return None, _erro_meta(e)[:300]
    except Exception as e:
        return None, ("Sem conexão com a Meta: " + str(e))[:300]


def _mandar(cfg, numero, tel, conteudo):
    """Manda uma mensagem (dict com type e o conteúdo). Devolve (wa_id, erro)."""
    token, pnid = _credenciais(cfg, numero)
    if not token or not pnid:
        return None, "WhatsApp ainda não conectado (falta o token ou o ID do número)."
    corpo = json.dumps({"messaging_product": "whatsapp", "recipient_type": "individual", "to": tel, **conteudo}).encode("utf-8")
    d, erro = _post_meta(token, f"{urllib.parse.quote(str(pnid))}/messages", corpo)
    if erro:
        return None, erro
    return (d.get("messages") or [{}])[0].get("id"), None


def _enviar_meta(cfg, tel, texto, numero=None):
    return _mandar(cfg, numero, tel, {"type": "text", "text": {"preview_url": False, "body": texto[:4096]}})


def _enviar_e_guardar(camara, conv_id, tel, texto, origem, autor, numero=None, autor_id=None):
    with lgapi._trava:
        cfg = config(camara)
    wa_id, erro = _enviar_meta(cfg, tel, texto, numero)
    with lgapi._trava:
        _guardar(conv_id, camara, origem, texto, wa_id=wa_id, autor=autor, erro=erro, autor_id=autor_id)
        if origem == "out" and not erro:
            _db().execute("UPDATE wa_conversas SET primeira_resposta=COALESCE(primeira_resposta, ?) WHERE id=?", (time.time(), conv_id))
    return erro


def _subir_midia(cfg, numero, nome, mime, dados):
    token, pnid = _credenciais(cfg, numero)
    if not token or not pnid:
        return None, "WhatsApp ainda não conectado (falta o token ou o ID do número)."
    lim = "----lg" + secrets.token_hex(12)
    partes = []
    for k, v in (("messaging_product", "whatsapp"), ("type", mime)):
        partes.append(f"--{lim}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    nome_seguro = re.sub(r'[\r\n"]', "", nome) or "arquivo"
    partes.append(f"--{lim}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{nome_seguro}\"\r\nContent-Type: {mime}\r\n\r\n".encode() + dados + b"\r\n")
    partes.append(f"--{lim}--\r\n".encode())
    d, erro = _post_meta(token, f"{urllib.parse.quote(str(pnid))}/media", b"".join(partes), "multipart/form-data; boundary=" + lim)
    return (d or {}).get("id"), erro


def _tipo_whats(mime):
    if mime in ("image/jpeg", "image/png"):
        return "image"
    if mime in ("audio/ogg", "audio/mpeg", "audio/aac", "audio/amr", "audio/mp4", "audio/ogg; codecs=opus"):
        return "audio"
    if mime in ("video/mp4", "video/3gpp"):
        return "video"
    return "document"


# ---------------------------------------------------------------- arquivos (mídia)
def _pasta_midia(camara):
    p = os.path.join(lgapi.PASTA_DADOS, "wa-midia", re.sub(r"[^\w-]", "", camara), datetime.datetime.now(FUSO).strftime("%Y-%m"))
    os.makedirs(p, exist_ok=True)
    return p


def _caminho_midia(rel):
    base = os.path.realpath(os.path.join(lgapi.PASTA_DADOS, "wa-midia"))
    p = os.path.realpath(os.path.join(base, rel))
    if not p.startswith(base + os.sep):
        raise ValueError("caminho inválido")
    return p


def _guardar_arquivo(camara, nome, mime, dados):
    ext = os.path.splitext(nome)[1].lower()[:8] or mimetypes.guess_extension((mime or "").split(";")[0]) or ".bin"
    ext = re.sub(r"[^.\w]", "", ext)
    pasta = _pasta_midia(camara)
    arq = os.path.join(pasta, secrets.token_hex(10) + ext)
    with open(arq, "wb") as f:
        f.write(dados)
    rel = os.path.relpath(arq, os.path.join(lgapi.PASTA_DADOS, "wa-midia"))
    return {"arq": rel, "mime": (mime or "application/octet-stream").split(";")[0], "nome": nome[:120], "tam": len(dados)}


def _baixar_midia(camara, msg_id, media_id, nome, numero):
    """Baixa da Meta um arquivo recebido e guarda no servidor (chamado fora da trava)."""
    try:
        with lgapi._trava:
            cfg = config(camara)
        token, _ = _credenciais(cfg, numero)
        if not token:
            return
        req = urllib.request.Request(f"{GRAPH}/{urllib.parse.quote(str(media_id))}", headers={"Authorization": "Bearer " + token})
        with urllib.request.urlopen(req, timeout=20) as r:
            info = json.loads(r.read().decode("utf-8"))
        if int(info.get("file_size") or 0) > MAX_BAIXAR:
            raise ValueError("arquivo grande demais")
        req = urllib.request.Request(info["url"], headers={"Authorization": "Bearer " + token, "User-Agent": "LegislaGov/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            dados = r.read(MAX_BAIXAR + 1)
        if len(dados) > MAX_BAIXAR:
            raise ValueError("arquivo grande demais")
        mime = info.get("mime_type") or "application/octet-stream"
        if not os.path.splitext(nome)[1]:
            nome += mimetypes.guess_extension(mime.split(";")[0]) or ""
        m = _guardar_arquivo(camara, nome, mime, dados)
        with lgapi._trava:
            _db().execute("UPDATE wa_mensagens SET midia=? WHERE id=?", (json.dumps(m, ensure_ascii=False), msg_id))
    except Exception as e:
        print("whatsapp midia:", camara, msg_id, repr(e)[:200], flush=True)
        with lgapi._trava:
            _db().execute("UPDATE wa_mensagens SET erro=? WHERE id=?", ("Não foi possível baixar o arquivo da Meta.", msg_id))


# ---------------------------------------------------------------- robô
def _robo_prefeitura(camara, cfg, conv, nova, texto):
    """Menu antigo da Tributação (Prefeitura). Devolve (respostas, mudanças na conversa)."""
    t = (texto or "").strip()
    escolha = re.sub(r"[^0-9]", "", t)[:2] if len(t) <= 6 else ""
    menu = conv.get("menu") or ""
    tx = lambda k, **kw: _texto(camara, cfg, k, **kw)
    if conv["status"] in ("fila", "atendimento"):
        return [], {}
    if nova or not menu:
        return [tx("msg_boas_vindas")], {"menu": "raiz"}
    if menu == "raiz":
        if escolha == "1":
            return [tx("msg_tributacao")], {"menu": "trib"}
        return [tx("msg_fora"), tx("msg_boas_vindas")], {}
    if menu == "trib":
        if escolha == "0":
            return [tx("msg_boas_vindas")], {"menu": "raiz"}
        if escolha == "9":
            return [tx("msg_atendente")], {"status": "fila", "assunto": conv.get("assunto") or "Atendente", "menu": "fila"}
        if escolha == "4":
            return [tx("msg_itbi"), tx("msg_atendente")], {"status": "fila", "assunto": "ITBI", "menu": "fila"}
        if escolha in ASSUNTOS:
            a = ASSUNTOS[escolha]
            return [tx("msg_encaminhado", assunto=a)], {"status": "fila", "assunto": a, "menu": "fila"}
        return [tx("msg_tributacao")], {}
    return [], {}


def _robo_camara(camara, cfg, conv, nova, texto):
    """Menu de setores. Devolve (respostas, mudanças, setor escolhido)."""
    if conv["status"] in ("fila", "atendimento"):
        return [], {}, None
    ativos, menu = _menu_setores(cfg)
    num = _numero(cfg, conv.get("numero"))
    fixo = (num or {}).get("setor")
    if fixo and _setor(cfg, fixo):   # número exclusivo de um setor (ex.: número da Ouvidoria): vai direto
        return [], {"status": "fila", "menu": "fila"}, fixo
    if not ativos:
        return [], {"status": "fila", "menu": "fila", "assunto": "Atendimento"}, None
    if len(ativos) == 1:
        return [], {"status": "fila", "menu": "fila"}, ativos[0]["id"]
    t = (texto or "").strip()
    escolha = re.sub(r"[^0-9]", "", t)[:2] if len(t) <= 6 else ""
    if nova or not conv.get("menu"):
        return [_texto(camara, cfg, "msg_boas_vindas", menu=menu)], {"menu": "raiz"}, None
    if escolha and 1 <= int(escolha) <= len(ativos):
        return [], {"status": "fila", "menu": "fila"}, ativos[int(escolha) - 1]["id"]
    # quem escreve por extenso o nome do setor também é encaminhado
    baixo = t.lower()
    for s in ativos:
        if len(baixo) <= 40 and s["nome"].lower() in baixo:
            return [], {"status": "fila", "menu": "fila"}, s["id"]
    return [_texto(camara, cfg, "msg_fora", menu=menu)], {}, None


# ---------------------------------------------------------------- receber da Meta
def _texto_recebido(m):
    tipo = m.get("type", "")
    if tipo == "text":
        return m.get("text", {}).get("body", ""), "text", None
    if tipo == "button":
        return m.get("button", {}).get("text", ""), "text", None
    if tipo == "interactive":
        i = m.get("interactive", {})
        return (i.get("button_reply") or i.get("list_reply") or {}).get("title", ""), "text", None
    if tipo in ("document", "image", "audio", "video", "sticker"):
        d = m.get(tipo, {})
        nome = d.get("filename") or {"image": "Foto", "audio": "Áudio", "video": "Vídeo", "sticker": "Figurinha"}.get(tipo, "Arquivo")
        leg = d.get("caption") or ""
        return (f"[{nome}]" + (f" {leg}" if leg else "")), tipo, (d.get("id"), nome)
    if tipo == "location":
        loc = m.get("location", {})
        return f"[Localização] {loc.get('name') or ''} https://maps.google.com/?q={loc.get('latitude')},{loc.get('longitude')}".strip(), tipo, None
    if tipo == "contacts":
        return "[Contato compartilhado]", tipo, None
    return f"[{tipo or 'mensagem'}]", tipo or "outro", None


def receber(camara, corpo):
    """Processa o aviso da Meta. Devolve (envios, downloads) para fazer depois (fora da trava)."""
    envios, downloads = [], []
    cfg = config(camara)
    nums = _numeros(cfg)
    for entrada in corpo.get("entry", []) or []:
        for mud in entrada.get("changes", []) or []:
            v = mud.get("value", {}) or {}
            numero = str((v.get("metadata") or {}).get("phone_number_id") or "")
            if nums and numero and not any(n["id"] == numero for n in nums):
                continue   # aviso de um número que não é desta Câmara
            numero = numero or (nums[0]["id"] if nums else "")
            nomes = {c.get("wa_id"): (c.get("profile") or {}).get("name", "") for c in v.get("contacts", []) or []}
            for m in v.get("messages", []) or []:
                tel = str(m.get("from", ""))
                if not tel:
                    continue
                texto, tipo, media = _texto_recebido(m)
                conv, nova = _conversa_ativa(camara, tel, nomes.get(tel), numero)
                quando = float(m.get("timestamp") or time.time())
                mid = _guardar(conv["id"], camara, "in", texto, tipo, m.get("id"), None, quando)
                if mid is None:
                    continue   # repetida
                if media and media[0]:
                    downloads.append((mid, media[0], media[1], numero))
                _db().execute("UPDATE wa_conversas SET nao_lidas=nao_lidas+1, ultima_entrada=? WHERE id=?", (time.time(), conv["id"]))
                if cfg.get("robo_desligado"):
                    if conv["status"] == "bot":
                        _db().execute("UPDATE wa_conversas SET status='fila', menu='fila' WHERE id=?", (conv["id"],))
                    continue
                if _prefeitura(camara, cfg):
                    respostas, mudancas = _robo_prefeitura(camara, cfg, conv, nova, texto)
                    setor = None
                else:
                    respostas, mudancas, setor = _robo_camara(camara, cfg, conv, nova, texto)
                if mudancas:
                    sets = ", ".join(f"{k}=?" for k in mudancas)
                    _db().execute(f"UPDATE wa_conversas SET {sets} WHERE id=?", (*mudancas.values(), conv["id"]))
                if setor:
                    prot = _por_no_setor(camara, cfg, conv["id"], setor)
                    s = _setor(cfg, setor)
                    respostas.append(_texto(camara, cfg, "msg_ouvidoria", protocolo=prot) if prot else _texto(camara, cfg, "msg_setor", setor=s["nome"]))
                    if prot:
                        _guardar(conv["id"], camara, "sys", f"Manifestação na Ouvidoria · protocolo {prot}")
                    r = _db().execute("SELECT aviso_horario FROM wa_conversas WHERE id=?", (conv["id"],)).fetchone()
                    if _fora_do_horario(cfg) and not (r and r["aviso_horario"] and time.time() - r["aviso_horario"] < 12 * 3600):
                        respostas.append(_texto_horario(camara, cfg))
                        _db().execute("UPDATE wa_conversas SET aviso_horario=? WHERE id=?", (time.time(), conv["id"]))
                for r in respostas:
                    envios.append((conv["id"], tel, r, numero))
            # mensagens que a equipe mandou pelo celular (coexistência com o app WhatsApp Business)
            for m in (v.get("message_echoes") or []):
                tel = str(m.get("to", ""))
                if not tel:
                    continue
                texto, tipo, media = _texto_recebido(m)
                conv, _ = _conversa_ativa(camara, tel, None, numero)
                mid = _guardar(conv["id"], camara, "out", texto, tipo, m.get("id"), "Celular", float(m.get("timestamp") or time.time()))
                if mid and media and media[0]:
                    downloads.append((mid, media[0], media[1], numero))
            # confirmação de entrega/leitura e falhas de envio
            for st in (v.get("statuses") or []):
                if st.get("status") == "failed":
                    err = ((st.get("errors") or [{}])[0].get("title") or "falha na entrega")[:200]
                    _db().execute("UPDATE wa_mensagens SET erro=? WHERE wa_id=? AND camara=?", ("Meta: " + err, st.get("id"), camara))
    _limpar_antigas()
    return envios, downloads


# ---------------------------------------------------------------- quem pode ver
def _eh_admin(u):
    return bool(u) and (u.get("perfil") == "admin" or u.get("orgao") == "ambos" or lgapi.eh_gestor(u))


def _eh_supervisor(u):
    return _eh_admin(u) or (u or {}).get("perfil") == "supervisor"


def _meus_setores(cfg, u):
    return [s["id"] for s in _setores(cfg) if u["id"] in (s.get("membros") or [])]


def _pode_ver(cfg, u, r):
    """r = linha de wa_conversas."""
    s = _setor(cfg, r["setor"]) if r["setor"] else None
    if r["sigilosa"] or (s and s.get("sigiloso")):
        return r["atendente"] == u["id"] or (s is not None and u["id"] in (s.get("membros") or []))
    if _eh_supervisor(u):
        return True
    meus = _meus_setores(cfg, u)
    return not meus or not r["setor"] or r["setor"] in meus or r["atendente"] == u["id"]


# ---------------------------------------------------------------- leitura para o painel
def _msg_painel(m):
    md = None
    if m["midia"]:
        try:
            x = json.loads(m["midia"])
            md = {"mime": x.get("mime", ""), "nome": x.get("nome", ""), "tam": x.get("tam", 0)}
        except Exception:
            md = None
    return {"id": m["id"], "origem": m["origem"], "texto": m["texto"] or "", "tipo": m["tipo"], "autor": m["autor"] or "",
            "quando": m["quando"], "erro": m["erro"] or "", "midia": md}


def _para_painel(cfg, r, msgs):
    s = _setor(cfg, r["setor"]) if r["setor"] else None
    n = _numero(cfg, r["numero"]) if r["numero"] else None
    return {"id": r["id"], "tel": r["tel"], "nome": r["nome"] or "", "status": r["status"], "assunto": r["assunto"] or "",
            "atendente": r["atendente"] or "", "atendente_nome": r["atendente_nome"] or "", "nao_lidas": r["nao_lidas"],
            "aberta": r["aberta"], "atualizada": r["atualizada"], "encerrada": r["encerrada"],
            "setor": r["setor"] or "", "setor_nome": (s or {}).get("nome", ""), "sigilosa": bool(r["sigilosa"]), "protocolo": r["protocolo"] or "",
            "numero": r["numero"] or "", "numero_nome": (n or {}).get("nome", "") if len(_numeros(cfg)) > 1 else "",
            "janela_24h": bool(r["ultima_entrada"] and time.time() - r["ultima_entrada"] < 86400),
            "msgs": [_msg_painel(m) for m in msgs]}


def conversas(camara, u, dias_hist=400):
    c = _db()
    cfg = config(camara)
    limite = time.time() - dias_hist * 86400
    linhas = c.execute("SELECT * FROM wa_conversas WHERE camara=? AND (status!='encerrada' OR encerrada > ?) ORDER BY atualizada DESC LIMIT 600",
                       (camara, limite)).fetchall()
    out = []
    for r in linhas:
        if not _pode_ver(cfg, u, r):
            continue
        msgs = c.execute("SELECT * FROM wa_mensagens WHERE conversa=? ORDER BY id", (r["id"],)).fetchall()
        out.append(_para_painel(cfg, r, msgs))
        if len(out) >= 400:
            break
    ver = c.execute("SELECT COALESCE(MAX(id),0), COUNT(midia) FROM wa_mensagens WHERE camara=?", (camara,)).fetchone()
    ver2 = c.execute("SELECT COALESCE(MAX(atualizada),0) FROM wa_conversas WHERE camara=?", (camara,)).fetchone()[0]
    return out, f"{ver[0]}-{ver[1]}-{ver2}"


def _publico_cfg(camara, host):
    cfg = config(camara)
    pad = _padroes(camara, cfg)
    nums = _numeros(cfg)
    return {"phone_number_id": cfg.get("phone_number_id", ""), "waba_id": cfg.get("waba_id", ""), "numero": cfg.get("numero", ""),
            "tem_token": bool(cfg.get("token")) or any(n.get("token") for n in nums), "tem_segredo": bool(cfg.get("app_secret")),
            "verify_token": cfg["verify_token"],
            "webhook": f"https://{host}/api/whatsapp/webhook", "robo_desligado": bool(cfg.get("robo_desligado")),
            "ultimo_aviso": cfg.get("ultimo_aviso", 0), "prefeitura": _prefeitura(camara, cfg),
            "numeros": [{"id": n["id"], "nome": n.get("nome", ""), "numero": n.get("numero", ""), "waba_id": n.get("waba_id", ""),
                         "setor": n.get("setor", ""), "token_proprio": bool(n.get("token"))} for n in nums],
            "setores": [{"id": s["id"], "nome": s.get("nome", ""), "sigiloso": bool(s.get("sigiloso")), "ativo": s.get("ativo", True) is not False,
                         "membros": list(s.get("membros") or [])} for s in _setores(cfg)],
            "horario": cfg.get("horario") or {"ativo": False, "inicio": "08:00", "fim": "17:00", "dias": [0, 1, 2, 3, 4]},
            "textos": {k: cfg.get(k) or pad[k] for k in pad}}


def equipe(camara):
    return [{"id": x["id"], "nome": x.get("nome", ""), "usuario": x.get("usuario", ""), "perfil": x.get("perfil", "atendente"),
             "cargo": x.get("cargo", ""), "ativo": x.get("ativo") is not False and not x.get("pendente")} for x in lgapi.usuarios(camara)]


# ---------------------------------------------------------------- relatórios e exportação
def _dia(ts):
    return datetime.datetime.fromtimestamp(ts, FUSO).strftime("%Y-%m-%d")


def _ts_dia(txt, fim=False):
    d = datetime.datetime.strptime(txt, "%Y-%m-%d").replace(tzinfo=FUSO)
    if fim:
        d += datetime.timedelta(days=1)
    return d.timestamp()


def relatorio(camara, u, ini, fim):
    c = _db()
    cfg = config(camara)
    nomes = {x["id"]: x["nome"] for x in equipe(camara)}
    convs = c.execute("SELECT * FROM wa_conversas WHERE camara=? AND aberta>=? AND aberta<? ORDER BY aberta", (camara, ini, fim)).fetchall()
    msgs = c.execute("SELECT conversa, origem, tipo, autor, autor_id FROM wa_mensagens WHERE camara=? AND quando>=? AND quando<?",
                     (camara, ini, fim)).fetchall()
    humanas = {}
    for m in msgs:
        if m["origem"] == "out" and m["autor"] != "Robô":
            humanas.setdefault(m["conversa"], 0)
            humanas[m["conversa"]] += 1
    def media(v):
        v = [x for x in v if x is not None and x >= 0]
        return round(sum(v) / len(v) / 60, 1) if v else None
    setores, ats, nums, dias = {}, {}, {}, {}
    pr_all, dur_all = [], []
    linhas = []
    for r in convs:
        sid = r["setor"] or ""
        s = _setor(cfg, sid)
        sn = (s or {}).get("nome") or r["assunto"] or "Sem setor"
        x = setores.setdefault(sid or sn, {"setor": sn, "conversas": 0, "encerradas": 0, "pr": [], "dur": []})
        x["conversas"] += 1
        pr = (r["primeira_resposta"] - r["aberta"]) if r["primeira_resposta"] else None
        dur = (r["encerrada"] - r["aberta"]) if r["encerrada"] else None
        if r["status"] == "encerrada":
            x["encerradas"] += 1
        x["pr"].append(pr)
        x["dur"].append(dur)
        pr_all.append(pr)
        dur_all.append(dur)
        if r["atendente"]:
            a = ats.setdefault(r["atendente"], {"nome": nomes.get(r["atendente"]) or r["atendente_nome"] or "—", "conversas": 0, "mensagens": 0, "pr": []})
            a["conversas"] += 1
            a["pr"].append(pr)
        n = _numero(cfg, r["numero"]) if r["numero"] else None
        nn = (n or {}).get("nome") or (n or {}).get("numero") or "Principal"
        nums[nn] = nums.get(nn, 0) + 1
        dias[_dia(r["aberta"])] = dias.get(_dia(r["aberta"]), 0) + 1
        ver = _pode_ver(cfg, u, r)
        linhas.append({"id": r["id"], "aberta": r["aberta"], "encerrada": r["encerrada"], "numero": nn, "setor": sn,
                       "status": r["status"], "atendente": nomes.get(r["atendente"]) or r["atendente_nome"] or "",
                       "contato": (r["nome"] or "") if ver else "(sigilosa)", "tel": r["tel"] if ver else "(sigilosa)",
                       "protocolo": (r["protocolo"] or "") if ver else ("(sigilosa)" if r["protocolo"] else ""),
                       "primeira_resposta_min": round(pr / 60, 1) if pr is not None else "", "duracao_min": round(dur / 60, 1) if dur is not None else "",
                       "mensagens_equipe": humanas.get(r["id"], 0)})
    for m in msgs:
        if m["origem"] == "out" and m["autor_id"] in ats:
            ats[m["autor_id"]]["mensagens"] += 1
    enc = [r for r in convs if r["status"] == "encerrada"]
    so_robo = [r for r in enc if not humanas.get(r["id"])]
    return {
        "periodo": {"ini": _dia(ini), "fim": _dia(fim - 1)},
        "totais": {"conversas": len(convs), "encerradas": len(enc), "aguardando": sum(1 for r in convs if r["status"] == "fila"),
                   "em_atendimento": sum(1 for r in convs if r["status"] == "atendimento"), "so_robo": len(so_robo),
                   "ouvidoria": sum(1 for r in convs if r["sigilosa"]),
                   "primeira_resposta_min": media(pr_all), "duracao_min": media(dur_all),
                   "recebidas": sum(1 for m in msgs if m["origem"] == "in"),
                   "enviadas_equipe": sum(1 for m in msgs if m["origem"] == "out" and m["autor"] != "Robô"),
                   "enviadas_robo": sum(1 for m in msgs if m["origem"] == "bot"),
                   "iniciadas_camara": sum(1 for m in msgs if m["tipo"] == "template")},
        "setores": sorted([{"setor": v["setor"], "conversas": v["conversas"], "encerradas": v["encerradas"],
                            "primeira_resposta_min": media(v["pr"]), "duracao_min": media(v["dur"])} for v in setores.values()],
                          key=lambda x: -x["conversas"]),
        "atendentes": sorted([{"nome": v["nome"], "conversas": v["conversas"], "mensagens": v["mensagens"],
                               "primeira_resposta_min": media(v["pr"])} for v in ats.values()], key=lambda x: -x["conversas"]),
        "numeros": [{"numero": k, "conversas": v} for k, v in sorted(nums.items(), key=lambda x: -x[1])],
        "dias": [{"dia": k, "conversas": v} for k, v in sorted(dias.items())],
        "linhas": linhas,
    }


CSV_COLS = [("id", "Conversa"), ("protocolo", "Protocolo"), ("aberta", "Aberta em"), ("encerrada", "Encerrada em"), ("numero", "Número"),
            ("setor", "Setor"), ("status", "Situação"), ("atendente", "Atendente"), ("contato", "Contato"), ("tel", "Telefone"),
            ("primeira_resposta_min", "1ª resposta (min)"), ("duracao_min", "Duração (min)"), ("mensagens_equipe", "Mensagens da equipe")]


def _quando_txt(ts):
    return datetime.datetime.fromtimestamp(ts, FUSO).strftime("%d/%m/%Y %H:%M") if ts else ""


def relatorio_csv(rel):
    sai = io.StringIO()
    w = csv.writer(sai, delimiter=";")
    w.writerow([t for _, t in CSV_COLS])
    for l in rel["linhas"]:
        w.writerow([_quando_txt(l[k]) if k in ("aberta", "encerrada") else l[k] for k, _ in CSV_COLS])
    return ("﻿" + sai.getvalue()).encode("utf-8")


def exportar(camara, u):
    """ZIP com todas as conversas que o usuário pode ver (Ouvidoria só para os membros), mensagens e arquivos."""
    c = _db()
    cfg = config(camara)
    convs = [r for r in c.execute("SELECT * FROM wa_conversas WHERE camara=? ORDER BY id", (camara,)).fetchall() if _pode_ver(cfg, u, r)]
    tmp = tempfile.TemporaryFile()
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        dados = []
        cs, ms = io.StringIO(), io.StringIO()
        wc, wm = csv.writer(cs, delimiter=";"), csv.writer(ms, delimiter=";")
        wc.writerow(["Conversa", "Protocolo", "Aberta em", "Encerrada em", "Número", "Setor", "Situação", "Atendente", "Contato", "Telefone"])
        wm.writerow(["Conversa", "Mensagem", "Quando", "Origem", "Autor", "Tipo", "Texto", "Arquivo"])
        for r in convs:
            s = _setor(cfg, r["setor"]) if r["setor"] else None
            n = _numero(cfg, r["numero"]) if r["numero"] else None
            wc.writerow([r["id"], r["protocolo"] or "", _quando_txt(r["aberta"]), _quando_txt(r["encerrada"]), (n or {}).get("numero", ""),
                         (s or {}).get("nome") or r["assunto"] or "", r["status"], r["atendente_nome"] or "", r["nome"] or "", r["tel"]])
            msgs = c.execute("SELECT * FROM wa_mensagens WHERE conversa=? ORDER BY id", (r["id"],)).fetchall()
            lista = []
            for m in msgs:
                arq = ""
                if m["midia"]:
                    try:
                        md = json.loads(m["midia"])
                        limpo = re.sub(r"[^\w.-]", "_", md.get("nome") or "arquivo")
                        arq = f"arquivos/{r['id']}/{m['id']}-{limpo}"
                        z.write(_caminho_midia(md["arq"]), arq)
                    except Exception:
                        arq = ""
                wm.writerow([r["id"], m["id"], _quando_txt(m["quando"]), m["origem"], m["autor"] or "", m["tipo"] or "", m["texto"] or "", arq])
                lista.append({"id": m["id"], "quando": m["quando"], "origem": m["origem"], "autor": m["autor"], "tipo": m["tipo"],
                              "texto": m["texto"], "arquivo": arq or None, "erro": m["erro"]})
            dados.append({**{k: r[k] for k in r.keys()}, "setor_nome": (s or {}).get("nome"), "mensagens": lista})
        z.writestr("conversas.csv", "﻿" + cs.getvalue())
        z.writestr("mensagens.csv", "﻿" + ms.getvalue())
        z.writestr("conversas.json", json.dumps(dados, ensure_ascii=False, indent=1))
        z.writestr("LEIA-ME.txt", f"Exportação do Atendimento WhatsApp — {camara}\nGerada em {_quando_txt(time.time())} por {u.get('nome') or u.get('usuario')}.\n"
                   "conversas.csv e mensagens.csv abrem no Excel; conversas.json tem tudo em formato aberto; a pasta arquivos tem as fotos, áudios e documentos.\n"
                   "Conversas da Ouvidoria só entram quando quem exporta é membro da Ouvidoria.\n")
    tmp.seek(0)
    return tmp


# ---------------------------------------------------------------- rotas HTTP
def rota(h, metodo, camara_do_host):
    """Chamado pelo server.py. Devolve True se a rota é do WhatsApp (e já respondeu)."""
    caminho = h.path.split("?", 1)[0]
    if not caminho.startswith("/api/whatsapp/"):
        return False
    if not lgapi.ativo():
        return _resp(h, 503, {"ok": False, "erro": "Banco de dados desligado neste servidor."})
    camara, _modo = camara_do_host(h.headers.get("Host"))
    host = (h.headers.get("Host") or "").split(":")[0]
    q = urllib.parse.parse_qs(h.path.split("?", 1)[1] if "?" in h.path else "")
    bruto = b""
    if metodo == "POST":
        tam = int(h.headers.get("Content-Length", "0") or 0)
        limite = 24_000_000 if caminho == "/api/whatsapp/arquivo" else 2_000_000
        if tam > limite:
            return _resp(h, 413, {"ok": False, "erro": "Arquivo grande demais (máximo 16 MB)." if limite > 2_000_000 else "Conteúdo grande demais."})
        bruto = h.rfile.read(tam) if tam > 0 else b""
    try:
        # ---------- Meta (sem login)
        if caminho == "/api/whatsapp/webhook":
            if metodo == "GET":
                with lgapi._trava:
                    lgapi.semear(camara)
                    cfg = config(camara)
                if q.get("hub.mode", [""])[0] == "subscribe" and hmac.compare_digest(q.get("hub.verify_token", [""])[0], cfg["verify_token"]):
                    return _texto_puro(h, 200, q.get("hub.challenge", [""])[0])
                return _texto_puro(h, 403, "token de verificação não confere")
            if metodo == "POST":
                with lgapi._trava:
                    cfg = config(camara)
                segredo = cfg.get("app_secret")
                if segredo:
                    assinado = h.headers.get("X-Hub-Signature-256", "")
                    certo = "sha256=" + hmac.new(segredo.encode(), bruto, hashlib.sha256).hexdigest()
                    if not hmac.compare_digest(assinado, certo):
                        lgapi.registrar(camara, "sistema", "WhatsApp: aviso com assinatura inválida", "", _ip(h))
                        return _texto_puro(h, 401, "assinatura inválida")
                corpo = json.loads(bruto.decode("utf-8") or "{}")
                with lgapi._trava:
                    envios, downloads = receber(camara, corpo)
                    cfg = config(camara)
                    cfg["ultimo_aviso"] = time.time()
                    _gravar_config(camara, cfg)
                _texto_puro(h, 200, "ok")   # responde logo; a Meta reenvia se demorar
                for conv_id, tel, texto, numero in envios:
                    _enviar_e_guardar(camara, conv_id, tel, texto, "bot", "Robô", numero)
                for args in downloads:
                    _baixar_midia(camara, *args)
                return True
            return _resp(h, 405, {"ok": False})

        # ---------- painel (com login)
        ck = SimpleCookie(h.headers.get("Cookie", ""))
        token = ck["lg_sessao"].value if "lg_sessao" in ck else ""
        with lgapi._trava:
            lgapi.semear(camara)
            u = lgapi.sessao(token, camara)
        if not u:
            return _resp(h, 401, {"ok": False, "erro": "Sua sessão terminou. Entre de novo."})
        if metodo == "POST" and h.headers.get("X-LG") != "1":
            return _resp(h, 403, {"ok": False, "erro": "Requisição recusada."})
        d = json.loads(bruto.decode("utf-8") or "{}") if metodo == "POST" else {}
        quem = (u.get("nome") or u.get("usuario") or "").split(" ")[0]

        def conversa_minha(cid, para_ver=True):
            r = _db().execute("SELECT * FROM wa_conversas WHERE id=? AND camara=?", (int(cid or 0), camara)).fetchone()
            if not r or (para_ver and not _pode_ver(config(camara), u, r)):
                return None
            return r

        if caminho == "/api/whatsapp/conversas" and metodo == "GET":
            with lgapi._trava:
                lista, ver = conversas(camara, u)
                cfg = _publico_cfg(camara, host)
                ccfg = config(camara)
                meus = _meus_setores(ccfg, u)
            return _resp(h, 200, {"ok": True, "ver": ver, "conversas": lista,
                                  "eu": {"id": u["id"], "nome": u.get("nome", ""), "admin": _eh_admin(u), "supervisor": _eh_supervisor(u), "setores": meus},
                                  "conectado": cfg["tem_token"] and bool(cfg["numeros"]), "ultimo_aviso": cfg["ultimo_aviso"],
                                  "prefeitura": cfg["prefeitura"], "orgao": cfg["textos"].get("municipio", ""),
                                  "setores": [{"id": s["id"], "nome": s["nome"], "sigiloso": s["sigiloso"], "membros": s["membros"]} for s in cfg["setores"] if s["ativo"]],
                                  "numeros": [{"id": n["id"], "nome": n["nome"], "numero": n["numero"]} for n in cfg["numeros"]]})

        if caminho == "/api/whatsapp/midia" and metodo == "GET":
            with lgapi._trava:
                m = _db().execute("SELECT * FROM wa_mensagens WHERE id=? AND camara=?", (int((q.get("m") or ["0"])[0] or 0), camara)).fetchone()
                r = conversa_minha(m["conversa"]) if m else None
            if not m or not r or not m["midia"]:
                return _resp(h, 404, {"ok": False, "erro": "Arquivo não encontrado."})
            md = json.loads(m["midia"])
            with open(_caminho_midia(md["arq"]), "rb") as f:
                dados = f.read()
            nome = md.get("nome") or "arquivo"
            h.send_response(200)
            h.send_header("Content-Type", md.get("mime") or "application/octet-stream")
            h.send_header("Content-Length", str(len(dados)))
            disp = "attachment" if q.get("baixar") else "inline"
            h.send_header("Content-Disposition", f"{disp}; filename*=UTF-8''{urllib.parse.quote(nome)}")
            h.send_header("Cache-Control", "private, max-age=86400")
            h.send_header("X-Content-Type-Options", "nosniff")
            h.send_header("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox")
            h.end_headers()
            h.wfile.write(dados)
            return True

        if caminho == "/api/whatsapp/enviar" and metodo == "POST":
            texto = str(d.get("texto", "")).strip()
            if not texto:
                return _resp(h, 400, {"ok": False, "erro": "Escreva a mensagem."})
            with lgapi._trava:
                r = conversa_minha(d.get("conversa"))
                if not r:
                    return _resp(h, 404, {"ok": False, "erro": "Conversa não encontrada."})
                if r["status"] == "encerrada":
                    return _resp(h, 400, {"ok": False, "erro": "Esta conversa já foi encerrada."})
                if r["status"] != "atendimento" or r["atendente"] != u["id"]:
                    _db().execute("UPDATE wa_conversas SET status='atendimento', atendente=?, atendente_nome=?, menu='fila', nao_lidas=0, assumida=COALESCE(assumida, ?) WHERE id=?",
                                  (u["id"], u.get("nome", ""), time.time(), r["id"]))
            erro = _enviar_e_guardar(camara, r["id"], r["tel"], texto, "out", quem, r["numero"], u["id"])
            return _resp(h, 200 if not erro else 502, {"ok": not erro, "erro": erro})

        if caminho == "/api/whatsapp/arquivo" and metodo == "POST":
            nome = re.sub(r"[\\/\r\n]", "_", str(d.get("nome") or "arquivo"))[:120]
            mime = str(d.get("tipo") or mimetypes.guess_type(nome)[0] or "application/octet-stream")[:80]
            try:
                dados = base64.b64decode(str(d.get("dados") or ""), validate=False)
            except Exception:
                return _resp(h, 400, {"ok": False, "erro": "Arquivo inválido."})
            if not dados:
                return _resp(h, 400, {"ok": False, "erro": "Escolha um arquivo."})
            if len(dados) > MAX_ARQUIVO:
                return _resp(h, 413, {"ok": False, "erro": "Arquivo grande demais (máximo 16 MB)."})
            legenda = str(d.get("legenda") or "").strip()[:1000]
            with lgapi._trava:
                r = conversa_minha(d.get("conversa"))
                if not r:
                    return _resp(h, 404, {"ok": False, "erro": "Conversa não encontrada."})
                if r["status"] == "encerrada":
                    return _resp(h, 400, {"ok": False, "erro": "Esta conversa já foi encerrada."})
                if r["status"] != "atendimento" or r["atendente"] != u["id"]:
                    _db().execute("UPDATE wa_conversas SET status='atendimento', atendente=?, atendente_nome=?, menu='fila', nao_lidas=0, assumida=COALESCE(assumida, ?) WHERE id=?",
                                  (u["id"], u.get("nome", ""), time.time(), r["id"]))
                cfg = config(camara)
                md = _guardar_arquivo(camara, nome, mime, dados)
            tipo = _tipo_whats(mime)
            if tipo == "image" and len(dados) > 5 * 1024 * 1024:
                tipo = "document"
            media_id, erro = _subir_midia(cfg, r["numero"], nome, mime, dados)
            wa_id = None
            if not erro:
                corpo = {"id": media_id}
                if tipo in ("image", "video", "document") and legenda:
                    corpo["caption"] = legenda
                if tipo == "document":
                    corpo["filename"] = nome
                wa_id, erro = _mandar(cfg, r["numero"], r["tel"], {"type": tipo, tipo: corpo})
            with lgapi._trava:
                _guardar(r["id"], camara, "out", f"[{nome}]" + (f" {legenda}" if legenda else ""), tipo, wa_id, quem, None, erro, md, u["id"])
                if not erro:
                    _db().execute("UPDATE wa_conversas SET primeira_resposta=COALESCE(primeira_resposta, ?) WHERE id=?", (time.time(), r["id"]))
            return _resp(h, 200 if not erro else 502, {"ok": not erro, "erro": erro})

        if caminho == "/api/whatsapp/acao" and metodo == "POST":
            acao = d.get("acao")
            avisos = []
            with lgapi._trava:
                r = conversa_minha(d.get("conversa"))
                if not r:
                    return _resp(h, 404, {"ok": False, "erro": "Conversa não encontrada."})
                c = _db()
                cfg = config(camara)
                if acao == "lida":
                    c.execute("UPDATE wa_conversas SET nao_lidas=0 WHERE id=?", (r["id"],))
                elif acao == "assumir":
                    c.execute("UPDATE wa_conversas SET status='atendimento', atendente=?, atendente_nome=?, menu='fila', nao_lidas=0, assumida=COALESCE(assumida, ?) WHERE id=?",
                              (u["id"], u.get("nome", ""), time.time(), r["id"]))
                    _guardar(r["id"], camara, "sys", f"{quem} assumiu o atendimento")
                elif acao == "fila":
                    nota = str(d.get("nota", "")).strip()[:300]
                    c.execute("UPDATE wa_conversas SET status='fila', atendente=NULL, atendente_nome=NULL WHERE id=?", (r["id"],))
                    _guardar(r["id"], camara, "sys", f"{quem} devolveu para a fila" + (f": {nota}" if nota else ""))
                elif acao == "transferir":
                    nota = str(d.get("nota", "")).strip()[:300]
                    setor = str(d.get("setor") or "")
                    para = str(d.get("para") or "")
                    s = _setor(cfg, setor) if setor else (_setor(cfg, r["setor"]) if r["setor"] else None)
                    if setor and not s:
                        return _resp(h, 400, {"ok": False, "erro": "Setor não encontrado."})
                    alvo = None
                    if para:
                        alvo = lgapi._usuario(para)
                        if not alvo or alvo.get("camara") != camara or alvo.get("ativo") is False:
                            return _resp(h, 400, {"ok": False, "erro": "Servidor não encontrado."})
                        if s and s.get("sigiloso") and alvo["id"] not in (s.get("membros") or []):
                            return _resp(h, 400, {"ok": False, "erro": f"{alvo.get('nome')} não faz parte da {s['nome']}. Por sigilo, só os membros podem receber."})
                    prot = None
                    if s and s["id"] != (r["setor"] or ""):
                        prot = _por_no_setor(camara, cfg, r["id"], s["id"])
                    if alvo:
                        c.execute("UPDATE wa_conversas SET status='atendimento', atendente=?, atendente_nome=?, transferencias=transferencias+1 WHERE id=?",
                                  (alvo["id"], alvo.get("nome", ""), r["id"]))
                    else:
                        c.execute("UPDATE wa_conversas SET status='fila', atendente=NULL, atendente_nome=NULL, transferencias=transferencias+1 WHERE id=?", (r["id"],))
                    destino = " · ".join(x for x in ((s or {}).get("nome") if setor else "", (alvo or {}).get("nome", "")) if x) or "fila"
                    _guardar(r["id"], camara, "sys", f"{quem} transferiu para {destino}" + (f": {nota}" if nota else ""))
                    if prot and r["ultima_entrada"] and time.time() - r["ultima_entrada"] < 86400:
                        avisos.append(_texto(camara, cfg, "msg_ouvidoria", protocolo=prot))
                        _guardar(r["id"], camara, "sys", f"Manifestação na Ouvidoria · protocolo {prot}")
                elif acao == "encerrar":
                    c.execute("UPDATE wa_conversas SET status='encerrada', encerrada=?, nao_lidas=0 WHERE id=?", (time.time(), r["id"]))
                    _guardar(r["id"], camara, "sys", f"Encerrada por {quem}")
                    if r["ultima_entrada"] and time.time() - r["ultima_entrada"] < 86400:
                        t = _texto(camara, cfg, "msg_encerrada")
                        if r["protocolo"]:
                            t += f"\nProtocolo da Ouvidoria: {r['protocolo']}."
                        avisos.append(t)
                else:
                    return _resp(h, 400, {"ok": False, "erro": "Ação desconhecida."})
            for t in avisos:
                _enviar_e_guardar(camara, r["id"], r["tel"], t, "bot", "Robô", r["numero"])
            return _resp(h, 200, {"ok": True})

        if caminho == "/api/whatsapp/equipe" and metodo == "GET" and not _eh_admin(u):   # lista para transferir
            with lgapi._trava:
                return _resp(h, 200, {"ok": True, "equipe": [x for x in equipe(camara) if x["ativo"]]})

        if caminho == "/api/whatsapp/modelos" and metodo == "GET":
            with lgapi._trava:
                cfg = config(camara)
            num = _numero(cfg, (q.get("numero") or [""])[0])
            token, _ = _credenciais(cfg, (num or {}).get("id"))
            waba = (num or {}).get("waba_id") or cfg.get("waba_id")
            if not token or not waba:
                return _resp(h, 200, {"ok": True, "modelos": [], "aviso": "Falta ligar o número à Meta (token e ID da conta do WhatsApp)."})
            req = urllib.request.Request(f"{GRAPH}/{urllib.parse.quote(str(waba))}/message_templates?fields=name,language,status,category,components&limit=200",
                                         headers={"Authorization": "Bearer " + token})
            try:
                with urllib.request.urlopen(req, timeout=20) as resp:
                    lst = json.loads(resp.read().decode("utf-8")).get("data", [])
            except urllib.error.HTTPError as e:
                return _resp(h, 502, {"ok": False, "erro": _erro_meta(e)[:300]})
            out = []
            for t in lst:
                if t.get("status") != "APPROVED":
                    continue
                corpo = next((x.get("text", "") for x in t.get("components", []) if x.get("type") == "BODY"), "")
                out.append({"nome": t.get("name"), "idioma": t.get("language"), "categoria": t.get("category"), "texto": corpo,
                            "campos": len(set(re.findall(r"\{\{(\d+)\}\}", corpo)))})
            return _resp(h, 200, {"ok": True, "modelos": out})

        if caminho == "/api/whatsapp/iniciar" and metodo == "POST":
            tel = re.sub(r"\D", "", str(d.get("tel", "")))
            if len(tel) in (10, 11):
                tel = "55" + tel
            if len(tel) < 12:
                return _resp(h, 400, {"ok": False, "erro": "Digite o celular com DDD, por exemplo (15) 99123-4567."})
            modelo = re.sub(r"[^\w]", "", str(d.get("modelo", "")))[:120]
            if not modelo:
                return _resp(h, 400, {"ok": False, "erro": "Escolha o modelo de mensagem."})
            idioma = re.sub(r"[^\w-]", "", str(d.get("idioma") or "pt_BR"))[:10]
            params = [str(p)[:1000] for p in (d.get("parametros") or [])][:10]
            with lgapi._trava:
                cfg = config(camara)
            num = _numero(cfg, d.get("numero"))
            conteudo = {"type": "template", "template": {"name": modelo, "language": {"code": idioma}}}
            if params:
                conteudo["template"]["components"] = [{"type": "body", "parameters": [{"type": "text", "text": p} for p in params]}]
            wa_id, erro = _mandar(cfg, (num or {}).get("id"), tel, conteudo)
            if erro:
                return _resp(h, 502, {"ok": False, "erro": erro})
            texto = str(d.get("previa") or "").strip()[:2000] or f"[Modelo {modelo}] " + " · ".join(params)
            with lgapi._trava:
                conv, _ = _conversa_ativa(camara, tel, str(d.get("nome") or "")[:80], (num or {}).get("id", ""))
                setor = str(d.get("setor") or "")
                if setor and _setor(config(camara), setor):
                    _por_no_setor(camara, config(camara), conv["id"], setor)
                _db().execute("UPDATE wa_conversas SET status='atendimento', atendente=?, atendente_nome=?, menu='fila', assumida=COALESCE(assumida, ?) WHERE id=?",
                              (u["id"], u.get("nome", ""), time.time(), conv["id"]))
                _guardar(conv["id"], camara, "out", texto, "template", wa_id, quem, autor_id=u["id"])
                lgapi.registrar(camara, u["usuario"], "WhatsApp: mensagem iniciada (modelo)", f"{modelo} → {tel[:4]}…{tel[-2:]}", _ip(h))
            return _resp(h, 200, {"ok": True, "conversa": conv["id"]})

        if caminho == "/api/whatsapp/relatorio" and metodo == "GET":
            if not _eh_supervisor(u):
                return _resp(h, 403, {"ok": False, "erro": "Só administrador e supervisor veem os relatórios."})
            hoje = datetime.datetime.now(FUSO).strftime("%Y-%m-%d")
            ini_t = (q.get("ini") or [""])[0] or (datetime.datetime.now(FUSO) - datetime.timedelta(days=29)).strftime("%Y-%m-%d")
            fim_t = (q.get("fim") or [""])[0] or hoje
            try:
                ini, fim = _ts_dia(ini_t), _ts_dia(fim_t, True)
            except ValueError:
                return _resp(h, 400, {"ok": False, "erro": "Datas inválidas."})
            with lgapi._trava:
                rel = relatorio(camara, u, ini, fim)
            if (q.get("formato") or [""])[0] == "csv":
                dados = relatorio_csv(rel)
                h.send_response(200)
                h.send_header("Content-Type", "text/csv; charset=utf-8")
                h.send_header("Content-Disposition", f'attachment; filename="atendimento-whatsapp-{ini_t}-a-{fim_t}.csv"')
                h.send_header("Content-Length", str(len(dados)))
                h.end_headers()
                h.wfile.write(dados)
                return True
            rel.pop("linhas", None)
            return _resp(h, 200, {"ok": True, "relatorio": rel})

        # ---------- administrador
        if not _eh_admin(u):
            return _resp(h, 403, {"ok": False, "erro": "Só o administrador pode mexer nesta parte."})

        if caminho == "/api/whatsapp/exportar" and metodo == "GET":
            with lgapi._trava:
                arq = exportar(camara, u)
                lgapi.registrar(camara, u["usuario"], "WhatsApp: exportação completa", "", _ip(h))
            arq.seek(0, 2)
            tam = arq.tell()
            arq.seek(0)
            h.send_response(200)
            h.send_header("Content-Type", "application/zip")
            h.send_header("Content-Disposition", f'attachment; filename="atendimento-whatsapp-{camara}-{datetime.datetime.now(FUSO).strftime("%Y-%m-%d")}.zip"')
            h.send_header("Content-Length", str(tam))
            h.end_headers()
            while True:
                bloco = arq.read(65536)
                if not bloco:
                    break
                h.wfile.write(bloco)
            arq.close()
            return True

        if caminho == "/api/whatsapp/config":
            if metodo == "GET":
                with lgapi._trava:
                    return _resp(h, 200, {"ok": True, "config": _publico_cfg(camara, host), "equipe": equipe(camara)})
            if d.get("teste"):
                tel = re.sub(r"\D", "", str(d.get("teste")))
                if len(tel) in (10, 11):
                    tel = "55" + tel
                if len(tel) < 12:
                    return _resp(h, 400, {"ok": False, "erro": "Digite o número com DDD, por exemplo (17) 99123-4567."})
                with lgapi._trava:
                    cfg = config(camara)
                wa_id, erro = _enviar_meta(cfg, tel, "Teste do Atendimento WhatsApp LegislaGov: conexão funcionando.", d.get("numero"))
                return _resp(h, 200 if not erro else 502, {"ok": not erro, "erro": erro})
            with lgapi._trava:
                cfg = config(camara)
                for k in ("phone_number_id", "waba_id", "numero", "municipio"):
                    if k in d:
                        cfg[k] = re.sub(r"[^\w .–()-]", "", str(d[k]).strip())[:80]
                for k in ("token", "app_secret"):
                    if d.get(k):   # segredo só é trocado quando preenchido
                        cfg[k] = str(d[k]).strip()[:600]
                if "robo_desligado" in d:
                    cfg["robo_desligado"] = bool(d["robo_desligado"])
                pad = _padroes(camara, cfg)
                for k in pad:
                    if k in d.get("textos", {}):
                        cfg[k] = str(d["textos"][k])[:1500]
                if d.get("novo_verify"):
                    cfg["verify_token"] = "lg-" + secrets.token_hex(12)
                if isinstance(d.get("numeros"), list):
                    antigos = {n["id"]: n for n in _numeros(cfg)}
                    novos = []
                    for n in d["numeros"][:5]:
                        pid = re.sub(r"\D", "", str(n.get("id", "")))[:30]
                        if not pid:
                            continue
                        x = {"id": pid, "nome": str(n.get("nome", "")).strip()[:60] or "Número", "numero": re.sub(r"[^\d +()-]", "", str(n.get("numero", "")))[:30],
                             "waba_id": re.sub(r"\D", "", str(n.get("waba_id", "")))[:30], "setor": str(n.get("setor", ""))[:40]}
                        tok = str(n.get("token") or "").strip()
                        if tok:
                            x["token"] = tok[:600]
                        elif antigos.get(pid, {}).get("token") and not n.get("tirar_token"):
                            x["token"] = antigos[pid]["token"]
                        novos.append(x)
                    cfg["numeros"] = novos
                    if novos:   # o primeiro também fica nos campos antigos (compatibilidade)
                        cfg["phone_number_id"], cfg["waba_id"], cfg["numero"] = novos[0]["id"], novos[0]["waba_id"], novos[0]["numero"]
                    else:
                        cfg.pop("phone_number_id", None)
                if isinstance(d.get("setores"), list):
                    ids_ok = {x["id"] for x in equipe(camara)}
                    novos, vistos = [], set()
                    for s in d["setores"][:20]:
                        nome = str(s.get("nome", "")).strip()[:60]
                        if not nome:
                            continue
                        sid = re.sub(r"[^\w-]", "", str(s.get("id") or "")) or re.sub(r"\W+", "-", nome.lower()).strip("-")[:30] or secrets.token_hex(3)
                        while sid in vistos:
                            sid += "-2"
                        vistos.add(sid)
                        novos.append({"id": sid, "nome": nome, "sigiloso": bool(s.get("sigiloso")), "ativo": s.get("ativo", True) is not False,
                                      "membros": [m for m in (s.get("membros") or []) if m in ids_ok][:200]})
                    cfg["setores"] = novos
                if isinstance(d.get("horario"), dict):
                    hr = d["horario"]
                    hm = lambda v, p: v if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(v or "")) else p
                    cfg["horario"] = {"ativo": bool(hr.get("ativo")), "inicio": hm(hr.get("inicio"), "08:00"), "fim": hm(hr.get("fim"), "17:00"),
                                      "dias": sorted({int(x) for x in (hr.get("dias") or []) if str(x).isdigit() and 0 <= int(x) <= 6}) or [0, 1, 2, 3, 4]}
                _gravar_config(camara, cfg)
                lgapi.registrar(camara, u["usuario"], "WhatsApp: configuração alterada", ", ".join(sorted(k for k in d if k not in ("token", "app_secret"))), _ip(h))
                return _resp(h, 200, {"ok": True, "config": _publico_cfg(camara, host)})

        if caminho == "/api/whatsapp/equipe":
            if metodo == "GET":
                with lgapi._trava:
                    return _resp(h, 200, {"ok": True, "equipe": equipe(camara)})
            acao = d.get("acao")
            with lgapi._trava:
                if acao == "criar":
                    login_ = re.sub(r"[^\w.@-]", "", str(d.get("usuario", "")).strip())[:60]
                    nome = str(d.get("nome", "")).strip()[:120]
                    senha = str(d.get("senha", ""))
                    perfil = d.get("perfil") if d.get("perfil") in ("admin", "supervisor", "atendente") else "atendente"
                    if not login_ or not nome:
                        return _resp(h, 400, {"ok": False, "erro": "Preencha nome e login."})
                    if len(senha) < 8:
                        return _resp(h, 400, {"ok": False, "erro": "A senha inicial precisa ter pelo menos 8 caracteres."})
                    if lgapi._cam(camara).execute("SELECT 1 FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone():
                        return _resp(h, 400, {"ok": False, "erro": "Este login já existe. Escolha outro."})
                    lgapi._criar_usuario(camara, {"usuario": login_, "nome": nome, "perfil": perfil, "cargo": "Atendimento WhatsApp",
                                                  "orgao": "ambos" if perfil == "admin" else "exec", "ativo": True}, senha)
                    lgapi.registrar(camara, u["usuario"], "WhatsApp: login criado", login_, _ip(h))
                elif acao in ("ativar", "desativar"):
                    alvo = lgapi._usuario(str(d.get("id", "")))
                    if not alvo or alvo.get("camara") != camara:
                        return _resp(h, 404, {"ok": False, "erro": "Login não encontrado."})
                    if alvo["id"] == u["id"]:
                        return _resp(h, 400, {"ok": False, "erro": "Você não pode desativar o próprio login."})
                    alvo["ativo"] = acao == "ativar"
                    dados = {k: v for k, v in alvo.items() if k not in ("id", "usuario", "camara", "senha")}
                    lgapi._cam(camara).execute("UPDATE usuarios SET dados=? WHERE id=?", (json.dumps(dados, ensure_ascii=False), alvo["id"]))
                    if acao == "desativar":
                        lgapi._cam(camara).execute("DELETE FROM sessoes WHERE usuario_id=?", (alvo["id"],))
                    lgapi.registrar(camara, u["usuario"], f"WhatsApp: login {acao}do", alvo["usuario"], _ip(h))
                elif acao == "senha":
                    alvo = lgapi._usuario(str(d.get("id", "")))
                    senha = str(d.get("senha", ""))
                    if not alvo or alvo.get("camara") != camara:
                        return _resp(h, 404, {"ok": False, "erro": "Login não encontrado."})
                    if len(senha) < 8:
                        return _resp(h, 400, {"ok": False, "erro": "A senha precisa ter pelo menos 8 caracteres."})
                    lgapi._cam(camara).execute("UPDATE usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(senha), alvo["id"]))
                    lgapi._cam(camara).execute("DELETE FROM sessoes WHERE usuario_id=?", (alvo["id"],))
                    lgapi.registrar(camara, u["usuario"], "WhatsApp: senha redefinida", alvo["usuario"], _ip(h))
                else:
                    return _resp(h, 400, {"ok": False, "erro": "Ação desconhecida."})
                return _resp(h, 200, {"ok": True, "equipe": equipe(camara)})

        return _resp(h, 404, {"ok": False, "erro": "Rota não encontrada."})
    except Exception as erro:
        print("whatsapp:", caminho, repr(erro), flush=True)
        return _resp(h, 400, {"ok": False, "erro": "Não foi possível concluir: " + str(erro)[:160]})


def _ip(h):
    return (h.headers.get("X-Forwarded-For") or h.client_address[0]).split(",")[0].strip()


def _resp(h, cod, dados):
    corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
    h.send_response(cod)
    h.send_header("Content-Type", "application/json; charset=utf-8")
    h.send_header("Content-Length", str(len(corpo)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(corpo)
    return True


def _texto_puro(h, cod, txt):
    corpo = str(txt).encode("utf-8")
    h.send_response(cod)
    h.send_header("Content-Type", "text/plain; charset=utf-8")
    h.send_header("Content-Length", str(len(corpo)))
    h.end_headers()
    h.wfile.write(corpo)
    return True
