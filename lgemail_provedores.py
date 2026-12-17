"""
Conectores do Painel de e-mails com os provedores de caixas (Locaweb, Zoho, Google…).

Hoje nenhum provedor está ligado: o painel funciona em modo de preparação (as ações ficam
registradas e nada muda nas caixas de verdade). Para ligar um provedor quando ele for contratado:
  1. escrever a classe dele aqui (métodos criar, senha, renomear, cota, excluir, restaurar),
     chamando a API do provedor;
  2. pôr as chaves de acesso em /etc/legislagov.env (nunca no GitHub);
  3. marcar `pronto = True` na classe e escolher o provedor no cadastro do órgão.

Avisos para as caixas saem por SMTP (qualquer provedor), se configurado em /etc/legislagov.env:
  LG_EMAIL_SMTP_HOST, LG_EMAIL_SMTP_PORTA (587), LG_EMAIL_SMTP_USUARIO, LG_EMAIL_SMTP_SENHA,
  LG_EMAIL_REMETENTE (ex.: avisos@dominio).
"""
import json
import os
import smtplib
import urllib.error
import urllib.parse
import urllib.request
from email.message import EmailMessage
from email.utils import formataddr


class Provedor:
    nome = "?"
    pronto = False   # True quando a integração com a API estiver escrita e configurada

    def criar(self, email, senha, cota_mb): raise NotImplementedError
    def senha(self, email, senha): raise NotImplementedError
    def renomear(self, antigo, novo): raise NotImplementedError
    def cota(self, email, cota_mb): raise NotImplementedError
    def excluir(self, email): raise NotImplementedError
    def restaurar(self, email): raise NotImplementedError


class Locaweb(Provedor):
    """Locaweb (Revenda / E-mail Locaweb). Pendente: confirmar com a Locaweb se há acesso por API."""
    nome = "Locaweb"


class ProvedorErro(Exception):
    """Mensagem para mostrar ao administrador (a ação não foi feita no provedor)."""


