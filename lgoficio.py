"""
Ofício eletrônico com rastreio (dezembro de 2026) — CÓDIGO PRONTO, DESLIGADO.

Liga só com LG_OFICIO_EMAIL=1 em /etc/legislagov.env, depois da autorização da GR Software (o envio usa a
Amazon SES, que é paga por uso). Desligado, as rotas respondem 501 e o painel mostra o aviso.

Como rastreia:
  · Enviado: a SES aceitou a mensagem (guardamos o MessageId).
  · Entregue / devolvido / marcado como spam: eventos da SES (Delivery, Bounce, Complaint) chegam por um tópico
    SNS em /api/oficio/eventos; a assinatura da Amazon é conferida antes de qualquer coisa.
    Para receber: criar um "configuration set" na SES com destino SNS (LG_SES_CONFIG_SET) e assinar o tópico
    com https://<servidor>/api/oficio/eventos (LG_SES_TOPICO = ARN do tópico).
  · Aberto: imagem de 1 pixel na versão HTML (só conta se o programa de e-mail carregar imagens).
  · Clicado: o link do documento passa por /api/oficio/v/<código> antes de abrir o ofício.
Nada disso guarda conteúdo de terceiros: só data, hora e tipo do evento.
"""
import base64
import hashlib
import html
import json
import os
import re
import secrets
import time
import urllib.parse
import urllib.request

ESQUEMA = """
CREATE TABLE IF NOT EXISTS oficio_envio(id TEXT PRIMARY KEY, camara TEXT NOT NULL, ref TEXT, titulo TEXT, para TEXT NOT NULL,
    assunto TEXT, criado TEXT NOT NULL, por TEXT, msgid TEXT, status TEXT NOT NULL, eventos TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS ix_of_ref ON oficio_envio(camara, ref);
CREATE INDEX IF NOT EXISTS ix_of_msg ON oficio_envio(msgid);
CREATE TABLE IF NOT EXISTS oficio_doc(id TEXT PRIMARY KEY, documento TEXT NOT NULL);
"""
ORDEM = ["enviado", "entregue", "aberto", "clicado"]          # o status só avança
FINAIS = {"devolvido", "spam"}
RE_EMAIL = re.compile(r"[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}", re.I)
_preparadas = set()


def ligado():
    return os.environ.get("LG_OFICIO_EMAIL") == "1"


def motivo_desligado():
    return ("O envio de ofícios por e-mail com rastreio está pronto, mas ainda não foi ligado neste servidor "
            "(usa a Amazon SES, paga por uso). Peça à GR Software para ligar.")


def _prep(c):
    if id(c) not in _preparadas:
        c.executescript(ESQUEMA)
        _preparadas.add(id(c))
    return c


def _agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _evento(c, oid, tipo, detalhe=""):
    r = c.execute("SELECT status, eventos FROM oficio_envio WHERE id=?", (oid,)).fetchone()
    if not r:
        return False
    ev = json.loads(r["eventos"] or "[]")
    if tipo in ("aberto", "clicado") and sum(1 for e in ev if e["tipo"] == tipo) >= 50:
        return True   # não deixa um robô encher o registro
    ev.append({"tipo": tipo, "quando": _agora(), **({"detalhe": detalhe[:200]} if detalhe else {})})
    st = r["status"]
    if tipo in FINAIS:
        st = tipo
    elif st not in FINAIS and tipo in ORDEM and ORDEM.index(tipo) > ORDEM.index(st if st in ORDEM else "enviado"):
        st = tipo
    c.execute("UPDATE oficio_envio SET status=?, eventos=? WHERE id=?", (st, json.dumps(ev, ensure_ascii=False), oid))
    return True


def _corpo(camara_nome, titulo, texto, link, pixel):
    t = (f"{texto.strip()}\n\nAbra o ofício pelo link abaixo:\n{link}\n\n"
         f"{camara_nome}\nMensagem enviada pelo LegislaGov. Para responder, use o e-mail oficial da Câmara.")
    paragrafos = "".join(f"<p>{html.escape(p).replace(chr(10), '<br>')}</p>" for p in texto.strip().split("\n\n"))
    h = (f"<!doctype html><html lang=\"pt-BR\"><body style=\"font:15px/1.5 Arial,sans-serif;color:#1d2733\">"
         f"<p style=\"font-size:13px;color:#5b6570\">{html.escape(camara_nome)}</p><h1 style=\"font-size:19px\">{html.escape(titulo)}</h1>{paragrafos}"
         f"<p><a href=\"{html.escape(link)}\" style=\"display:inline-block;background:#1f4e79;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none\">Abrir o ofício</a></p>"
         f"<p style=\"font-size:12px;color:#5b6570\">Mensagem enviada pelo LegislaGov. Para responder, use o e-mail oficial da Câmara.</p>"
         f"<img src=\"{html.escape(pixel)}\" width=\"1\" height=\"1\" alt=\"\" style=\"display:block\"></body></html>")
    return t, h


