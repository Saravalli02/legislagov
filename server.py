"""
Servidor da Câmara Municipal de Neves Paulista (site + painel LegislaGov).

Hoje: entrega os arquivos do site e do painel (os dados ficam no navegador).
Próxima fase: este mesmo servidor recebe a API e o banco de dados
(usuários, matérias, assinaturas, financeiro) para todos compartilharem.

Render: Start Command  ->  python server.py
Local:  python server.py   (abre em http://localhost:8000)
Só usa a biblioteca padrão do Python (não precisa instalar nada).

TV Câmara (YouTube): a cada 20 minutos o servidor lê o feed público do canal da Câmara
(sem senha e sem chave) e entrega a lista de vídeos em /api/youtube. O site mostra o vídeo
novo sozinho, com o resumo da sessão montado a partir da pauta e das votações.
  YOUTUBE_CANAL     endereço do canal (@nome) ou o ID que começa com UC (opcional)
  YOUTUBE_FEED_URL  feed alternativo, para testes (opcional)

Resumo do que foi falado (opcional, desligado até ter a chave):
  ANTHROPIC_API_KEY  chave da API (colocar só nas variáveis do Render, nunca no código)
  IA_MODELO          modelo usado (padrão: claude-haiku-5-5)
  ANTHROPIC_BASE_URL endereço da API (padrão oficial; troca só para testes)
O servidor tenta ler as legendas automáticas do vídeo; se o YouTube bloquear, a Câmara envia
o arquivo de legenda (baixado no YouTube Studio) pelo painel. O resumo fica como rascunho até
alguém da Câmara aprovar no painel.
"""
import base64
import json
import shutil
import os
import re
import threading
import time
import urllib.parse
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie

import lgpresenca
import lgapi
import lgwhats
import lgrural
import lgclinica
import lgemail
import lgcentral
import lgmonitor

PASTA = os.path.dirname(os.path.abspath(__file__))
PORTA = int(os.environ.get("PORT", "8000"))
DEMONSTRACAO = os.environ.get("DEMONSTRACAO", "1") == "1"   # 1 = não aparecer no Google

BLOQUEADOS = {"server.py", "render.yaml", ".gitignore", "README.md", "LEIA_PRIMEIRO.txt"}

# ------------------------------------------------------------------ TV Câmara (YouTube)
CANAL = os.environ.get("YOUTUBE_CANAL", "https://www.youtube.com/@camaramunicipalnevespaulista").strip()
FEED_TESTE = os.environ.get("YOUTUBE_FEED_URL", "").strip()
PASTA_DADOS = os.environ.get("LG_DADOS") or os.path.join(PASTA, "dados_servidor")   # na Amazon: /var/lib/legislagov
ARQ_YT = os.path.join(PASTA_DADOS, "youtube.json")
INTERVALO = 20 * 60
_yt = {"canal": {"id": "", "url": CANAL}, "atualizado": "", "videos": [], "erro": ""}
_yt_trava = threading.Lock()
NS = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015", "m": "http://search.yahoo.com/mrss/"}


