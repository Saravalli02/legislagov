"""GR Software / LegislaGov — segurança comum dos logins e canal "Fale com o desenvolvedor" (30/11/2026).

1. CAPTCHA: depois de ERROS_LOGIN senhas erradas do mesmo usuário (ou ERROS_IP do mesmo endereço) em 30 minutos,
   o próximo login só é conferido com os números da imagem (feita aqui, sem serviço de fora; uso único, vale 10 min).
     portao(sistema, corpo, ip)          → antes de conferir a senha: None ou (428, {precisaCaptcha, captcha})
     depois(sistema, corpo, ip, cod, r)  → depois do login: conta o erro e já manda a imagem quando passar do limite
2. Termos de uso: no primeiro login (e quando a versão muda) a pessoa aceita os Termos e a Política de privacidade.
     termos_porta(sistema, conta, aceite, ip, ua) → None ou (403, {precisaTermos, termos})
   Fica guardado: sistema, conta, versão, data/hora, IP e navegador (sg_termos) — é a prova do aceite.
3. Fale com o desenvolvedor: mensagens de todos os sistemas caem na Central (sg_fale), com respostas prontas.
Tudo usa o banco da Central (lgacesso._db()) e roda dentro de lgapi._trava.
"""
import hashlib, json, math, os, re, secrets, time, uuid

import lgapi

TERMOS_VERSAO = "2026-11-30"
TERMOS_URL = "https://grsoftware.com.br/termos/"
PRIVACIDADE_URL = "https://grsoftware.com.br/privacidade/"
TERMOS_RESUMO = [
    "Seu usuário e senha são pessoais. Não compartilhe: o que for feito com eles é de responsabilidade de quem os recebeu.",
    "Você responde pelas informações que lança no sistema (preços, estoque, documentos, dados de clientes) e pelas decisões tomadas com base nelas.",
    "Os dados lançados são seus. A GR Software guarda com cópias de segurança e medidas de proteção, mas nenhum sistema na internet é 100% invulnerável; se houver incidente, avisamos você e as autoridades como manda a LGPD.",
    "A GR Software não responde por falhas da sua internet, energia, computador, celular, impressora, vírus no seu aparelho, nem por serviços de terceiros (WhatsApp, bancos, marketplaces).",
    "É proibido tentar invadir, copiar ou sobrecarregar o sistema. Registramos data, hora e IP dos acessos (Marco Civil da Internet).",
    "Nada destes termos tira direitos que a lei garante ao consumidor.",
]
ERROS_LOGIN = 2
ERROS_IP = 4
JANELA = 1800
_pronto = {"v": False}