class Zoho(Provedor):
    """Zoho Mail — API de administração (https://www.zoho.com/mail/help/api/). CÓDIGO PRONTO, DESLIGADO.
    Liga com LG_ZOHO_LIGADO=1 e as chaves em /etc/legislagov.env (nunca no GitHub):
      LG_ZOHO_CLIENT_ID, LG_ZOHO_CLIENT_SECRET, LG_ZOHO_REFRESH_TOKEN (escopo ZohoMail.organization.accounts.ALL),
      LG_ZOHO_ORG_ID (zoid) e LG_ZOHO_DOMINIO (zoho.com, padrão; ou zoho.eu, zoho.in…).
    Feito pela API: criar caixa e trocar senha. Renomear, cota, excluir e restaurar: pelo painel da Zoho
    (o LegislaGov registra e avisa), até a Câmara contratar e testarmos essas chamadas na conta real."""
    nome = "Zoho Mail"
    _token = (None, 0.0)

    @classmethod
    def _ligado(cls):
        return os.environ.get("LG_ZOHO_LIGADO") == "1" and all(os.environ.get(k) for k in (
            "LG_ZOHO_CLIENT_ID", "LG_ZOHO_CLIENT_SECRET", "LG_ZOHO_REFRESH_TOKEN", "LG_ZOHO_ORG_ID"))

    def _dom(self):
        return os.environ.get("LG_ZOHO_DOMINIO", "zoho.com")

    def _acesso(self):
        import time
        tk, ate = Zoho._token
        if tk and time.time() < ate - 60:
            return tk
        q = urllib.parse.urlencode({"refresh_token": os.environ["LG_ZOHO_REFRESH_TOKEN"], "client_id": os.environ["LG_ZOHO_CLIENT_ID"],
                                    "client_secret": os.environ["LG_ZOHO_CLIENT_SECRET"], "grant_type": "refresh_token"})
        with urllib.request.urlopen(urllib.request.Request(f"https://accounts.{self._dom()}/oauth/v2/token?{q}", method="POST"), timeout=20) as r:
            d = json.loads(r.read())
        if not d.get("access_token"):
            raise ProvedorErro("A Zoho recusou a chave de acesso. Confira as chaves no servidor.")
        Zoho._token = (d["access_token"], time.time() + int(d.get("expires_in", 3600)))
        return d["access_token"]

    def _api(self, metodo, caminho, corpo=None):
        url = f"https://mail.{self._dom()}/api/organization/{os.environ['LG_ZOHO_ORG_ID']}{caminho}"
        req = urllib.request.Request(url, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None,
                                     headers={"Authorization": "Zoho-oauthtoken " + self._acesso(), "Accept": "application/json", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                det = json.loads(e.read()).get("data", {}).get("moreInfo") or ""
            except Exception:
                det = ""
            raise ProvedorErro(f"A Zoho não aceitou ({e.code}). {det}".strip())

    def _zuid(self, email):
        d = self._api("GET", "/accounts")
        for u in d.get("data") or []:
            if str(u.get("primaryEmailAddress") or u.get("emailAddress") or "").lower() == email.lower():
                return u.get("zuid")
        raise ProvedorErro(f"{email} não foi encontrada na Zoho.")

    def criar(self, email, senha, cota_mb):
        nome = email.split("@")[0].replace(".", " ").title()
        self._api("POST", "/accounts", {"primaryEmailAddress": email, "password": senha, "displayName": nome, "firstName": nome.split(" ")[0],
                                         "lastName": (nome.split(" ", 1) + [""])[1] or "-", "role": "member", "oneTimePassword": False})

    def senha(self, email, senha):
        z = self._zuid(email)
        self._api("PUT", f"/accounts/{z}", {"zuid": z, "password": senha, "mode": "resetPassword", "oneTimePassword": False})

    def _manual(self, acao):
        raise ProvedorErro(f"{acao}: faça no painel de administração da Zoho. O LegislaGov registrou o pedido.")

    def renomear(self, antigo, novo): self._manual("Renomear caixa")
    def cota(self, email, cota_mb): self._manual("Alterar o espaço da caixa")
    def excluir(self, email): self._manual("Excluir caixa")
    def restaurar(self, email): self._manual("Restaurar caixa")


class Google(Provedor):
    """Google Workspace — Admin SDK Directory API. Chave de conta de serviço com delegação."""
    nome = "Google Workspace"


LISTA = {"nenhum": None, "locaweb": Locaweb, "zoho": Zoho, "google": Google}


def nome(chave):
    cls = LISTA.get(chave)
    return cls.nome if cls else "Nenhum (modo de preparação)"


def _pronto(cls):
    return bool(cls and (cls.pronto or (hasattr(cls, "_ligado") and cls._ligado())))


def conectado(chave):
    return _pronto(LISTA.get(chave))


def para(chave):
    """Instância do provedor pronto, ou None (modo de preparação)."""
    cls = LISTA.get(chave)
    return cls() if _pronto(cls) else None


def opcoes():
    return [{"id": k, "nome": nome(k), "pronto": conectado(k) or k == "nenhum"} for k in LISTA]


def smtp_configurado():
    return bool(os.environ.get("LG_EMAIL_SMTP_HOST") and os.environ.get("LG_EMAIL_REMETENTE"))


def enviar_aviso(org, para_email, assunto, texto, quem):
    """Manda o aviso por SMTP. Devolve False se o envio ainda não foi configurado."""
    if not smtp_configurado():
        return False
    msg = EmailMessage()
    msg["From"] = formataddr((f"Administração de e-mail · {org['nome']}", os.environ["LG_EMAIL_REMETENTE"]))
    msg["To"] = para_email
    msg["Subject"] = assunto
    msg.set_content(f"{texto}\n\n— {quem}, administração de e-mail · {org['nome']}\n(Mensagem enviada pelo painel de e-mails LegislaGov.)")
    porta = int(os.environ.get("LG_EMAIL_SMTP_PORTA", "587"))
    with smtplib.SMTP(os.environ["LG_EMAIL_SMTP_HOST"], porta, timeout=20) as srv:
        srv.starttls()
        if os.environ.get("LG_EMAIL_SMTP_USUARIO"):
            srv.login(os.environ["LG_EMAIL_SMTP_USUARIO"], os.environ.get("LG_EMAIL_SMTP_SENHA", ""))
        srv.send_message(msg)
    return True