def _baixar(url, limite=3_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (LegislaGov; Camara Neves Paulista)",
                                               "Accept-Language": "pt-BR,pt;q=0.9", "Cookie": "CONSENT=YES+1; SOCS=CAI"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read(limite).decode("utf-8", "replace")


_brasao_cache = {"bytes": b"", "quando": 0.0}
URL_BRASAO = "https://www.camaranevespaulista.sp.gov.br/Arquivos/Uploads/Bras%C3%A3o_Neves_Paulista,_SP.jpg"


def _brasao():
    """Brasão em JPG: cópia local (assets/img/brasao.jpg) ou baixado do site antigo e guardado em memória."""
    local = os.path.join(PASTA, "assets", "img", "brasao.jpg")
    if os.path.isfile(local):
        with open(local, "rb") as f:
            return f.read()
    if _brasao_cache["bytes"] or time.time() - _brasao_cache["quando"] < 600:
        return _brasao_cache["bytes"]
    _brasao_cache["quando"] = time.time()
    try:
        req = urllib.request.Request(URL_BRASAO, headers={"User-Agent": "Mozilla/5.0 (LegislaGov; Camara Neves Paulista)"})
        with urllib.request.urlopen(req, timeout=15) as r:
            dados = r.read(2_000_000)
        if dados[:2] == b"\xff\xd8":
            _brasao_cache["bytes"] = dados
    except Exception as erro:
        print("brasão: não consegui baixar:", erro, flush=True)
    return _brasao_cache["bytes"]


def _id_do_canal():
    if re.fullmatch(r"UC[\w-]{22}", CANAL):
        return CANAL
    if _yt["canal"].get("id"):
        return _yt["canal"]["id"]
    html = _baixar(CANAL)
    for padrao in (r'<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]{22})"',
                   r'"externalId":"(UC[\w-]{22})"', r'"channelId":"(UC[\w-]{22})"', r'itemprop="identifier" content="(UC[\w-]{22})"'):
        m = re.search(padrao, html)
        if m:
            return m.group(1)
    raise RuntimeError("não encontrei o ID do canal na página " + CANAL)


def _ler_feed(xml):
    raiz = ET.fromstring(xml)
    out = []
    for e in raiz.findall("a:entry", NS):
        vid = (e.findtext("yt:videoId", "", NS) or "").strip()
        if not vid:
            continue
        g = e.find("m:group", NS)
        desc = g.findtext("m:description", "", NS) if g is not None else ""
        th = g.find("m:thumbnail", NS) if g is not None else None
        est = g.find("m:community/m:statistics", NS) if g is not None else None
        out.append({"id": vid, "titulo": (e.findtext("a:title", "", NS) or "").strip(),
                    "publicado": e.findtext("a:published", "", NS), "atualizado": e.findtext("a:updated", "", NS),
                    "descricao": (desc or "").strip()[:5000],
                    "thumb": th.get("url") if th is not None else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                    "views": int(est.get("views", "0")) if est is not None and est.get("views", "").isdigit() else None,
                    "url": f"https://www.youtube.com/watch?v={vid}"})
    return out


def atualizar_youtube():
    try:
        if FEED_TESTE:
            xml = _baixar(FEED_TESTE)
        else:
            cid = _id_do_canal()
            _yt["canal"]["id"] = cid
            try:
                xml = _baixar(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}")
            except Exception:
                # o feed do canal às vezes responde 404; a lista de envios (UU...) costuma funcionar
                xml = _baixar(f"https://www.youtube.com/feeds/videos.xml?playlist_id=UU{cid[2:]}")
        novos = _ler_feed(xml)
        with _yt_trava:
            antigos = {v["id"]: v for v in _yt["videos"]}
            for v in novos:
                antigos[v["id"]] = {**antigos.get(v["id"], {}), **v}
            _yt["videos"] = sorted(antigos.values(), key=lambda v: v.get("publicado", ""), reverse=True)[:300]
            _yt["atualizado"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
            _yt["erro"] = ""
            os.makedirs(PASTA_DADOS, exist_ok=True)
            with open(ARQ_YT, "w", encoding="utf-8") as f:
                json.dump(_yt, f, ensure_ascii=False)
        print(f"YouTube: {len(novos)} vídeo(s) no feed", flush=True)
    except Exception as erro:  # sem internet, canal fora do ar etc.: mantém o que já tinha
        _yt["erro"] = str(erro)[:300]
        print("YouTube: falha ao atualizar —", erro, flush=True)


# ------------------------------------------------------------------ resumo da fala (IA)
IA_CHAVE = os.environ.get("ANTHROPIC_API_KEY", "").strip()
IA_MODELO = os.environ.get("IA_MODELO", "claude-haiku-5-5").strip()
IA_URL = os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com").rstrip("/")
_ia_pedidos = {}  # id -> [horários] (limite de envios manuais por dia)

PROMPT_RESUMO = """Você vai resumir a gravação de uma sessão da Câmara Municipal de Neves Paulista (SP).
O texto abaixo vem de legendas automáticas: pode ter erros de palavras e de nomes e não indica quem fala.
Título do vídeo: {titulo}

Escreva em português do Brasil, em linguagem simples, para o cidadão:
1. "Resumo": 2 a 3 parágrafos curtos sobre o que aconteceu na sessão.
2. "Principais assuntos": de 3 a 8 tópicos curtos.
3. "Votações mencionadas": só as que aparecem claramente no texto, com o resultado; se não houver, escreva "Nenhuma identificada com segurança".
Regras: não invente nomes, números ou resultados; quando não tiver certeza de quem falou, diga "um vereador" ou "a Presidência"; não dê opinião.
Use exatamente os títulos acima, cada um em uma linha começando com "## ".

Transcrição:
{texto}"""


def _texto_de_legenda(bruto):
    """Aceita SRT, VTT, SBV, JSON3 do YouTube ou texto simples e devolve só as falas."""
    bruto = bruto or ""
    if bruto.lstrip().startswith("{"):
        try:
            j = json.loads(bruto)
            return " ".join("".join(seg.get("utf8", "") for seg in ev.get("segs", []) or []) for ev in j.get("events", [])).replace("\n", " ")
        except Exception:
            pass
    linhas = []
    for l in bruto.splitlines():
        l = l.strip()
        if not l or l.isdigit() or l.upper().startswith(("WEBVTT", "KIND:", "LANGUAGE:", "NOTE")) or re.match(r"^[\d:.,]+\s*(-->|,)\s*[\d:.,]+", l):
            continue
        l = re.sub(r"<[^>]+>", "", l)
        if not linhas or linhas[-1] != l:
            linhas.append(l)
    return re.sub(r"\s+", " ", " ".join(linhas)).strip()


def _legenda_automatica(vid):
    html = _baixar(f"https://www.youtube.com/watch?v={vid}&hl=pt-BR")
    m = re.search(r'"captionTracks":(\[.*?\])', html)
    if not m:
        return ""
    trilhas = json.loads(m.group(1))
    trilhas.sort(key=lambda t: (not str(t.get("languageCode", "")).startswith("pt"), t.get("kind") != "asr"))
    url = trilhas[0].get("baseUrl", "") if trilhas else ""
    if not url:
        return ""
    return _texto_de_legenda(_baixar(url + "&fmt=json3", limite=8_000_000))


def _resumir(titulo, texto):
    texto = texto[:180_000]
    corpo = json.dumps({"model": IA_MODELO, "max_tokens": 1800,
                        "messages": [{"role": "user", "content": PROMPT_RESUMO.format(titulo=titulo, texto=texto)}]}).encode("utf-8")
    req = urllib.request.Request(IA_URL + "/v1/messages", data=corpo, method="POST", headers={
        "x-api-key": IA_CHAVE, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        j = json.loads(r.read().decode("utf-8"))
    return "".join(b.get("text", "") for b in j.get("content", []) if b.get("type") == "text").strip()


def _salvar_yt():
    os.makedirs(PASTA_DADOS, exist_ok=True)
    with open(ARQ_YT, "w", encoding="utf-8") as f:
        json.dump(_yt, f, ensure_ascii=False)


def _gravar_fala(vid, **dados):
    with _yt_trava:
        for v in _yt["videos"]:
            if v["id"] == vid:
                v["fala"] = {**(v.get("fala") or {}), **dados, "quando": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
        _salvar_yt()


def resumir_video(vid, texto=None, fonte="legenda automática do YouTube"):
    v = next((x for x in _yt["videos"] if x["id"] == vid), None)
    if not v:
        return
    if not IA_CHAVE:
        _gravar_fala(vid, status="sem_ia")
        return
    try:
        if texto is None:
            texto = _legenda_automatica(vid)
        if len(texto or "") < 200:
            _gravar_fala(vid, status="sem_legenda", erro="O YouTube não liberou a legenda automática deste vídeo.")
            return
        _gravar_fala(vid, status="processando", fonte=fonte)
        _gravar_fala(vid, status="pronto", resumo=_resumir(v.get("titulo", ""), texto), fonte=fonte, modelo=IA_MODELO, caracteres=len(texto), erro="")
        print(f"IA: resumo pronto para {vid}", flush=True)
    except Exception as erro:
        _gravar_fala(vid, status="erro", erro=str(erro)[:300])
        print("IA: falha ao resumir", vid, "—", erro, flush=True)


def resumir_novos():
    # só os 5 vídeos mais recentes; cada um é tentado de novo no máximo a cada 6 horas
    agora = time.time()
    for v in list(_yt["videos"])[:5]:
        f = v.get("fala") or {}
        if f.get("status") == "pronto":
            continue
        if f.get("tentativa") and agora - f["tentativa"] < 6 * 3600 and f.get("status") != "sem_ia":
            continue
        if f.get("status") == "sem_ia" and not IA_CHAVE:
            continue
        _gravar_fala(v["id"], tentativa=agora)
        resumir_video(v["id"])


def _laco_youtube():
    while True:
        atualizar_youtube()
        try:
            resumir_novos()
        except Exception as erro:
            print("IA:", erro, flush=True)
        time.sleep(INTERVALO)


def iniciar_youtube():
    try:
        with open(ARQ_YT, encoding="utf-8") as f:
            _yt.update(json.load(f))
    except Exception:
        pass
    threading.Thread(target=_laco_youtube, daemon=True).start()


# ------------------------------------------------------------------ câmaras (um servidor, várias câmaras)
ARQ_DOMINIOS = os.path.join(PASTA, "ferramentas", "aws", "dominios.txt")
CONTEUDO = os.environ.get("LG_CONTEUDO", "")   # na Amazon: /var/lib/legislagov/conteudo
_dominios = {"lido": 0.0, "mapa": {}}


LOJA_DO_SITE = {"quitanda": "quitanda-da-roca"}   # pasta do site -> cliente no GR Comércio


def camara_do_host(host):
    """dominios.txt: 'dominio  camara  modo  [plano]' (modo = site ou sistema; plano = completo ou protocolo).
    Endereço desconhecido -> LG_CAMARA_PADRAO."""
    if time.time() - _dominios["lido"] > 60:
        mapa, planos = {}, {}
        try:
            with open(ARQ_DOMINIOS, encoding="utf-8") as f:
                for linha in f:
                    p = linha.split("#", 1)[0].split()
                    if len(p) >= 2:
                        mapa[p[0].lower()] = (p[1], p[2] if len(p) > 2 else "site")
                        if len(p) > 3:
                            planos[p[1]] = p[3]
        except OSError:
            pass
        _dominios.update(lido=time.time(), mapa=mapa, planos=planos)
    h = (host or "").split(":")[0].lower()
    # 24/12/2026: na HOMOLOGAÇÃO cada sistema tem o seu endereço <sistema>-homolog.grsoftware.com.br
    # (só com LG_HOMOLOG=1; na produção nada muda e esses endereços nem chegam a este processo)
    if os.environ.get("LG_HOMOLOG") == "1":
        m = re.match(r"^(central|saude|rural|email|gr|entrada|portfolio)-homolog\.", h)
        if m:
            modo = {"saude": "clinica"}.get(m.group(1), m.group(1))
            return (os.environ.get("LG_CAMARA_PADRAO", "teste") if modo not in ("central", "clinica", "rural", "email", "gr", "entrada", "portfolio") else
                    {"central": "central", "clinica": "clinica", "rural": "rural", "email": "email", "gr": "gr", "entrada": "*", "portfolio": "prefeitura-neves-sp"}[modo], modo)
    return _dominios["mapa"].get(h) or (os.environ.get("LG_CAMARA_PADRAO", "teste"), "site")


def site_da_camara(camara):
    """Endereço do site público da Câmara: o site próprio vinculado na Central (quando a Câmara não usa o nosso)
    ou o primeiro endereço 'site' dela no dominios.txt."""
    try:
        ext = (lgapi.camara_info(camara) or {}).get("site_externo") if lgapi.ativo() else ""
    except Exception:
        ext = ""
    if ext:
        return ext
    camara_do_host("")
    doms = sorted((d for d, (c, m) in _dominios["mapa"].items() if c == camara and m == "site"),
                  key=lambda d: (d.endswith(".legislagov.com.br"), d.startswith("www."), len(d)))
    return f"https://{doms[0]}/" if doms else ""


def plano_da_camara(camara):
    """Pacote contratado: 'completo' (padrão) ou 'protocolo' (só Protocolo e Tramitação)."""
    camara_do_host("")
    return "protocolo" if _dominios.get("planos", {}).get(camara) == "protocolo" else "completo"


# ------------------------------------------------------------------ limite de pedidos por endereço (IP)
# Quem passa de LIMITE_MIN pedidos em 1 minuto fica 5 minutos recebendo "aguarde" (429). Os endereços da
# própria Câmara (ips confiáveis) não entram. Protege contra robô que tenta derrubar o site com pedidos repetidos.
LIMITE_MIN = int(os.environ.get("LG_LIMITE_MIN", "900"))
_lim = {"cont": {}, "bloq": {}, "conf": {}, "limpo": 0.0}
_lim_trava = threading.Lock()


def _confiaveis(camara):
    agora_ = time.time()
    c = _lim["conf"].get(camara)
    if c and agora_ - c[0] < 60:
        return c[1]
    try:
        with lgapi._trava:
            ips = lgapi.ips_confiaveis(camara) if lgapi.ativo() else set()
    except Exception:
        ips = set()
    _lim["conf"][camara] = (agora_, ips)
    return ips


def excesso(ip, camara):
    if ip in ("127.0.0.1", "::1", ""):
        return False
    agora_ = time.time()
    with _lim_trava:
        if agora_ - _lim["limpo"] > 300:
            _lim["cont"] = {k: v for k, v in _lim["cont"].items() if agora_ - v[0] < 60}
            _lim["bloq"] = {k: v for k, v in _lim["bloq"].items() if v > agora_}
            _lim["limpo"] = agora_
        if _lim["bloq"].get(ip, 0) > agora_:
            return True
        ini, n = _lim["cont"].get(ip, (agora_, 0))
        if agora_ - ini >= 60:
            ini, n = agora_, 0
        n += 1
        _lim["cont"][ip] = (ini, n)
        passou = n > LIMITE_MIN
    if passou and ip not in _confiaveis(camara):
        with _lim_trava:
            _lim["bloq"][ip] = agora_ + 300
        print(f"limite: {ip} passou de {LIMITE_MIN} pedidos/min", flush=True)
        try:
            with lgapi._trava:
                lgapi.ip_bloquear(ip, f"mais de {LIMITE_MIN} acessos em 1 minuto")
        except Exception as e:
            print("limite:", repr(e), flush=True)
        return True
    return False


_versao_homolog = {}


def versao_homolog():
    """Ramo, commit e data do código em uso na homologação (lido do git uma vez por processo)."""
    if not _versao_homolog:
        import subprocess
        def g(*a):
            try:
                return subprocess.run(["git", "-C", PASTA, *a], capture_output=True, text=True, timeout=5).stdout.strip()
            except Exception:
                return ""
        _versao_homolog.update(ambiente="homologação", dados="fictícios", ramo=os.environ.get("HOMOLOG_RAMO", "homolog"),
                               commit=g("rev-parse", "--short", "HEAD"), data=g("log", "-1", "--format=%cd", "--date=format:%d/%m/%Y %H:%M"),
                               titulo=g("log", "-1", "--format=%s")[:120])
    return dict(_versao_homolog)


class Handler(SimpleHTTPRequestHandler):

    # ===== Loja com domínio próprio (30/12/2026): o app do cliente abre no domínio dele, em /app,
    # sem aparecer "restaurante" no endereço. O que não é arquivo do site vai para o GR Comércio.
    LOJA_ORIGEM = os.environ.get("LG_LOJA_ORIGEM", "https://restaurante.grsoftware.com.br")

    def _loja_dominio(self, metodo):
        camara_l, modo_l = camara_do_host(self.headers.get("Host"))
        if modo_l != "lojasite" or not re.fullmatch(r"[a-z0-9-]{2,40}", camara_l or ""):
            return False
        caminho = urllib.parse.urlsplit(self.path).path
        if ".." in caminho or caminho == "/sw.js":   # sem service worker do GR Comércio no domínio do cliente
            self.send_error(404)
            return True
        pasta = os.path.join(PASTA, "apps", "gr", camara_l)
        ALIAS = {"/app": "/cardapio", "/app/": "/cardapio", "/painel": "/novo", "/painel/": "/novo"}   # app do cliente e painel da loja
        if metodo == "GET" and caminho not in ALIAS:
            local = os.path.join(pasta, caminho.lstrip("/"))
            if caminho == "/" or os.path.isfile(local) or os.path.isdir(local):
                return False   # arquivo do site: segue o caminho normal
        if metodo == "POST" and not caminho.startswith("/api/"):
            self.send_error(404)
            return True
        cli = LOJA_DO_SITE.get(camara_l, camara_l)
        try:
            corpo = None
            if metodo == "POST":
                n = min(int(self.headers.get("Content-Length") or 0), 2_000_000)
                corpo = self.rfile.read(n) if n else b""
            alvo = self.path
            if caminho in ALIAS:
                q = urllib.parse.urlsplit(self.path).query
                alvo = ALIAS[caminho] + ("?" + q if q else "")
            cab = {"User-Agent": "Mozilla/5.0 (GR Software; loja)"}
            for h in ("Content-Type", "Authorization", "x-lg-token", "Accept"):
                if self.headers.get(h):
                    cab[h] = self.headers.get(h)
            req = urllib.request.Request(self.LOJA_ORIGEM + alvo, data=corpo, method=metodo, headers=cab)
            try:
                r = urllib.request.urlopen(req, timeout=30)
                status, dados, tipo = r.status, r.read(), r.headers.get("Content-Type", "application/octet-stream")
            except urllib.error.HTTPError as e:
                status, dados, tipo = e.code, e.read(), e.headers.get("Content-Type", "application/json")
            if caminho in ("/app", "/app/") and status == 200:
                tipo = "text/html; charset=utf-8"
                dados = dados.replace(b"<head>", ("<head><script>window.LG_CLI=%s</script>" % json.dumps(cli)).encode(), 1)
            self.send_response(status)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(dados)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(dados)
        except Exception:
            self.send_error(502)
        return True
    def parse_request(self):
        """25/12/2026: a sessão pode vir em X-LG-Token. Na homologação o navegador usa o cabeçalho Authorization
        para a senha da porta (Caddy basicauth); por isso lá os apps mandam o token neste outro cabeçalho."""
        ok = super().parse_request()
        if ok:
            t = (self.headers.get("X-LG-Token") or "").strip()
            if t and len(t) < 400:
                del self.headers["Authorization"]
                self.headers["Authorization"] = "Bearer " + t
        return ok

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json", ".webp": "image/webp"}
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".html": "text/html; charset=utf-8", ".json": "application/json; charset=utf-8",
                      ".svg": "image/svg+xml", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8"}

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        if DEMONSTRACAO:
            self.send_header("X-Robots-Tag", "noindex, nofollow")
        if getattr(self, "_gr_comum", False):
            self.send_header("Access-Control-Allow-Origin", "*")
        caminho = self.path.split("?", 1)[0]
        # páginas, scripts e estilos: o navegador sempre confere se há versão nova (evita sistema "pela metade" após atualização)
        if caminho.endswith((".html", "/", ".js", ".css", ".json")) or "." not in caminho.rsplit("/", 1)[-1]:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # ---------------------------------------------------------------- banco de dados (LG_BANCO=1)
    def _comercio_homolog(self):
        """Homologação VISUAL do caixa do GR Comércio em comercio-homolog.grsoftware.com.br (24/12/2026).
        Serve as páginas do ramo; o caixa de verdade depende do servidor do Comércio na Amazon (Lambda), que não tem
        cópia de homologação, então toda chamada /api/ responde 503 com o aviso (nada chega à produção)."""
        if os.environ.get("LG_HOMOLOG") != "1" or not (self.headers.get("Host") or "").lower().startswith("comercio-homolog."):
            return False
        caminho = self.path.split("?")[0]
        if caminho.startswith("/api/"):
            self._json(503, {"ok": False, "erro": "Homologação visual do caixa: o servidor do Comércio não tem cópia de teste. Nada foi enviado."})
            return True
        if caminho == "/_homolog/versao":
            return False
        if caminho.startswith("/_gr/"):
            return False
        nome = caminho.strip("/") or "index.html"
        pasta = os.path.join(PASTA, "ferramentas", "restaurante", "site")
        arq = os.path.normpath(os.path.join(pasta, nome))
        if not arq.startswith(pasta + os.sep) or not os.path.isfile(arq):
            self.send_error(404); return True
        tipo = {".png": "image/png", ".json": "application/json", ".js": "text/javascript", ".woff": "font/woff", ".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg"}.get(os.path.splitext(arq)[1], "text/html; charset=utf-8")
        with open(arq, "rb") as f:
            corpo = f.read()
        self.send_response(200); self.send_header("Content-Type", tipo); self.send_header("Content-Length", str(len(corpo))); self.send_header("Cache-Control", "no-store"); self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corpo)
        return True

    def _json(self, cod, dados, cookie=None, extras=None):
        if getattr(self, "_fila", None) is not None:   # dentro da trava do banco: envia depois
            self._fila.append((self._json, (cod, dados), {"cookie": cookie, "extras": extras if extras is not None else getattr(self, "_cookies_extras", None)}))
            return True
        corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
        self.send_response(cod)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        if cookie is not None:
            seguro = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
            if cookie:
                self.send_header("Set-Cookie", f"lg_sessao={cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age={lgapi.SESSAO_DIAS * 86400}{seguro}")
            else:
                self.send_header("Set-Cookie", f"lg_sessao=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{seguro}")
        for c in extras or getattr(self, "_cookies_extras", None) or []:
            self.send_header("Set-Cookie", c + ("; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""))
        self.end_headers()
        self.wfile.write(corpo)
        return True

    def _arquivo(self, tipo, caminho, publico=False):
        if getattr(self, "_fila", None) is not None:
            self._fila.append((self._arquivo, (tipo, caminho), {"publico": publico}))
            return True
        tam = os.path.getsize(caminho)
        self.send_response(200)
        seguro = re.fullmatch(r"application/pdf|image/(png|jpe?g|gif|webp)|audio/[\w.+-]+|video/[\w.+-]+|text/plain", tipo or "")
        self.send_header("Content-Type", tipo if seguro else "application/octet-stream")
        if tipo != "application/pdf":   # o leitor de PDF do navegador não abre em página isolada
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'")
        self.send_header("Content-Length", str(tam))
        self.send_header("Cache-Control", ("public" if publico else "private") + ", max-age=31536000, immutable")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Disposition", "inline" if seguro else "attachment")
        self.end_headers()
        with open(caminho, "rb") as fh:
            shutil.copyfileobj(fh, self.wfile)
        return True

    def _corpo(self, limite=8_000_000):
        if getattr(self, "_bruto", None) is not None:
            if not self._bruto:
                return {}
            if len(self._bruto) > limite:
                raise ValueError("Conteúdo grande demais.")
            return json.loads(self._bruto.decode("utf-8"))
        tam = int(self.headers.get("Content-Length", "0") or 0)
        if tam <= 0:
            return {}
        if tam > limite:
            raise ValueError("Conteúdo grande demais.")
        return json.loads(self.rfile.read(tam).decode("utf-8"))

    def _ip(self):
        return (self.headers.get("X-Forwarded-For") or self.client_address[0]).split(",")[0].strip()

    def _barrado(self):
        """True se este endereço está bloqueado ou passou do limite (e já respondeu)."""
        ip = self._ip()
        lgpresenca.contexto(ip, self.headers.get("User-Agent"))
        camara_b, modo_b = camara_do_host(self.headers.get("Host"))
        try:
            # a Central fica fora da lista (é dali que os sócios desbloqueiam); lá vale o bloqueio por conta (3 erros)
            lista = modo_b != "central" and lgapi.ip_barrado(ip) and ip not in _confiaveis(camara_b)
        except Exception:
            lista = False
        if not lista and not excesso(ip, camara_b):
            return False
        corpo = ("Acesso bloqueado por segurança a partir desta internet (muitas tentativas erradas ou acessos demais). "
                 "Se você é da Câmara, fale com o administrador do sistema." if lista else
                 "Muitos acessos seguidos deste endereço. Aguarde alguns minutos e tente de novo.").encode("utf-8")
        try:
            self.send_response(403 if lista else 429)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Retry-After", "300")
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
        except (BrokenPipeError, ConnectionResetError):
            pass
        return True

    def _api(self, metodo):
        """Rotas do banco. Devolve True se respondeu."""
        caminho = self.path.split("?", 1)[0]
        if not caminho.startswith("/api/") or caminho.startswith(("/api/youtube", "/api/brasao")):
            return False
        if not lgapi.ativo():
            return False
        camara, modo = camara_do_host(self.headers.get("Host"))
        self._entrada = modo == "entrada"
        self._cookies_extras = None
        if self._entrada:
            ck = SimpleCookie(self.headers.get("Cookie", ""))
            camara = ck["lg_camara"].value if "lg_camara" in ck else ""
            modo = "sistema"
        # O banco (uma conexão SQLite) atende um pedido por vez: o corpo é lido antes e a resposta é
        # enviada depois, fora da trava, para um celular lento não segurar os outros usuários.
        self._bruto = None
        if metodo in ("POST", "PUT"):
            tam = int(self.headers.get("Content-Length", "0") or 0)
            if tam > (41_000_000 if caminho == "/api/assinatura/autos" else 21_000_000):
                return self._json(413, {"ok": False, "erro": "Conteúdo grande demais."})
            self._bruto = self.rfile.read(tam) if tam > 0 else b""
        if caminho.startswith("/api/google/"):
            return self._google(metodo, caminho, camara, modo)
        self._fila = []
        try:
            with lgapi._trava:
                r = self._api_rotas(metodo, caminho, camara, modo)
        finally:
            fila, self._fila = self._fila, None
        for fn, args, kw in fila:
            fn(*args, **kw)
        return r

    def _ir(self, url, cookie=None, extras=None):
        """Redireciona (302). Usado fora da trava do banco."""
        self.send_response(302)
        self.send_header("Location", url)
        self.send_header("Cache-Control", "no-store")
        seguro = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        if cookie:
            self.send_header("Set-Cookie", f"lg_sessao={cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age={lgapi.SESSAO_DIAS * 86400}{seguro}")
        for c in extras or []:
            self.send_header("Set-Cookie", c + seguro)
        self.send_header("Content-Length", "0")
        self.end_headers()
        return True

    def _depois(self, fn, *args):
        """Responde depois de sair da trava do banco (redirecionamento, imagem)."""
        if getattr(self, "_fila", None) is not None:
            self._fila.append((fn, args, {}))
            return True
        return fn(*args)

    def _bytes(self, cod, tipo, corpo):
        self.send_response(cod)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)
        return True

    def _google(self, metodo, caminho, camara, modo):
        """Entrar com Google: /api/google/entrar → Google → /api/google/retorno → /api/google/concluir (na Câmara)."""
        import lggoogle
        q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
        p = lambda k: (q.get(k) or [""])[0]
        proto = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
        aqui = f"{proto}://{self.headers.get('Host')}"
        ip = self._ip()
        if not lggoogle.ligado():
            return self._ir("/painel/?google=erro")
        ck = SimpleCookie(self.headers.get("Cookie", ""))
        token = ck["lg_sessao"].value if "lg_sessao" in ck else ""
        if caminho == "/api/google/entrar" and metodo == "GET":
            modo_g = "vincular" if p("modo") == "vincular" else "entrar"
            with lgapi._trava:
                if self._entrada and modo_g == "entrar":
                    camara = self._camara_valida(p("camara"))
                else:
                    camara = self._camara_valida(camara) if self._entrada else camara
                if not camara:
                    return self._ir("/painel/?google=erro")
                uid = ""
                if modo_g == "vincular":
                    u = lgapi.sessao(token, camara)
                    if not u:
                        return self._ir("/painel/?google=erro")
                    uid = u["id"]
            return self._ir(lggoogle.endereco_google(camara, modo_g, uid, aqui))
        if caminho == "/api/google/retorno" and metodo == "GET":
            st = lggoogle.pegar_estado(p("state"))
            if not st:
                return self._ir("/painel/?google=erro")
            volta = st["volta"]
            if p("error") or not p("code"):
                return self._ir(volta + "/painel/?google=erro")
            try:
                ident = lggoogle.identidade(p("code"))   # fora da trava: fala com o Google pela internet
            except PermissionError:
                return self._ir(volta + "/painel/?google=email")
            except Exception:
                return self._ir(volta + "/painel/?google=erro")
            with lgapi._trava:
                if st["modo"] == "vincular":
                    r = lgapi.google_ligar(st["camara"], st["uid"], ident["sub"], ident["email"], ip)
                    return self._ir(volta + "/painel/?google=" + (r or "ligada"))
                u, erro = lgapi.login_google(st["camara"], ident["sub"], ip)
                if not u:
                    if erro == "naoligada":   # primeira vez: completar o cadastro (fica aguardando liberação)
                        return self._ir(volta + "/painel/?google=completar&t=" + urllib.parse.quote(lggoogle.guardar_pre(st["camara"], ident)))
                    if erro == "pendente":
                        return self._ir(volta + "/painel/?google=pendente")
                    lgapi._falha_ip(ip, st["camara"])
                    return self._ir(volta + "/painel/?google=erro")
                import lgseg
                if lgseg.termos_porta("camara", "camara:" + u["id"]):
                    return self._ir(volta + "/painel/?google=termos")
                cod = lggoogle.codigo_volta(st["camara"], u["id"])
            return self._ir(volta + "/api/google/concluir?c=" + urllib.parse.quote(cod))
        if caminho == "/api/google/concluir" and metodo == "GET":
            c = lggoogle.pegar_codigo(p("c"))
            if not c:
                return self._ir("/painel/?google=erro")
            if not self._entrada and c["camara"] != camara:
                return self._ir("/painel/?google=erro")
            with lgapi._trava:
                u = lgapi._usuario(c["uid"])
                if not u:
                    return self._ir("/painel/?google=erro")
                tok = lgapi.criar_sessao(u)
            extras = [f"lg_camara={c['camara']}; Path=/; HttpOnly; SameSite=Lax; Max-Age={lgapi.SESSAO_DIAS * 86400}"] if self._entrada else []
            return self._ir("/painel/", cookie=tok, extras=extras)
        if caminho == "/api/google/pre" and metodo == "POST":   # dados que o Google mandou, para preencher o cadastro
            pre = lggoogle.ver_pre(self._corpo(5_000).get("t"))
            if not pre or (not self._entrada and pre["camara"] != camara):
                return self._json(404, {"ok": False, "erro": "O tempo para completar o cadastro acabou. Toque em Conta Google de novo."})
            with lgapi._trava:
                info = lgapi.info_cadastro(pre["camara"])
                cn = next((c.get("nome") for c in lgapi.camaras() if c.get("id") == pre["camara"]), "") or pre["camara"]
            return self._json(200, {"ok": True, "camara": pre["camara"], "camaraNome": cn, "nome": pre.get("nome", ""), "email": pre.get("email", ""), **info})
        if caminho == "/api/google/cadastro" and metodo == "POST":
            if self.headers.get("X-LG") != "1":
                return self._json(403, {"ok": False, "erro": "Requisição recusada."})
            corpo = self._corpo(20_000)
            pre = lggoogle.ver_pre(corpo.get("t"))
            if not pre or (not self._entrada and pre["camara"] != camara):
                return self._json(404, {"ok": False, "erro": "O tempo para completar o cadastro acabou. Toque em Conta Google de novo."})
            with lgapi._trava:
                if lgapi.ip_bloqueado(ip, pre["camara"]):
                    return self._json(429, {"ok": False, "erro": "Muitas tentativas a partir desta internet. Tente de novo em 1 hora."})
                erro = lgapi.cadastro_google(pre["camara"], corpo, pre, ip)
                if erro:
                    lgapi._falha_ip(ip, pre["camara"])
                    return self._json(400, {"ok": False, "erro": erro})
            lggoogle.ver_pre(corpo.get("t"), tirar=True)
            return self._json(200, {"ok": True})
        if caminho == "/api/google/desligar" and metodo == "POST":
            if self.headers.get("X-LG") != "1":
                return self._json(403, {"ok": False, "erro": "Requisição recusada."})
            with lgapi._trava:
                camara = self._camara_valida(camara) if self._entrada else camara
                u = lgapi.sessao(token, camara) if camara else None
                if not u:
                    return self._json(401, {"ok": False, "erro": "Entre de novo."})
                lgapi.google_desligar(camara, u, ip)
            return self._json(200, {"ok": True})
        return self._json(404, {"ok": False, "erro": "Não encontrado."})

    def _camara_valida(self, camara):
        i = lgapi.camara_info(camara) if camara else None
        return camara if i and i.get("ativo") else ""

    def _api_rotas(self, metodo, caminho, camara, modo):
        try:
            if self._entrada:
                # entrada única (painel.legislagov.com.br): a pessoa escolhe a Câmara no login
                if metodo != "GET" and self.headers.get("X-LG") != "1":
                    return self._json(403, {"ok": False, "erro": "Requisição recusada."})
                corpo_cam = ""
                if caminho in ("/api/login", "/api/senha/esqueci", "/api/senha/redefinir", "/api/cadastro", "/api/cadastro/info",
                               "/api/cadastro/reenviar", "/api/confirmar-email") and metodo == "POST":
                    d0 = self._corpo(20_000)
                    corpo_cam = str(d0.get("camara") or "")
                    if not self._camara_valida(corpo_cam):
                        return self._json(400, {"ok": False, "erro": "Escolha a sua Câmara."})
                    camara = corpo_cam
                camara = self._camara_valida(camara)
                lista = [{"id": c["id"], "nome": c["nome"], "cidade": c.get("cidade") or "", "uf": c.get("uf") or ""} for c in lgapi.camaras(so_ativas=True)]
                if not camara:
                    if caminho == "/api/inicio" and metodo == "GET":
                        import lggoogle
                        return self._json(200, {"ok": True, "entrada": True, "camaras": lista, "camara": "", "modo": "sistema", "plano": "completo",
                                                "eu": None, "dados": {}, "seq": 0, "ocupados": [], "google": lggoogle.ligado()})
                    if caminho == "/api/logout" and metodo == "POST":
                        return self._json(200, {"ok": True}, cookie="")
                    return self._json(401, {"ok": False, "erro": "Escolha a sua Câmara e entre de novo."})
                if corpo_cam:
                    self._cookies_extras = [f"lg_camara={camara}; Path=/; HttpOnly; SameSite=Lax; Max-Age={lgapi.SESSAO_DIAS * 86400}"]
                self._entrada_lista = lista
            lgapi.semear(camara)
            ck = SimpleCookie(self.headers.get("Cookie", ""))
            token = ck["lg_sessao"].value if "lg_sessao" in ck else ""
            u = lgapi.sessao(token, camara)
            # ofício eletrônico: link e imagem de rastreio (abertos pelo programa de e-mail) e eventos da Amazon SES (SNS)
            if caminho.startswith("/api/oficio/") and caminho != "/api/oficio/enviar" and caminho != "/api/oficio/lista":
                import lgoficio
                m_of = re.fullmatch(r"/api/oficio/(v|p)/([\w-]{8,40})(\.gif)?", caminho)
                if m_of and metodo == "GET":
                    if m_of.group(1) == "p":
                        try:
                            lgoficio.abriu(lgapi._cam(camara), m_of.group(2), self.headers.get("User-Agent", ""))
                        except Exception:
                            pass
                        return self._depois(self._bytes, 200, "image/gif", lgoficio.PIXEL)
                    try:
                        destino = lgoficio.clicou(lgapi._cam(camara), m_of.group(2))
                    except Exception:
                        destino = None
                    return self._depois(self._ir, destino or "/")
                if caminho == "/api/oficio/eventos" and metodo == "POST":
                    try:
                        msg = json.loads((self._bruto or b"{}").decode("utf-8"))
                        abrir = lambda cid: lgapi._cam(cid) if lgapi.camara_info(cid) else None
                        lgoficio.sns_evento(abrir, msg)
                    except Exception as e:
                        print("evento SES recusado:", repr(e)[:200], flush=True)
                    return self._json(200, {"ok": True})
            # gravações exigem o cabeçalho X-LG (bloqueia envio disfarçado vindo de outro site)
            if metodo != "GET" and self.headers.get("X-LG") != "1":
                return self._json(403, {"ok": False, "erro": "Requisição recusada."})
            # senha provisória: até criar a própria senha, a pessoa não grava nada
            if u and u.get("trocarSenha") and u.get("perfil") != "admin" and metodo != "GET" and caminho not in ("/api/senha", "/api/logout", "/api/meu-email", "/api/login"):
                return self._json(403, {"ok": False, "erro": "Crie a sua senha antes de continuar.", "trocarSenha": True})
            ip = self._ip()
            if caminho == "/api/inicio" and metodo == "GET":
                if "publico=1" in self.path:
                    u = None
                dados, seq = lgapi.carregar(camara, u)
                eu = {k: v for k, v in u.items() if k != "senha"} if u else None
                ci = lgapi.camara_info(camara) or {}
                extra = {"entrada": True, "camaras": self._entrada_lista} if self._entrada else {}
                return self._json(200, {"ok": True, "camara": camara, "modo": modo, "plano": plano_da_camara(camara), "eu": eu, "dados": dados, "seq": seq,
                                        "ocupados": lgapi.cargos_ocupados(camara), "camaraNome": ci.get("nome") or "", "cidade": ci.get("cidade") or "",
                                        "uf": ci.get("uf") or "", "site": site_da_camara(camara), "siteExterno": bool(ci.get("site_externo")), "google": __import__("lggoogle").ligado(), **extra})
            if caminho == "/api/cargos" and metodo == "GET":
                return self._json(200, {"ok": True, "ocupados": lgapi.cargos_ocupados(camara)})
            if caminho == "/api/login" and metodo == "POST":
                d = self._corpo(20_000)
                import lgacesso, lgseg
                sk = {**d, "usuario": f"{camara}/{d.get('usuario') or ''}"}
                with lgapi._trava:
                    pc = lgseg.portao("camara", sk, ip)
                if pc:
                    return self._json(*pc)
                usr, erro = lgapi.login(camara, d.get("usuario", ""), d.get("senha", ""), ip)
                if not usr:
                    with lgapi._trava:
                        cod, r = lgseg.depois("camara", sk, ip, 401, {"ok": False, "erro": erro})
                    return self._json(cod, r)
                with lgapi._trava:
                    lgseg.depois("camara", sk, ip, 200, {})
                    em = lgacesso.email_porta(lgapi._db(), "camara", "camara:" + usr["id"], usr.get("nome") or usr["usuario"], d.get("codigo"))
                    if not em and str(d.get("usuario", "")).strip().lower() not in lgacesso.MASTERS:
                        em = lgseg.termos_porta("camara", "camara:" + usr["id"], d.get("aceite"), ip, self.headers.get("User-Agent", ""),
                                                f"{usr.get('nome') or usr['usuario']} · {camara}")
                if em:
                    return self._json(em[0], em[1])
                return self._json(200, {"ok": True, "id": usr["id"], "provisoria": usr.get("perfil") != "admin" and (bool(usr.get("trocarSenha")) or str(d.get("senha", "")) in ("123456", "admin123"))},
                                  cookie=lgapi.criar_sessao(usr))
            if caminho == "/api/logout" and metodo == "POST":
                lgapi.encerrar(token, camara)
                if self._entrada:
                    self._cookies_extras = ["lg_camara=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"]
                return self._json(200, {"ok": True}, cookie="")
            if caminho == "/api/cadastro" and metodo == "POST":
                proto = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
                if lgapi.ip_bloqueado(ip, camara):
                    return self._json(429, {"ok": False, "erro": "Muitas tentativas a partir desta internet. Tente de novo em 1 hora."})
                erro = lgapi.cadastro(camara, self._corpo(20_000), ip, f"{proto}://{self.headers.get('Host')}", ("&c=" + camara) if self._entrada else "")
                if erro:
                    lgapi._falha_ip(ip, camara)
                import lgenvio
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "email": lgenvio.configurado()})
            if caminho == "/api/cadastro/info" and metodo == "POST":   # entrada única: cargos ocupados e vereadores sem usuário
                return self._json(200, {"ok": True, **lgapi.info_cadastro(camara)})
            if caminho == "/api/cadastro/reenviar" and metodo == "POST":
                proto = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
                lgapi.reenviar_confirmacao(camara, str(self._corpo(5_000).get("usuario") or "")[:60], f"{proto}://{self.headers.get('Host')}", ip,
                                           ("&c=" + camara) if self._entrada else "")
                return self._json(200, {"ok": True})
            if caminho == "/api/confirmar-email" and metodo == "POST":
                erro, nome = lgapi.confirmar_email(camara, self._corpo(5_000).get("token"), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "nome": nome})
            if caminho.startswith("/api/arquivo/") and metodo == "GET":
                achado = lgapi.ler_arquivo(camara, caminho[len("/api/arquivo/"):], u)
                if not achado:
                    return self._json(404 if u else 401, {"ok": False, "erro": "Arquivo não encontrado ou sem permissão."})
                return self._arquivo(*achado, publico=not u)
            if caminho == "/api/senha/esqueci" and metodo == "POST":
                d = self._corpo(5_000)
                proto = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
                lgapi.pedir_redefinicao(camara, str(d.get("usuario", ""))[:60], f"{proto}://{self.headers.get('Host')}", ip,
                                        sufixo=("&c=" + camara) if self._entrada else "")
                import lgenvio
                return self._json(200, {"ok": True, "email": lgenvio.configurado()})
            if caminho == "/api/senha/redefinir" and metodo == "POST":
                d = self._corpo(5_000)
                erro = lgapi.redefinir_com_link(camara, d.get("token"), d.get("nova"), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro})
            if caminho == "/api/publico/enviar" and metodo == "POST":
                d = self._corpo(300_000)
                erro = lgapi.envio_publico(camara, str(d.get("chave", "")), d.get("itens"), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro})
            if caminho == "/api/publico/aovivo" and metodo == "GET":   # site: há transmissão própria no ar?
                import lgaovivo
                st = lgaovivo.situacao(lgapi._cam(camara), camara) if lgaovivo.ligado() else {"ligado": False}
                return self._json(200, {"ok": True, "aoVivo": bool(st.get("aoVivo")), "player": st.get("player", "") if st.get("aoVivo") else ""})
            if caminho == "/api/publico/visita" and metodo == "POST":   # estatística de acesso do site (sem IP guardado)
                d = self._corpo(2_000)
                try:
                    lgapi.visita(camara, d.get("pagina", ""), ip, self.headers.get("User-Agent", ""))
                except Exception:
                    pass
                return self._json(200, {"ok": True})
            if caminho == "/api/ouvidoria/minhas" and metodo == "POST":   # cidadão acompanha pelo CPF e e-mail (os dois precisam bater)
                d = self._corpo(2_000)
                erro, lista = lgapi.ouvidoria_minhas(camara, d.get("cpf", ""), d.get("email", ""), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "protocolos": lista})
            if caminho == "/api/assinatura/conferir" and metodo in ("GET", "POST"):   # página pública: manifesto das assinaturas do documento
                import lgassina
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                h = (self._corpo(200).get("hash") if metodo == "POST" else (q.get("h") or [""])[0]) or ""
                with lgapi._trava:
                    st, corpo = lgassina.conferir(lgapi._cam(camara), camara, (q.get("c") or [""])[0], str(h).lower() or None)
                return self._json(st, corpo)
            if caminho == "/api/protocolo/conferir" and metodo == "GET":   # página pública de conferência do recibo
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                st, corpo = lgapi.conferir_protocolo(camara, (q.get("c") or [""])[0], ip)
                return self._json(st, corpo)
            if not u:
                return self._json(401, {"ok": False, "erro": "Sua sessão terminou. Entre de novo."})
            if caminho == "/api/protocolo/codigo" and metodo == "GET":   # código de conferência para o recibo
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                cod = lgapi.codigo_do_protocolo(camara, (q.get("id") or [""])[0])
                if not cod:
                    return self._json(404, {"ok": False, "erro": "Este protocolo ainda não chegou ao servidor."})
                return self._json(200, {"ok": True, "codigo": cod})
            if caminho == "/api/senha" and metodo == "POST":
                d = self._corpo(20_000)
                erro = lgapi.trocar_senha(u, d.get("atual", ""), d.get("nova", ""))
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro}, cookie=None if erro else "")
            if caminho.startswith("/api/assinatura/"):   # assinatura feita pelo próprio sistema (lgassina.py)
                import lgassina
                con = lgapi._cam(camara)
                nome_cam = (lgapi.camara_info(camara) or {}).get("nome") or ""
                if caminho == "/api/assinatura/pin" and metodo == "GET":
                    return self._json(200, {"ok": True, "pronto": lgassina.PRONTO, **(lgassina.pin_situacao(con, camara, u) if lgassina.PRONTO else {"temPin": False})})
                if not lgassina.PRONTO:
                    return self._json(501, {"ok": False, "erro": "A assinatura pelo sistema precisa das bibliotecas cryptography e pypdf no servidor."})
                if caminho == "/api/assinatura/pin" and metodo == "POST":
                    d = self._corpo(2_000)
                    with lgapi._trava:
                        erro = lgassina.pin_definir(con, camara, u, nome_cam, lgapi._segredo_protocolo(), d.get("atual"), d.get("novo"), ip)
                        if not erro:
                            lgapi.registrar(camara, u.get("usuario", ""), "PIN de assinatura definido", "", ip)
                    return self._json(400 if erro else 200, {"ok": not erro, "erro": erro})
                if caminho == "/api/assinatura/assinar" and metodo == "POST":
                    d = self._corpo(18_000_000)
                    erro, r = lgassina.assinar(con, camara, u, nome_cam, lgapi._segredo_protocolo(), d, ip)
                    d.clear()
                    if not erro:
                        lgapi.registrar(camara, u.get("usuario", ""), "Documento assinado pelo sistema", f"{r['codigo']} · {r['modo']}", ip)
                    return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, **(r or {})})
                if caminho == "/api/assinatura/arquivo" and metodo == "POST":
                    d = self._corpo(18_000_000)
                    erro, r = lgassina.assinar_arquivo(con, camara, u, nome_cam, lgapi._segredo_protocolo(), d, ip)
                    d.clear()
                    if not erro:
                        lgapi.registrar(camara, u.get("usuario", ""), "Anexo assinado pelo sistema", r["hash"][:16], ip)
                    return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, **(r or {})})
                if caminho == "/api/assinatura/autos" and metodo == "POST":   # íntegra da matéria com folhas numeradas
                    d = self._corpo(40_000_000)
                    arqs = []
                    for x in (d.get("arquivos") or [])[:60]:
                        try:
                            arqs.append((str(x.get("nome") or "arquivo")[:120], base64.b64decode(str(x.get("b64") or ""))))
                        except Exception:
                            pass
                    if not arqs:
                        return self._json(400, {"ok": False, "erro": "Escolha ao menos um documento."})
                    pdf, avisos = lgassina.autos(arqs, str(d.get("titulo") or "Autos")[:80])
                    return self._json(200, {"ok": True, "pdf": base64.b64encode(pdf).decode(), "avisos": avisos, "paginas": pdf.count(b"/Type /Page") - pdf.count(b"/Type /Pages")})
                if caminho == "/api/assinatura/registrar" and metodo == "POST":
                    d = self._corpo(5_000)
                    erro = lgassina.registrar_externa(con, camara, u, d, ip)
                    return self._json(400 if erro else 200, {"ok": not erro, "erro": erro})
            if caminho == "/api/plenario/voto-secreto" and metodo == "POST":
                erro, valor = lgapi.voto_secreto(camara, u, self._corpo(2_000))
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "valor": valor})
            if caminho == "/api/conferir-senha" and metodo == "POST":   # tela bloqueada por inatividade
                d = self._corpo(2_000)
                with lgapi._trava:
                    ok, erro, sair = lgapi.conferir_senha_sessao(camara, u, d.get("senha", ""), token, ip)
                return self._json(200 if ok else 401, {"ok": ok, "erro": erro, "sair": sair})
            if caminho == "/api/meu-ip" and metodo == "GET":
                return self._json(200, {"ok": True, "ip": ip})
            if caminho == "/api/meu-email" and metodo == "POST":
                d = self._corpo(2_000)
                em = str(d.get("email", "")).strip().lower()[:120]
                if em and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", em):
                    return self._json(400, {"ok": False, "erro": "Confira o e-mail."})
                lgapi._gravar_dados_usuario(u["id"], lambda x: x.__setitem__("email", em) if em else x.pop("email", None))
                lgapi._marcar_usuarios(camara)
                lgapi.registrar(camara, u["usuario"], "E-mail de recuperação atualizado", em.split("@")[-1] if em else "removido", ip)
                return self._json(200, {"ok": True})
            if caminho == "/api/minha-conta" and metodo == "POST":
                erro, mudou = lgapi.minha_conta(camara, u, self._corpo(400_000), ip)
                eu = lgapi._usuario(u["id"]) or {}
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "mudou": mudou, "eu": {k: v for k, v in eu.items() if k != "senha"}})
            if caminho == "/api/meu-historico" and metodo == "POST":
                return self._json(200, {"ok": True, "itens": lgapi.meu_historico(camara, u["usuario"])})
            if caminho == "/api/usuario/senha" and metodo == "POST":
                d = self._corpo(5_000)
                erro = lgapi.nova_senha_pelo_admin(camara, u, str(d.get("id", "")), d.get("senha"))
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro})
            if caminho == "/api/arquivo" and metodo == "POST":
                if not lgapi.Quem(camara, u).edita_algo:
                    return self._json(403, {"ok": False, "erro": "Sem permissão para enviar arquivos."})
                d = self._corpo(21_000_000)
                try:
                    bruto = base64.b64decode(str(d.get("b64", "")), validate=False)
                except Exception:
                    return self._json(400, {"ok": False, "erro": "Arquivo inválido."})
                if not bruto:
                    return self._json(400, {"ok": False, "erro": "Arquivo vazio."})
                with lgapi._trava:
                    url = lgapi.salvar_arquivo(camara, str(d.get("tipo", ""))[:80], bruto, lgapi._eh_publico(str(d.get("chave", ""))), u["usuario"],
                                               d.get("acesso") if isinstance(d.get("acesso"), dict) else None)
                return self._json(200, {"ok": True, "url": url})
            if caminho == "/api/protocolo/numero" and metodo == "POST":
                if not lgapi.pode_gravar(lgapi.CHAVE_PROTOCOLO, u):
                    return self._json(403, {"ok": False, "erro": "Sem permissão para protocolar."})
                d = self._corpo(5_000)
                try:
                    n = lgapi.proximo_protocolo(camara, d.get("tipo"), d.get("ano"), d.get("manual") or None)
                except ValueError as e:
                    return self._json(409, {"ok": False, "erro": str(e)})
                lgapi.registrar(camara, u["usuario"], "Número de protocolo", f"{d.get('tipo')} {n:04d}/{d.get('ano')}", self._ip())
                return self._json(200, {"ok": True, "numero": n})
            if caminho == "/api/auditoria" and metodo == "POST":
                # registro de auditoria das telas: qualquer pessoa com sessão acrescenta eventos dela mesma (11/12/2026)
                d = self._corpo(200_000)
                try:
                    aceitos, repetidos, recusados = lgapi.auditoria_registrar(camara, u, d.get("eventos"), self._ip(), ignorar_ids=())
                except Exception:
                    return self._json(500, {"ok": False, "erro": "Não foi possível gravar o registro de auditoria."})
                return self._json(200 if not recusados else 422, {"ok": not recusados, "aceitos": aceitos, "repetidos": repetidos, "recusados": recusados})
            if caminho in ("/api/oficio/enviar", "/api/oficio/lista"):   # ofício eletrônico com rastreio (desligado até LG_OFICIO_EMAIL=1)
                import lgoficio
                qm = lgapi.Quem(camara, u)
                if not (qm.adm or qm.edita("legislativo")):
                    return self._json(403, {"ok": False, "erro": "Só a Secretaria envia e acompanha ofícios."})
                if caminho.endswith("lista"):
                    ref = (urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "").get("ref") or [""])[0]
                    return self._json(200, {"ok": True, "ligado": lgoficio.ligado(), "aviso": "" if lgoficio.ligado() else lgoficio.motivo_desligado(), "envios": lgoficio.listar(lgapi._cam(camara), camara, ref[:80])})
                if metodo != "POST":
                    return self._json(405, {"ok": False, "erro": "Use POST."})
                if not lgoficio.ligado():
                    return self._json(501, {"ok": False, "erro": lgoficio.motivo_desligado()})
                proto = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
                base = f"{proto}://{self.headers.get('Host', '')}"
                nome_cam = (lgapi.camara_info(camara) or {}).get("nome") or "Câmara Municipal"
                erro, env = lgoficio.enviar(lgapi._cam(camara), camara, nome_cam, u, self._corpo(60_000), base)
                if not erro:
                    lgapi.registrar(camara, u.get("usuario", ""), "Ofício enviado por e-mail", ", ".join(x["para"] for x in env), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, "envios": env or []})
            if caminho == "/api/aovivo" and metodo in ("GET", "POST"):   # transmissão própria (Amazon IVS), desligada até LG_IVS=1
                import lgaovivo
                qm = lgapi.Quem(camara, u)
                if not (qm.adm or qm.edita("site")):
                    return self._json(403, {"ok": False, "erro": "Só o administrador e quem cuida do site."})
                c_av = lgapi._cam(camara)
                if metodo == "GET":
                    k = lgaovivo.canal(c_av, camara) if lgaovivo.ligado() else None
                    return self._json(200, {"ok": True, **lgaovivo.situacao(c_av, camara), "aviso": "" if lgaovivo.ligado() else lgaovivo.motivo_desligado(),
                                            "envio": f"rtmps://{k['ingest']}:443/app/" if k else ""})
                if not qm.adm:
                    return self._json(403, {"ok": False, "erro": "Só o administrador cria o canal e vê a chave."})
                acao = self._corpo(2_000).get("acao")
                if acao == "criar":
                    erro, r = lgaovivo.criar(c_av, camara, u.get("usuario", ""))
                elif acao == "chave":
                    erro, r = lgaovivo.ver_chave(c_av, camara)
                elif acao == "encerrar":
                    erro, r = lgaovivo.encerrar(c_av, camara), None
                else:
                    erro, r = "Ação inválida.", None
                if not erro:
                    lgapi.registrar(camara, u.get("usuario", ""), "Transmissão própria", {"criar": "Criou o canal", "chave": "Viu a chave de transmissão", "encerrar": "Encerrou a transmissão"}.get(acao, ""), ip)
                return self._json(400 if erro else 200, {"ok": not erro, "erro": erro, **(r or {})})
            if caminho == "/api/site/estatisticas" and metodo == "GET":
                qm = lgapi.Quem(camara, u)
                if not (qm.adm or qm.edita("site", "transparencia")):
                    return self._json(403, {"ok": False, "erro": "Só quem cuida do site vê as estatísticas de acesso."})
                q = {k: (v[0] if v else "") for k, v in urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "").items()}
                return self._json(200, {"ok": True, **lgapi.visitas_resumo(camara, q.get("de", "")[:10], q.get("ate", "")[:10])})
            if caminho in ("/api/auditoria/alteracoes", "/api/auditoria/consulta") and metodo == "GET":   # trilha para o administrador da Câmara
                if lgapi.pode_ler(camara, lgapi.AUDITORIA, u) is not True:   # mesma regra do registro de ações (02/12/2026): só o master da GR
                    return self._json(403, {"ok": False, "erro": "Só a GR Software consulta a trilha de auditoria."})
                q = {k: (v[0] if v else "") for k, v in urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "").items()}
                if caminho.endswith("alteracoes"):
                    itens = lgapi.auditoria_alteracoes(camara, q.get("de", ""), q.get("ate", ""), q.get("por", ""), q.get("chave", ""))
                else:
                    itens = lgapi.auditoria_consulta(camara, q.get("de", ""), q.get("ate", ""), q.get("por", ""), q.get("acao", ""), q.get("ip", ""))
                lgapi.registrar(camara, u.get("usuario", ""), "Consultou a trilha de auditoria", caminho.rsplit("/", 1)[1], ip)
                return self._json(200, {"ok": True, "itens": itens})
            if caminho == "/api/auditoria" and metodo == "GET":
                if lgapi.pode_ler(camara, lgapi.AUDITORIA, u) is not True:
                    return self._json(403, {"ok": False, "erro": "Só a GR Software lê o registro de auditoria."})
                total, quebra = lgapi.auditoria_conferir(camara)
                return self._json(200, {"ok": True, "itens": json.loads(lgapi.auditoria_para_master(camara)[0]), "total": total, "integro": quebra is None})
            if caminho == "/api/mudancas" and metodo == "GET":
                desde = int((re.search(r"desde=(\d+)", self.path) or [0, "0"])[1])
                dados, seq = lgapi.mudancas(camara, desde, u)
                return self._json(200, {"ok": True, "dados": dados, "seq": seq})
            if caminho.startswith("/api/dados/"):
                chave = urllib.parse.unquote(caminho[len("/api/dados/"):])
                if not re.fullmatch(r"[\w.\-]{1,120}", chave) or not lgapi.pode_gravar(chave, u):
                    return self._json(403, {"ok": False, "erro": "Sem permissão para esta informação."})
                if metodo == "DELETE":
                    ok, motivo = lgapi.pode_gravar_valor(camara, chave, u, None)
                    if not ok:
                        lgapi.registrar(camara, u["usuario"], "Gravação recusada", f"{chave}: {motivo}", self._ip())
                        return self._json(403, {"ok": False, "erro": "Sem permissão: " + motivo})
                    lgapi.remover(camara, chave, u["usuario"])
                    return self._json(200, {"ok": True})
                if metodo == "PUT":
                    d = self._corpo(21_000_000)
                    valor = d.get("valor")
                    if not isinstance(valor, str):
                        return self._json(400, {"ok": False, "erro": "Valor inválido."})
                    if chave == lgapi.CHAVE_USUARIOS:
                        with lgapi._trava:
                            lgapi.gravar_usuarios(camara, json.loads(valor), u)
                        return self._json(200, {"ok": True, "versao": 0, "valor": json.dumps(lgapi.usuarios(camara), ensure_ascii=False)})
                    if chave == lgapi.AUDITORIA:
                        # telas antigas ainda mandam a lista inteira: só os eventos novos desta sessão viram linhas da
                        # tabela de auditoria (autoria e hora do servidor); a informação antiga não é regravada (11/12/2026)
                        try:
                            lista = json.loads(valor)
                        except Exception:
                            lista = None
                        if not isinstance(lista, list):
                            lgapi.registrar(camara, u["usuario"], "Auditoria recusada", "registro antigo com valor inválido", self._ip())
                            return self._json(400, {"ok": False, "erro": "Registro inválido."})
                        try:
                            lgapi.auditoria_registrar(camara, u, [x for x in lista if isinstance(x, dict)][:lgapi.AUD_MAX_LOTE], self._ip(),
                                                      ignorar_ids=lgapi.auditoria_ids_antigos(camara))
                        except Exception:
                            return self._json(500, {"ok": False, "erro": "Não foi possível gravar o registro de auditoria."})
                        resp = {"ok": True}
                        if lgapi.pode_ler(camara, chave, u) is True:   # só o master recebe o registro
                            valor_m, versao_m = lgapi.auditoria_para_master(camara)
                            resp.update({"versao": versao_m, "valor": valor_m})
                        return self._json(200, resp)
                    with lgapi._trava:
                        # versão antiga: primeiro junta (409); só depois confere a permissão sobre o que mudou
                        r0 = lgapi._cam(camara).execute("SELECT valor, versao FROM dados WHERE camara=? AND chave=?", (camara, chave)).fetchone()
                        if r0 and d.get("versao") is not None and int(d.get("versao")) != r0["versao"]:
                            return self._json(409, {"ok": False, "valor": r0["valor"], "versao": r0["versao"]})
                        pode, motivo = lgapi.pode_gravar_valor(camara, chave, u, valor)
                        if not pode:
                            lgapi.registrar(camara, u["usuario"], "Gravação recusada", f"{chave}: {motivo}", self._ip())
                            return self._json(403, {"ok": False, "erro": "Sem permissão: " + motivo, "valor": r0["valor"] if r0 else None, "versao": r0["versao"] if r0 else None})
                        enviado = valor
                        if lgapi.eh_chave_protocolo(chave):   # hora e usuário do servidor nos protocolos novos
                            valor = lgapi.carimbar_protocolo(r0["valor"] if r0 else None, valor, u)
                        ok, atual, versao = lgapi.gravar(camara, chave, valor, d.get("versao"), u["usuario"])
                    if not ok:
                        return self._json(409, {"ok": False, "valor": atual, "versao": versao})
                    if chave == lgapi.SUPORTE:   # 31/12/2026: chamado novo ou mensagem nova avisa a GR por e-mail (se configurado)
                        lgapi.suporte_avisar(camara, r0["valor"] if r0 else None, atual, u)
                    resp = {"ok": True, "versao": versao}
                    if atual != enviado:
                        resp["valor"] = atual   # arquivos embutidos viraram endereços
                    return self._json(200, resp)
            return self._json(404, {"ok": False, "erro": "Rota não encontrada."})
        except Exception as erro:
            print("api:", caminho, repr(erro), flush=True)
            return self._json(400, {"ok": False, "erro": "Não foi possível concluir: " + str(erro)[:160]})

    def do_PUT(self):
        if self._barrado():
            return
        if not self._api("PUT"):
            self.send_error(404)

    def do_DELETE(self):
        if self._barrado():
            return
        if not self._api("DELETE"):
            self.send_error(404)

    def do_GET(self):
        if self._barrado():
            return
        if os.environ.get("LG_HOMOLOG") == "1" and self.path.split("?")[0] == "/_homolog/versao":   # 24/12/2026: só na homologação
            return self._json(200, versao_homolog())
        if self._comercio_homolog():
            return
        if self._loja_dominio("GET"):
            return
        if lgwhats.rota(self, "GET", camara_do_host):
            return
        if lgrural.rota(self, "GET"):
            return
        if lgclinica.rota(self, "GET"):
            return
        if lgemail.rota(self, "GET"):
            return
        if lgcentral.rota(self, "GET"):
            return
        if self._api("GET"):
            return
        caminho = self.path.split("?", 1)[0].split("#", 1)[0]
        # tela de login da GR (banner, estilo e selo), igual em todos os endereços e sistemas: /_gr/...
        if caminho.startswith("/_gr/"):
            nome_g = caminho[len("/_gr/"):]
            if not re.fullmatch(r"[\w\-]+\.(css|js|webp|png|svg|woff)", nome_g):
                self.send_error(404)
                return
            self.directory = os.path.join(PASTA, "assets", "gr")
            self._gr_comum = True   # peças da tela de login: os sistemas fora deste servidor (GR Comércio) também carregam
            self.path = "/" + nome_g + ("?" + self.path.split("?", 1)[1] if "?" in self.path else "")
            super().do_GET()
            return
        # entrada única do painel (painel.legislagov.com.br): a raiz leva direto para o login
        if camara_do_host(self.headers.get("Host"))[1] == "entrada" and caminho in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/painel/")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        # Apps (LegislaGov Rural, Painel de e-mails): endereço próprio (modo rural/email) ou /rural/, /email/ no endereço de testes
        camara_r, modo_r = camara_do_host(self.headers.get("Host"))
        # site próprio de um cliente do GR Comércio (29/12/2026): dominios.txt "<domínio>  <pasta>  lojasite" abre apps/gr/<pasta>/
        if modo_r == "lojasite":
            if ".." in caminho or not re.fullmatch(r"[a-z0-9-]{2,40}", camara_r or ""):
                self.send_error(404)
                return
            self.directory = os.path.join(PASTA, "apps", "gr", camara_r)
            super().do_GET()
            return
        partes_r = [p for p in caminho.split("/") if p]
        if modo_r in ("rural", "email", "central", "gr", "clinica") or (camara_r == "teste" and partes_r and partes_r[0] in ("rural", "email", "central", "gr", "clinica")):
            if ".." in caminho:
                self.send_error(404)
                return
            if caminho in ("/rural", "/email", "/central", "/gr", "/clinica"):
                self.send_response(301)
                self.send_header("Location", caminho + "/")
                self.end_headers()
                return
            self.directory = os.path.join(PASTA, "apps", modo_r) if modo_r in ("rural", "email", "central", "gr", "clinica") else os.path.join(PASTA, "apps")
            super().do_GET()
            return
        # site LegislaGov (legislagov.com.br): pasta portfolio. Área do cliente e Atendimento WhatsApp
        # também abrem no endereço de testes, para testar antes de o domínio principal apontar para cá.
        camara_h, modo_h = camara_do_host(self.headers.get("Host"))
        partes_h = [p for p in caminho.split("/") if p]
        # o Atendimento WhatsApp (/atendimento/) abre no endereço de qualquer Câmara, com os logins dela
        if modo_h == "portfolio" or (camara_h == "teste" and partes_h and partes_h[0] in ("cliente", "atendimento")) \
                or (partes_h and partes_h[0] == "atendimento" and lgapi.ativo()):
            if ".." in caminho or (partes_h and partes_h[-1] in ("README.md", "robots.txt") and modo_h != "portfolio"):
                self.send_error(404)
                return
            # legislagov.com.br (e www) leva para o site da GR Software (24/11). As Câmaras entram pela área
            # restrita /cliente/, que é o menu "LegislaGov" do site da GR. /cliente/ e /atendimento/ continuam aqui.
            if modo_h == "portfolio" and caminho in ("/", "/index.html"):
                self.send_response(302)
                self.send_header("Location", "https://grsoftware.com.br/")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if modo_h == "portfolio" and caminho in ("/sobre.html", "/planos.html", "/produtos.html", "/solucoes.html", "/clientes.html", "/seguranca.html"):
                self.send_response(301)
                self.send_header("Location", "https://grsoftware.com.br/")
                self.end_headers()
                return
            if caminho in ("/cliente", "/atendimento"):
                self.send_response(301)
                self.send_header("Location", caminho + "/")
                self.end_headers()
                return
            self.directory = os.path.join(PASTA, "portfolio")
            super().do_GET()
            return
        if lgapi.ativo() and caminho in ("/", "/index.html") and camara_do_host(self.headers.get("Host"))[1] == "sistema":
            self.send_response(302)
            self.send_header("Location", "/painel/")
            self.end_headers()
            return
        nome = caminho.rsplit("/", 1)[-1]
        partes = [p for p in caminho.split("/") if p]
        # não expõe arquivos internos nem as ferramentas locais (.bat / .py)
        if nome in BLOQUEADOS or nome.endswith((".bat", ".py")) or (partes and partes[0] in {"ferramentas", ".git", "portfolio", "dados_servidor", "apps"}):
            self.send_error(404)
            return
        if caminho == "/healthz":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"ok")
            return
        if caminho == "/healthz/copia":   # situação da cópia fora do servidor (sem dados da Câmara)
            try:
                with open(os.path.join(PASTA_DADOS, "copias", "externa.json"), "rb") as fh:
                    corpo = fh.read()
            except OSError:
                corpo = '{"ok": false, "erro": {"mensagem": "ainda sem cópia externa"}}'.encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corpo)
            return
        if caminho == "/api/youtube":
            with _yt_trava:
                corpo = json.dumps({**_yt, "ia": bool(IA_CHAVE)}, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
            return
        if caminho == "/api/brasao.jpg":
            # o brasão oficial vem do site antigo; servido daqui (mesma origem) para o site recortar o fundo branco
            corpo = _brasao()
            if not corpo:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(corpo)))
            self.send_header("Cache-Control", "public, max-age=604800")
            self.end_headers()
            self.wfile.write(corpo)
            return
        # conteúdo importado do site antigo e do SISCAM (gerado no servidor) tem preferência
        if CONTEUDO and caminho.startswith("/assets/") and ".." not in caminho:
            alt = os.path.join(CONTEUDO, caminho.lstrip("/"))
            if os.path.isfile(alt):
                self.directory = CONTEUDO
        if caminho == "/painel":
            self.send_response(301)
            self.send_header("Location", "/painel/")
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        if self._barrado():
            return
        if self._comercio_homolog():
            return
        if self._loja_dominio("POST"):
            return
        if lgwhats.rota(self, "POST", camara_do_host):
            return
        if lgclinica.rota(self, "POST"):
            return
        if lgrural.rota(self, "POST"):
            return
        if lgemail.rota(self, "POST"):
            return
        if lgcentral.rota(self, "POST"):
            return
        if self._api("POST"):
            return
        caminho = self.path.split("?", 1)[0]
        if caminho != "/api/youtube/transcricao":
            self.send_error(404)
            return
        def responder(cod, dados):
            corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
            self.send_response(cod)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)
        try:
            tam = int(self.headers.get("Content-Length", "0"))
            if tam <= 0 or tam > 2_500_000:
                return responder(413, {"ok": False, "erro": "Arquivo vazio ou grande demais (máximo 2,5 MB)."})
            dados = json.loads(self.rfile.read(tam).decode("utf-8"))
            vid = str(dados.get("id", ""))
            if not any(v["id"] == vid for v in _yt["videos"]):
                return responder(404, {"ok": False, "erro": "Vídeo não encontrado no canal."})
            if not IA_CHAVE:
                return responder(503, {"ok": False, "erro": "A inteligência artificial ainda não foi ativada no servidor."})
            agora = time.time()
            hist = [t for t in _ia_pedidos.get(vid, []) if agora - t < 86400]
            if len(hist) >= 3:
                return responder(429, {"ok": False, "erro": "Limite de 3 envios por vídeo por dia."})
            texto = _texto_de_legenda(str(dados.get("texto", "")))
            if len(texto) < 200:
                return responder(400, {"ok": False, "erro": "Não encontrei falas no arquivo enviado."})
            _ia_pedidos[vid] = hist + [agora]
            _gravar_fala(vid, status="processando", fonte="legenda enviada pela Câmara", tentativa=agora)
            threading.Thread(target=resumir_video, args=(vid, texto, "legenda enviada pela Câmara"), daemon=True).start()
            return responder(202, {"ok": True})
        except Exception as erro:
            return responder(400, {"ok": False, "erro": str(erro)[:200]})

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


if __name__ == "__main__":
    iniciar_youtube()
    lgmonitor.iniciar()          # monitoramento dos sistemas (Central > Administração)
    import lgassin
    lgassin.iniciar()            # assinaturas do Restaurante/Açougue: avisos e corte no vencimento
    ThreadingHTTPServer.request_queue_size = 128   # muitos abrindo ao mesmo tempo (o padrão é 5)
    ThreadingHTTPServer.daemon_threads = True
    servidor = ThreadingHTTPServer(("0.0.0.0", PORTA), partial(Handler, directory=PASTA))
    print(f"Câmara de Neves Paulista no ar na porta {PORTA}", flush=True)
    servidor.serve_forever()
