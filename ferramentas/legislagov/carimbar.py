#!/usr/bin/env python3
"""Carimbo de versão dos recursos do painel pelo CONTEÚDO de cada arquivo (11/12/2026).

Troca cada ?v=... em painel/index.html e painel/telao.html pelo resumo (sha256, 10 letras) do arquivo apontado.
Só muda o carimbo do arquivo que mudou: o navegador baixa de novo só o que foi alterado.

Uso:  python3 ferramentas/legislagov/carimbar.py            (grava)
      python3 ferramentas/legislagov/carimbar.py --conferir (só diz se algum carimbo está desatualizado; sai 1 se estiver)
"""
import hashlib, os, re, sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PAGINAS = ["painel/index.html", "painel/telao.html"]
RE = re.compile(r'((?:src|href)=")([^"?#]+)\?v=([^"&#]*)(")')


def arquivo(pagina, url):
    if url.startswith(("http:", "https:", "//", "data:")):
        return None
    if url.startswith("/_gr/"):
        return os.path.join(RAIZ, "assets", "gr", url[len("/_gr/"):])
    if url.startswith("/"):
        return os.path.join(RAIZ, url.lstrip("/"))
    return os.path.normpath(os.path.join(RAIZ, os.path.dirname(pagina), url))


def resumo(caminho):
    with open(caminho, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:10]


def main():
    conferir = "--conferir" in sys.argv
    velhos, faltando = [], []
    for pag in PAGINAS:
        cam = os.path.join(RAIZ, pag)
        if not os.path.exists(cam):
            continue
        txt = open(cam, encoding="utf-8").read()

        def troca(m):
            arq = arquivo(pag, m.group(2))
            if not arq or not os.path.exists(arq):
                if arq:
                    faltando.append(f"{pag}: {m.group(2)}")
                return m.group(0)
            h = resumo(arq)
            if h != m.group(3):
                velhos.append(f"{pag}: {m.group(2)}")
            return f"{m.group(1)}{m.group(2)}?v={h}{m.group(4)}"

        novo = RE.sub(troca, txt)
        if not conferir and novo != txt:
            open(cam, "w", encoding="utf-8").write(novo)
    for f in faltando:
        print("arquivo não encontrado:", f)
    if conferir:
        for v in velhos:
            print("carimbo desatualizado:", v)
        sys.exit(1 if velhos else 0)
    print(f"{len(velhos)} carimbo(s) atualizado(s)")


if __name__ == "__main__":
    main()