def _db():
    import lgacesso
    c = lgacesso._db()
    if not _pronto["v"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS sg_captcha(id TEXT PRIMARY KEY, resp TEXT NOT NULL, expira REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS sg_falhas(chave TEXT PRIMARY KEY, n INTEGER NOT NULL, janela REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS sg_termos(sistema TEXT NOT NULL, conta TEXT NOT NULL, versao TEXT NOT NULL, quando REAL NOT NULL,
            ip TEXT, ua TEXT, nome TEXT, PRIMARY KEY(sistema, conta, versao));
        CREATE TABLE IF NOT EXISTS sg_fale(id TEXT PRIMARY KEY, quando REAL NOT NULL, sistema TEXT, cliente TEXT, nome TEXT, contato TEXT,
            email TEXT, fone TEXT, tipo TEXT, mensagem TEXT, pagina TEXT, ip TEXT, ua TEXT, status TEXT NOT NULL DEFAULT 'nova',
            resposta TEXT, respondido REAL, por TEXT);
        CREATE TABLE IF NOT EXISTS sg_cfg(k TEXT PRIMARY KEY, v TEXT);
        """)
        _pronto["v"] = True
    return c


def _h(t):
    return hashlib.sha256(("lgseg|" + t).encode()).hexdigest()


# ------------------------------------------------------------------ CAPTCHA (números desenhados em traços, sem texto no SVG)
_DIG = {
    "2": [[(0, 2), (1, 0), (5, 0), (6, 2), (6, 4), (0, 10), (6, 10)]],
    "3": [[(0, 1), (1, 0), (5, 0), (6, 1), (6, 4), (5, 5), (2, 5)], [(5, 5), (6, 6), (6, 9), (5, 10), (1, 10), (0, 9)]],
    "4": [[(5, 10), (5, 0), (0, 7), (6.5, 7)]],
    "5": [[(6, 0), (0.5, 0), (0, 5), (5, 4.6), (6, 6), (6, 9), (5, 10), (0, 10)]],
    "6": [[(5.5, 0), (1, 0), (0, 2), (0, 9), (1, 10), (5, 10), (6, 9), (6, 6), (5, 5), (0, 5.5)]],
    "7": [[(0, 0), (6, 0), (2, 10)], [(1.5, 5), (4.5, 5)]],
    "8": [[(1, 0), (5, 0), (6, 1), (6, 4), (5, 5), (1, 5), (0, 4), (0, 1), (1, 0)], [(1, 5), (0, 6), (0, 9), (1, 10), (5, 10), (6, 9), (6, 6), (5, 5)]],
    "9": [[(6, 4.5), (1, 5), (0, 4), (0, 1), (1, 0), (5, 0), (6, 1), (6, 8), (5, 10), (0.5, 10)]],
}
_R = secrets.SystemRandom()


def _svg(txt):
    W, H = 200, 64
    cores = ["#1d3557", "#7b2cbf", "#9d0208", "#005f73", "#3a0ca3", "#6a4c93", "#bb3e03"]
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="Números de verificação">',
           f'<rect width="{W}" height="{H}" rx="10" fill="#f4f1ea"/>']
    for _ in range(5):   # riscos de fundo
        y1, y2 = _R.uniform(5, H - 5), _R.uniform(5, H - 5)
        out.append(f'<path d="M{_R.uniform(-5, 20):.1f} {y1:.1f} C{_R.uniform(40, 90):.1f} {_R.uniform(0, H):.1f} {_R.uniform(110, 160):.1f} {_R.uniform(0, H):.1f} '
                   f'{_R.uniform(180, 205):.1f} {y2:.1f}" stroke="{_R.choice(cores)}" stroke-opacity=".35" stroke-width="{_R.uniform(1, 2.2):.1f}" fill="none"/>')
    for _ in range(40):
        out.append(f'<circle cx="{_R.uniform(0, W):.1f}" cy="{_R.uniform(0, H):.1f}" r="{_R.uniform(.6, 1.6):.1f}" fill="{_R.choice(cores)}" fill-opacity=".45"/>')
    for i, ch in enumerate(txt):
        s, a = _R.uniform(3.4, 4.1), _R.uniform(-.38, .38)
        cx, cy = 22 + i * 37 + _R.uniform(-4, 4), H / 2 + _R.uniform(-5, 5)
        ca, sa = math.cos(a), math.sin(a)
        cor = _R.choice(cores)
        for linha in _DIG[ch]:
            pts = []
            for x, y in linha:
                x, y = (x - 3 + _R.uniform(-.25, .25)) * s, (y - 5 + _R.uniform(-.25, .25)) * s
                pts.append(f"{cx + x * ca - y * sa:.1f} {cy + x * sa + y * ca:.1f}")
            out.append(f'<path d="M{" L".join(pts)}" stroke="{cor}" stroke-width="{_R.uniform(2.6, 3.6):.1f}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>')
    y = _R.uniform(20, H - 20)
    out.append(f'<path d="M0 {y:.1f} Q{W / 2:.0f} {_R.uniform(0, H):.1f} {W} {_R.uniform(15, H - 15):.1f}" stroke="#222" stroke-opacity=".5" stroke-width="1.6" fill="none"/>')
    out.append("</svg>")
    return "".join(out)


def captcha_novo():
    c, agora = _db(), time.time()
    c.execute("DELETE FROM sg_captcha WHERE expira < ?", (agora,))
    txt = "".join(_R.choice("23456789") for _ in range(5))
    cid = secrets.token_urlsafe(18)
    c.execute("INSERT INTO sg_captcha VALUES(?,?,?)", (cid, _h(cid + txt), agora + 600))
    return {"id": cid, "svg": _svg(txt)}


def captcha_confere(cid, resp):
    c = _db()
    r = c.execute("SELECT * FROM sg_captcha WHERE id=?", (str(cid or "")[:60],)).fetchone()
    if not r:
        return False
    c.execute("DELETE FROM sg_captcha WHERE id=?", (r["id"],))   # uso único
    resp = re.sub(r"\D", "", str(resp or ""))[:10]
    return r["expira"] >= time.time() and secrets.compare_digest(r["resp"], _h(r["id"] + resp))


def _chaves(sistema, login, ip):
    k = []
    if str(login or "").strip():
        k.append((f"u:{sistema}:{str(login).strip().lower()[:80]}", ERROS_LOGIN))
    if ip:
        k.append(("ip:" + str(ip)[:64], ERROS_IP))
    return k


def precisa(sistema, login, ip):
    c, agora = _db(), time.time()
    for ch, lim in _chaves(sistema, login, ip):
        r = c.execute("SELECT n, janela FROM sg_falhas WHERE chave=?", (ch,)).fetchone()
        if r and agora - r["janela"] < JANELA and r["n"] >= lim:
            return True
    return False


def _falhou(sistema, login, ip):
    c, agora = _db(), time.time()
    for ch, _ in _chaves(sistema, login, ip):
        r = c.execute("SELECT n, janela FROM sg_falhas WHERE chave=?", (ch,)).fetchone()
        if r and agora - r["janela"] < JANELA:
            c.execute("UPDATE sg_falhas SET n=n+1 WHERE chave=?", (ch,))
        else:
            c.execute("INSERT OR REPLACE INTO sg_falhas VALUES(?,?,?)", (ch, 1, agora))
    c.execute("DELETE FROM sg_falhas WHERE janela < ?", (agora - JANELA,))


def _acertou(sistema, login, ip):
    c = _db()
    for ch, _ in _chaves(sistema, login, ip):
        c.execute("DELETE FROM sg_falhas WHERE chave=?", (ch,))


def portao(sistema, d, ip):
    """Antes de conferir a senha. Com erros demais, só passa com os números certos da imagem."""
    d = d or {}
    if not precisa(sistema, d.get("usuario"), ip):
        return None
    if d.get("captchaId") and captcha_confere(d.get("captchaId"), d.get("captcha")):
        return None
    erro = "Os números não conferem. Digite os números da nova imagem." if d.get("captchaId") else \
        "Por segurança, confirme que você não é um robô: digite os números da imagem."
    return 428, {"ok": False, "precisaCaptcha": True, "repetir": True, "captcha": captcha_novo(), "erro": erro}


def depois(sistema, d, ip, cod, r):
    """Depois do login: senha errada conta; certo limpa. Já devolve a imagem quando passar do limite."""
    d = d or {}
    if cod in (200, 403):   # 403 = senha certa, faltando código do e-mail, aceite dos termos ou liberar o aparelho
        _acertou(sistema, d.get("usuario"), ip)
        return cod, r
    if cod in (401, 429):
        _falhou(sistema, d.get("usuario"), ip)
        if precisa(sistema, d.get("usuario"), ip):
            r = {**(r or {}), "precisaCaptcha": True, "captcha": captcha_novo()}
    return cod, r


# ------------------------------------------------------------------ Termos de uso (aceite no primeiro acesso)
def termos_info():
    return {"versao": TERMOS_VERSAO, "url": TERMOS_URL, "privacidade": PRIVACIDADE_URL, "resumo": TERMOS_RESUMO}


def termos_porta(sistema, conta, aceite=None, ip="", ua="", nome=""):
    c = _db()
    if c.execute("SELECT 1 FROM sg_termos WHERE sistema=? AND conta=? AND versao=?", (sistema, conta, TERMOS_VERSAO)).fetchone():
        return None
    if str(aceite or "") == TERMOS_VERSAO:
        c.execute("INSERT OR REPLACE INTO sg_termos VALUES(?,?,?,?,?,?,?)",
                  (sistema, conta, TERMOS_VERSAO, time.time(), str(ip or "")[:64], str(ua or "")[:300], str(nome or "")[:120]))
        return None
    return 403, {"ok": False, "precisaTermos": True, "termos": termos_info(),
                 "erro": "Para continuar, leia e aceite os Termos de uso e a Política de privacidade."}


def termos_lista(limite=300):
    c = _db()
    return [dict(x) for x in c.execute("SELECT * FROM sg_termos ORDER BY quando DESC LIMIT ?", (limite,)).fetchall()]


# ------------------------------------------------------------------ Fale com o desenvolvedor
TIPOS_FALE = {"ajuda": "Preciso de ajuda", "erro": "Encontrei um erro", "sugestao": "Tenho uma sugestão", "outro": "Outro assunto"}
SISTEMAS_FALE = {"camara": "LegislaGov (Câmara)", "restaurante": "GR Restaurante", "acougue": "GR Comércio", "rural": "GR Rural",
                 "email": "Painel de e-mails", "site": "Site", "aulas": "Videoaulas", "outro": "Outro"}
MODELOS_PADRAO = [
    {"id": "recebido", "nome": "Recebido (automática)",
     "texto": "Olá, {nome}! Obrigado pela sua mensagem. Já recebemos e logo vamos analisar com atenção. Em breve entraremos em contato para te responder.\n\nRicardo — GR Software"},
    {"id": "erro-vendo", "nome": "Erro: já estamos vendo",
     "texto": "Olá, {nome}! Obrigado por avisar sobre esse problema no {sistema}. Já estamos verificando e te avisamos assim que estiver resolvido.\n\nRicardo — GR Software"},
    {"id": "erro-ok", "nome": "Erro: corrigido",
     "texto": "Olá, {nome}! O problema que você relatou no {sistema} foi corrigido. Toque em \"Atualizar\" no topo do sistema e confira. Se continuar, é só responder esta mensagem.\n\nRicardo — GR Software"},
    {"id": "sug-avaliar", "nome": "Sugestão: vamos avaliar",
     "texto": "Olá, {nome}! Muito obrigado pela sugestão. Vamos avaliar com carinho se dá para colocar no {sistema} e te damos um retorno.\n\nRicardo — GR Software"},
    {"id": "sug-sim", "nome": "Sugestão: vai entrar",
     "texto": "Olá, {nome}! Boa notícia: a sua sugestão vai entrar no {sistema}. Avisamos assim que estiver disponível. Obrigado por ajudar a melhorar o sistema!\n\nRicardo — GR Software"},
    {"id": "sug-nao", "nome": "Sugestão: não por agora",
     "texto": "Olá, {nome}! Agradecemos muito a sugestão. Por enquanto ela não entra nos nossos planos, mas fica registrada e pode voltar nas próximas melhorias.\n\nRicardo — GR Software"},
    {"id": "ajuda", "nome": "Ajuda: vamos te chamar",
     "texto": "Olá, {nome}! Para resolver mais rápido, vamos te chamar no WhatsApp e te mostrar o passo a passo. Qual o melhor horário?\n\nRicardo — GR Software"},
]


def _cfg(k, padrao=None):
    r = _db().execute("SELECT v FROM sg_cfg WHERE k=?", (k,)).fetchone()
    try:
        return json.loads(r["v"]) if r else padrao
    except Exception:
        return padrao


def modelos():
    return _cfg("fale_modelos", MODELOS_PADRAO)


def salvar_modelos(lista):
    ok = []
    for m in (lista or [])[:30]:
        nome, texto = str(m.get("nome") or "").strip()[:60], str(m.get("texto") or "").strip()[:2000]
        if nome and texto:
            ok.append({"id": re.sub(r"[^a-z0-9-]", "", str(m.get("id") or "")) or uuid.uuid4().hex[:8], "nome": nome, "texto": texto})
    _db().execute("INSERT OR REPLACE INTO sg_cfg VALUES('fale_modelos', ?)", (json.dumps(ok, ensure_ascii=False),))
    return ok


def _preenche(texto, f):
    return texto.replace("{nome}", (f.get("nome") or "").split(" ")[0] or "tudo bem").replace(
        "{sistema}", SISTEMAS_FALE.get(f.get("sistema") or "", "sistema"))


def fale_receber(d, ip, ua=""):
    c, agora = _db(), time.time()
    if str(d.get("site") or ""):   # campo escondido: robô preenche
        return 200, {"ok": True}
    if c.execute("SELECT COUNT(*) n FROM sg_fale WHERE ip=? AND quando>?", (str(ip)[:64], agora - 3600)).fetchone()["n"] >= 6:
        return 429, {"ok": False, "erro": "Muitas mensagens em pouco tempo. Tente de novo mais tarde ou chame no WhatsApp (17) 98187-4267."}
    msg = str(d.get("mensagem") or "").strip()[:3000]
    nome = re.sub(r"\s+", " ", str(d.get("nome") or "")).strip()[:80]
    contato = str(d.get("contato") or "").strip()[:120]
    if len(msg) < 5:
        return 400, {"ok": False, "erro": "Escreva a sua mensagem."}
    if not nome:
        return 400, {"ok": False, "erro": "Diga o seu nome."}
    email = contato if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", contato) else ""
    fone = re.sub(r"\D", "", contato) if not email else ""
    if not email and len(fone) < 10:
        return 400, {"ok": False, "erro": "Informe o seu WhatsApp com DDD ou o seu e-mail, para podermos responder."}
    f = {"id": "f" + uuid.uuid4().hex[:11], "quando": agora, "sistema": str(d.get("sistema") or "outro")[:20], "cliente": str(d.get("cliente") or "")[:120],
         "nome": nome, "contato": contato, "email": email, "fone": fone, "tipo": d.get("tipo") if d.get("tipo") in TIPOS_FALE else "outro",
         "mensagem": msg, "pagina": str(d.get("pagina") or "")[:300], "ip": str(ip)[:64], "ua": str(ua)[:300]}
    c.execute("INSERT INTO sg_fale(id, quando, sistema, cliente, nome, contato, email, fone, tipo, mensagem, pagina, ip, ua) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
              tuple(f[k] for k in ("id", "quando", "sistema", "cliente", "nome", "contato", "email", "fone", "tipo", "mensagem", "pagina", "ip", "ua")))
    try:
        import lgenvio
        if email:   # resposta automática de "recebemos"
            m = next((x for x in modelos() if x["id"] == "recebido"), MODELOS_PADRAO[0])
            lgenvio.enviar(email, "Recebemos sua mensagem — GR Software", _preenche(m["texto"], f) +
                           "\n\nSua mensagem:\n" + msg, lgenvio.REMETENTE_GR)
        aviso = os.environ.get("LG_FALE_EMAIL", "").strip()
        if aviso:   # aviso para o Ricardo
            lgenvio.enviar(aviso, f"[Fale com o desenvolvedor] {TIPOS_FALE[f['tipo']]} — {nome}",
                           f"{SISTEMAS_FALE.get(f['sistema'], f['sistema'])} · {f['cliente']}\nContato: {contato}\n\n{msg}\n\nResponda pela Central › Mensagens.",
                           lgenvio.REMETENTE_GR)
    except Exception:
        pass
    return 200, {"ok": True, "id": f["id"], "texto": "Obrigado pela mensagem! Já recebemos e logo vamos analisar. Em breve entraremos em contato para te responder."}


def fale_lista():
    c = _db()
    itens = [dict(x) for x in c.execute("SELECT * FROM sg_fale ORDER BY quando DESC LIMIT 400").fetchall()]
    for x in itens:
        x["sistemaNome"] = SISTEMAS_FALE.get(x["sistema"], x["sistema"])
        x["tipoNome"] = TIPOS_FALE.get(x["tipo"], x["tipo"])
    return {"ok": True, "itens": itens, "novas": sum(1 for x in itens if x["status"] == "nova"), "modelos": modelos(),
            "sistemas": SISTEMAS_FALE, "tipos": TIPOS_FALE}


def fale_novas():
    return _db().execute("SELECT COUNT(*) n FROM sg_fale WHERE status='nova'").fetchone()["n"]


def fale_acao(d, por):
    c = _db()
    f = c.execute("SELECT * FROM sg_fale WHERE id=?", (str(d.get("id") or ""),)).fetchone()
    if not f:
        return 404, {"ok": False, "erro": "Mensagem não encontrada."}
    acao = d.get("acao")
    if acao == "status" and d.get("status") in ("nova", "lida", "respondida", "arquivada"):
        c.execute("UPDATE sg_fale SET status=? WHERE id=?", (d["status"], f["id"]))
        return 200, {"ok": True}
    if acao == "responder":
        texto = str(d.get("texto") or "").strip()[:4000]
        if not texto:
            return 400, {"ok": False, "erro": "Escreva a resposta."}
        enviado = False
        if d.get("email") and f["email"]:
            import lgenvio
            enviado = bool(lgenvio.enviar(f["email"], "Resposta da GR Software", texto + "\n\nSua mensagem:\n" + f["mensagem"], lgenvio.REMETENTE_GR) is not False)
        c.execute("UPDATE sg_fale SET status='respondida', resposta=?, respondido=?, por=? WHERE id=?", (texto, time.time(), por, f["id"]))
        return 200, {"ok": True, "email": enviado}
    if acao == "apagar":
        c.execute("DELETE FROM sg_fale WHERE id=?", (f["id"],))
        return 200, {"ok": True}
    return 400, {"ok": False, "erro": "Ação inválida."}
