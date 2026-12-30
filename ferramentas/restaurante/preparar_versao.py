#!/usr/bin/env python3
"""Prepara (NÃO publica) uma versão nova do site do caixa do GR Comércio / Restaurante / Açougue (24/12/2026).

O que faz, só no repositório:
  1. sobe a versão (meta lg-versao do index.html e cache do sw.js: lg-vN → lg-vN+1);
  2. copia o index.html para garcom, acougue e novo (os quatro são iguais) e gera a barbearia
     (mesmo arquivo com o ícone e o título da barbearia, as 3 linhas do topo);
  3. confere as dependências externas (/_gr/ da GR Software, fontes, imagens) e se existem no repositório;
  4. grava ferramentas/restaurante/versoes/<versão>.json com nome, tamanho e SHA-256 de cada arquivo,
     que é a lista do que vai para o depósito e o que será conferido depois de publicar.

Publicar continua sendo o passo do LEIA-ME (restaurante.versao → depósito → bucket do CloudFront →
invalidação), só com autorização do Ricardo. Uso:  python3 preparar_versao.py [--conferir]
"""
import hashlib, json, os, re, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(AQUI, "site")
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
COPIAS = ["garcom", "acougue", "novo"]
BARBEARIA = [('<link rel="icon" type="image/png" sizes="192x192" href="/favicon-gr.png"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-gr-48.png">', '<link rel="icon" href="https://central.legislagov.com.br/restaurante/barbearia-192.png">'),
             ('<link rel="apple-touch-icon" href="/apple-touch-icon.png">', '<link rel="apple-touch-icon" href="https://central.legislagov.com.br/restaurante/barbearia-180.png">'),
             ('<title>GR Software · Sistemas personalizados</title>', '<title>GR Barbearia</title>')]


def ler(n):
    with open(os.path.join(SITE, n), encoding="utf-8") as f:
        return f.read()


def gravar(n, t):
    with open(os.path.join(SITE, n), "w", encoding="utf-8") as f:
        f.write(t)


def sha(n):
    with open(os.path.join(SITE, n), "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def dependencias(html):
    """Endereços de fora usados pela página e se o arquivo correspondente existe no repositório."""
    out = []
    for u in sorted(set(re.findall(r"https://grsoftware\.com\.br/_gr/([\w\-.]+)", html)) | ({"gr-entrar.js"} if "gr-entrar.js" in html else set())):
        out.append({"url": "https://grsoftware.com.br/_gr/" + u, "arquivo": "assets/gr/" + u, "existe": os.path.exists(os.path.join(RAIZ, "assets", "gr", u))})
    css = os.path.join(RAIZ, "assets", "gr", "gr-entrar.css")
    if os.path.exists(css):   # fontes e imagens que o gr-entrar.css e o gr-entrar.js pedem (relativas a /_gr/)
        for u in sorted(set(re.findall(r"url\(([\w\-.]+\.woff2?)\)", open(css, encoding="utf-8").read()))):
            out.append({"url": "https://grsoftware.com.br/_gr/" + u, "arquivo": "assets/gr/" + u, "existe": os.path.exists(os.path.join(RAIZ, "assets", "gr", u))})
    js = os.path.join(RAIZ, "assets", "gr", "gr-entrar.js")
    if os.path.exists(js):
        for u in sorted(set(re.findall(r"/_gr/([\w\-.]+\.(?:webp|svg|png))", open(js, encoding="utf-8").read()))):
            out.append({"url": "https://grsoftware.com.br/_gr/" + u, "arquivo": "assets/gr/" + u, "existe": os.path.exists(os.path.join(RAIZ, "assets", "gr", u))})
    servidor = open(os.path.join(RAIZ, "server.py"), encoding="utf-8").read()
    cors = "Access-Control-Allow-Origin" in servidor and "_gr_comum" in servidor
    return out, cors


def main():
    so_conferir = "--conferir" in sys.argv
    html = ler("index.html")
    m = re.search(r'<meta name="lg-versao" content="lg-v(\d+)">', html); sw = ler("sw.js"); n = int(m.group(1))
    if not so_conferir:
        novo = n + 1
        html = html.replace(f'content="lg-v{n}"', f'content="lg-v{novo}"', 1)
        sw = sw.replace(f"const C='lg-v{n}'", f"const C='lg-v{novo}'", 1)
        gravar("index.html", html); gravar("sw.js", sw)
        for c in COPIAS:
            gravar(c, html)
        b = html
        for a, d in BARBEARIA:
            assert a in b, "topo do index.html mudou: confira as trocas da barbearia"
            b = b.replace(a, d, 1)
        gravar("barbearia", b)
        n = novo
    versao = f"lg-v{n}"
    arquivos = sorted(x for x in os.listdir(SITE) if os.path.isfile(os.path.join(SITE, x)))
    deps, cors = dependencias(html)
    iguais = all(ler(c) == html for c in COPIAS)
    rel = {"versao": versao, "arquivos": [{"nome": x, "bytes": os.path.getsize(os.path.join(SITE, x)), "sha256": sha(x)} for x in arquivos],
           "copias_iguais_ao_index": iguais, "sw_cache": re.search(r"const C='([^']+)'", ler("sw.js")).group(1),
           "dependencias": deps, "cors_no_servidor": cors,
           "faltando": [d["arquivo"] for d in deps if not d["existe"]]}
    os.makedirs(os.path.join(AQUI, "versoes"), exist_ok=True)
    with open(os.path.join(AQUI, "versoes", versao + ".json"), "w", encoding="utf-8") as f:
        json.dump(rel, f, ensure_ascii=False, indent=1)
    print(versao, "·", len(arquivos), "arquivos · cópias iguais:", iguais, "· cache do sw:", rel["sw_cache"], "· CORS /_gr/:", cors,
          "· dependências:", len(deps), "· faltando:", rel["faltando"] or "nenhuma")
    if rel["faltando"] or not iguais or rel["sw_cache"] != versao:
        sys.exit(1)


if __name__ == "__main__":
    main()