def enviar(c, camara, camara_nome, u, d, base):
    """d: {ref, titulo, para, assunto, texto, documento}. 'documento' é um caminho deste servidor
    (/api/arquivo/..., /conferir.html?...) — nunca endereço de fora (evita redirecionamento aberto)."""
    if not ligado():
        return motivo_desligado(), None
    _prep(c)
    para = [e.strip() for e in re.split(r"[,;\s]+", str(d.get("para", ""))) if e.strip()][:5]
    if not para or any(not RE_EMAIL.fullmatch(e) for e in para):
        return "Confira o e-mail do destinatário.", None
    doc = str(d.get("documento", ""))
    if not re.fullmatch(r"/(api/arquivo/[\w.\-]+|conferir\.html\?[\w=&.\-%]+)", doc):
        return "Anexe o PDF do ofício (gerado ou enviado pelo sistema) antes de mandar.", None
    titulo = str(d.get("titulo") or "Ofício")[:160]
    assunto = str(d.get("assunto") or titulo)[:200]
    texto = str(d.get("texto") or "Encaminhamos o ofício em anexo.")[:6000]
    import lgenvio
    enviados = []
    for e in para:
        oid = secrets.token_urlsafe(12)
        link, pixel = f"{base}/api/oficio/v/{oid}", f"{base}/api/oficio/p/{oid}.gif"
        t, h = _corpo(camara_nome, titulo, texto, link, pixel)
        remetente = f"{camara_nome} <{os.environ.get('LG_OFICIO_REMETENTE', 'oficios@legislagov.com.br')}>"
        ok, msgid = lgenvio.enviar_html(e, assunto, t, h, remetente, os.environ.get("LG_SES_CONFIG_SET") or None, {"camara": camara})
        c.execute("INSERT INTO oficio_envio(id, camara, ref, titulo, para, assunto, criado, por, msgid, status, eventos) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                  (oid, camara, str(d.get("ref", ""))[:80], titulo, e, assunto, _agora(), u.get("usuario", ""), msgid or "",
                   "enviado" if ok else "falhou", json.dumps([{"tipo": "enviado" if ok else "falhou", "quando": _agora()}])))
        c.execute("INSERT OR REPLACE INTO oficio_doc(id, documento) VALUES(?,?)", (oid, doc))
        enviados.append({"id": oid, "para": e, "ok": ok})
    return "", enviados


def abriu(c, oid, agente=""):
    _prep(c)
    if re.search(r"GoogleImageProxy|YahooMailProxy", agente or ""):
        _evento(c, oid, "aberto", "proxy de imagens do provedor")
    else:
        _evento(c, oid, "aberto")


PIXEL = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")


def clicou(c, oid):
    """Devolve o caminho do documento (para redirecionar) ou None."""
    _prep(c)
    r = c.execute("SELECT documento FROM oficio_doc WHERE id=?", (oid,)).fetchone()
    if not r:
        return None
    _evento(c, oid, "clicado")
    return r["documento"]


def listar(c, camara, ref=""):
    _prep(c)
    q = "SELECT id, ref, titulo, para, assunto, criado, por, status, eventos FROM oficio_envio WHERE camara=?" + (" AND ref=?" if ref else "") + " ORDER BY criado DESC LIMIT 300"
    return [{**dict(r), "eventos": json.loads(r["eventos"] or "[]")} for r in c.execute(q, (camara, ref) if ref else (camara,))]


# ------------------------------------------------------------------ eventos da Amazon SES (via SNS)
_certs = {}


def _sns_texto(m):
    if m.get("Type") == "Notification":
        campos = ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"]
    else:
        campos = ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"]
    return "".join(f"{k}\n{m[k]}\n" for k in campos if k in m and m[k] is not None).encode()


def sns_valida(m, baixar=None):
    """Confere a assinatura da mensagem SNS com o certificado da própria Amazon."""
    url = str(m.get("SigningCertURL", ""))
    p = urllib.parse.urlparse(url)
    if p.scheme != "https" or not re.fullmatch(r"sns\.[a-z0-9-]+\.amazonaws\.com", p.hostname or "") or not p.path.endswith(".pem"):
        return False
    topico = os.environ.get("LG_SES_TOPICO", "")
    if not topico or m.get("TopicArn") != topico:
        return False
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding
    pem = _certs.get(url)
    if pem is None:
        pem = (baixar or (lambda u: urllib.request.urlopen(u, timeout=10).read()))(url)
        _certs[url] = pem
    cert = x509.load_pem_x509_certificate(pem)
    alg = hashes.SHA256() if str(m.get("SignatureVersion")) == "2" else hashes.SHA1()
    try:
        cert.public_key().verify(base64.b64decode(m.get("Signature", "")), _sns_texto(m), padding.PKCS1v15(), alg)
        return True
    except Exception:
        return False


def sns_evento(abrir_camara, m, baixar=None):
    """abrir_camara(id) -> conexão do banco da Câmara (ou None). A Câmara vem da etiqueta 'camara' posta no envio."""
    if not ligado() or not sns_valida(m, baixar):
        return False
    if m.get("Type") == "SubscriptionConfirmation":
        u = urllib.parse.urlparse(str(m.get("SubscribeURL", "")))
        if u.scheme == "https" and re.fullmatch(r"sns\.[a-z0-9-]+\.amazonaws\.com", u.hostname or ""):
            (baixar or (lambda x: urllib.request.urlopen(x, timeout=10).read()))(m["SubscribeURL"])
        return True
    if m.get("Type") != "Notification":
        return False
    try:
        ev = json.loads(m.get("Message") or "{}")
    except Exception:
        return False
    tipo = ev.get("eventType") or ev.get("notificationType")
    msgid = (ev.get("mail") or {}).get("messageId", "")
    alvo = {"Delivery": "entregue", "Bounce": "devolvido", "Complaint": "spam", "Open": "aberto", "Click": "clicado"}.get(tipo)
    cam = (((ev.get("mail") or {}).get("tags") or {}).get("camara") or [""])[0]
    c = abrir_camara(cam) if msgid and alvo and re.fullmatch(r"[a-z0-9][a-z0-9\-]{0,60}", cam or "") else None
    if not c:
        return False
    _prep(c)
    r = c.execute("SELECT id FROM oficio_envio WHERE msgid=?", (msgid,)).fetchone()
    if r:
        det = ""
        if tipo == "Bounce":
            det = ((ev.get("bounce") or {}).get("bounceType") or "")
        _evento(c, r["id"], alvo, det)
    return True
