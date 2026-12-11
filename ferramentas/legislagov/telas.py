#!/usr/bin/env python3
"""Capturas e passeio pelas telas do painel LOCAL (Playwright).

  LG_SENHA_TESTE=... python3 telas.py semear                         -> cria os dados fictícios (entra como Ricardo)
  LG_SENHA_TESTE=... python3 telas.py passeio <login> <area> <pasta> [claro|escuro] [largura] [altura]
  LG_SENHA_TESTE=... python3 telas.py tela <login> <area> "<js>;<js>" <arquivo.png> [claro|escuro]
Áreas: legislativo, procuradoria, vereador, transparencia, site, ouvidoria, licitacoes.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("LG_BASE", "http://127.0.0.1:8780")
SENHA = os.environ.get("LG_SENHA_TESTE") or sys.exit("Defina LG_SENHA_TESTE")
AQUI = os.path.dirname(os.path.abspath(__file__))


def entrar(p, login, tema="claro", w=1440, h=900, escala=1):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=escala)
    ctx.route(lambda u: not u.startswith(BASE), lambda r: r.abort())   # nada sai para a internet
    pg = ctx.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    pg.goto(BASE + "/painel/"); pg.wait_for_timeout(1200)
    pg.fill("#login-email", login); pg.fill("#login-senha", SENHA); pg.keyboard.press("Enter"); pg.wait_for_timeout(2500)
    if tema == "escuro":
        pg.evaluate("lgv31SetLayout('moderno')")
    else:
        pg.evaluate("lgv31SetLayout('simples')")
    pg.wait_for_timeout(300)
    fechar_avisos(pg)
    return b, pg


def fechar_avisos(pg):
    for _ in range(3):
        bt = pg.query_selector("#lgok .lgok-sim")
        if bt and bt.is_visible():
            bt.click(); pg.wait_for_timeout(500)
    pg.evaluate("document.querySelectorAll('[class*=convite],[id*=convite]').forEach(e=>e.remove())")


def area(pg, a):
    pg.evaluate(f"lgv33TrocarArea('{a}')"); pg.wait_for_timeout(1300); fechar_avisos(pg)


def menus(pg, a):
    return pg.evaluate(f"(LG_AREAS['{a}'].menu||[]).flatMap(g=>g[1]).filter(i=>!(i[4]||'').startsWith('ext:')).map(i=>i[0])")


def ir(pg, chave):
    pg.evaluate(f"lgv31Go('{chave}')"); pg.wait_for_timeout(1100)


def fechar_janelas(pg):
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelectorAll('[id$=-overlay],.modal-overlay,.lgt-modal-fundo').forEach(o=>{if(getComputedStyle(o).display!=='none')o.style.display='none'})")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    with sync_playwright() as p:
        if cmd == "semear":
            b, pg = entrar(p, "Ricardo"); area(pg, "legislativo")
            print("matérias:", pg.evaluate(open(os.path.join(AQUI, "dados_ficticios.js"), encoding="utf-8").read()))
            pg.wait_for_timeout(4000); b.close()
        elif cmd == "passeio":
            login, a, pasta = sys.argv[2:5]; tema = sys.argv[5] if len(sys.argv) > 5 else "claro"
            w = int(sys.argv[6]) if len(sys.argv) > 6 else 1440; h = int(sys.argv[7]) if len(sys.argv) > 7 else 900
            os.makedirs(pasta, exist_ok=True)
            b, pg = entrar(p, login, tema, w, h); area(pg, a)
            for i, k in enumerate(menus(pg, a)):
                ir(pg, k); pg.screenshot(path=f"{pasta}/{i:02d}-{k}.png"); fechar_janelas(pg)
            print("erros:", pg.erros[:5]); b.close()
        elif cmd == "tela":
            login, a, js, arq = sys.argv[2:6]; tema = sys.argv[6] if len(sys.argv) > 6 else "claro"
            b, pg = entrar(p, login, tema); area(pg, a)
            for x in [x for x in js.split(";") if x.strip()]:
                pg.evaluate(x); pg.wait_for_timeout(900)
            pg.screenshot(path=arq, full_page=True); print("erros:", pg.erros[:5]); b.close()
        else:
            print(__doc__)
