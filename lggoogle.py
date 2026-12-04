"""Entrar com Google (OAuth 2.0 / OpenID Connect, fluxo "authorization code" feito no servidor).

Liga quando /etc/legislagov.env tem LG_GOOGLE_CLIENT_ID e LG_GOOGLE_CLIENT_SECRET (criados no Google Cloud,
"Credenciais › ID do cliente OAuth › Aplicativo da Web"). O endereço de retorno cadastrado no Google é um só,
LG_GOOGLE_RETORNO (padrão https://painel.grsoftware.com.br/api/google/retorno); de lá a pessoa volta para o
endereço da Câmara de onde saiu com um código de uso único, que abre a sessão naquele endereço.

O Google só identifica a pessoa (sub + e-mail confirmado). Quem libera o acesso continua sendo o cadastro da
Câmara: a conta Google precisa ter sido ligada antes pela própria pessoa, já logada (Minha conta).
"""
import base64
import json
import os
import secrets
import threading
import time
import urllib.parse
import urllib.request

AUT = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
_trava = threading.Lock()
_estados = {}    # state -> {camara, modo, uid, volta, ate}
_codigos = {}    # código de uso único (volta para a Câmara) -> {camara, uid, ate}


def _env(k):
    """Valor limpo do /etc/legislagov.env (sem espaços nem aspas coladas junto)."""
    return os.environ.get(k, "").strip().strip("'\"").strip()


def cid():
    return _env("LG_GOOGLE_CLIENT_ID")


def segredo():
    return _env("LG_GOOGLE_CLIENT_SECRET")


def ligado():
    return bool(cid() and len(segredo()) >= 20)


def retorno():
    return os.environ.get("LG_GOOGLE_RETORNO", "https://painel.grsoftware.com.br/api/google/retorno").strip()


def _limpar(d):
    agora = time.time()
    for k in [k for k, v in d.items() if v["ate"] < agora]:
        d.pop(k, None)


def endereco_google(camara, modo, uid, volta):
    """Guarda o pedido e devolve o endereço da tela do Google."""
    st = secrets.token_urlsafe(24)
    with _trava:
        _limpar(_estados)
        if len(_estados) > 5000:
            _estados.clear()
        _estados[st] = {"camara": camara, "modo": modo, "uid": uid, "volta": volta, "ate": time.time() + 600}
    q = {"client_id": cid(), "redirect_uri": retorno(), "response_type": "code", "scope": "openid email profile",
         "state": st, "prompt": "select_account", "access_type": "online"}
    return AUT + "?" + urllib.parse.urlencode(q)


def pegar_estado(st):
    with _trava:
        _limpar(_estados)
        return _estados.pop(str(st or ""), None)


def _b64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def identidade(code):
    """Troca o código pelo id_token direto com o Google (HTTPS) e devolve {sub, email, nome} ou levanta erro."""
    corpo = urllib.parse.urlencode({"code": code, "client_id": cid(), "client_secret": segredo(),
                                    "redirect_uri": retorno(), "grant_type": "authorization_code"}).encode()
    req = urllib.request.Request(TOKEN, data=corpo, headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=15) as r:
        d = json.loads(r.read().decode())
    # o id_token veio direto do Google por HTTPS (não passou pelo navegador): basta conferir os campos
    p = json.loads(_b64(str(d.get("id_token", "")).split(".")[1]).decode())
    if p.get("aud") != cid() or p.get("iss") not in ("accounts.google.com", "https://accounts.google.com") or float(p.get("exp", 0)) < time.time():
        raise ValueError("resposta do Google inválida")
    if not p.get("email_verified"):
        raise PermissionError("email")
    return {"sub": str(p["sub"]), "email": str(p.get("email", "")).lower(), "nome": str(p.get("name", ""))}


_pre = {}       # primeira vez com o Google: código -> {camara, sub, email, nome, ate} (30 minutos para completar o cadastro)


def guardar_pre(camara, ident):
    c = secrets.token_urlsafe(24)
    with _trava:
        _limpar(_pre)
        if len(_pre) > 2000:
            _pre.clear()
        _pre[c] = {"camara": camara, **ident, "ate": time.time() + 1800}
    return c


def ver_pre(c, tirar=False):
    with _trava:
        _limpar(_pre)
        return (_pre.pop if tirar else _pre.get)(str(c or ""), None)


def codigo_volta(camara, uid):
    c = secrets.token_urlsafe(24)
    with _trava:
        _limpar(_codigos)
        _codigos[c] = {"camara": camara, "uid": uid, "ate": time.time() + 120}
    return c


def pegar_codigo(c):
    with _trava:
        _limpar(_codigos)
        return _codigos.pop(str(c or ""), None)
