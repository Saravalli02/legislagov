#!/usr/bin/env python3
"""Auditoria medida da interface do painel LOCAL, nos temas claro e escuro.

  LG_SENHA_TESTE=... [LG_BASE=http://127.0.0.1:8780] python3 auditoria.py <pasta_saida> [largura altura] [claro|escuro]
Gera <pasta_saida>/telas.json (uma linha por tela e tema) e resumo.json. Nada é estimado: o que não dá para medir
(fundos com imagem/degradê, telas que só abrem com dados específicos) fica fora e é dito no resumo.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from telas import entrar, area, menus, ir, fechar_janelas

AQUI = os.path.dirname(os.path.abspath(__file__))
MEDIR = open(os.path.join(AQUI, "medir.js"), encoding="utf-8").read()
FOCO = """(async () => { const r = []; document.activeElement && document.activeElement.blur(); window.scrollTo(0,0);
  return null; })()"""
ROTEIRO = [("diretora", "legislativo"), ("procuradora", "procuradoria"), ("presidente", "vereador"), ("vereadora", "vereador"),
           ("Ricardo", "transparencia"), ("Ricardo", "site"), ("ouvidora", "ouvidoria"), ("pregoeiro", "licitacoes")]


def foco(pg, n=30):
    """Aperta Tab n vezes e anota quantas paradas não mostram indicação de foco."""
    pg.evaluate("document.activeElement&&document.activeElement.blur()")
    sem, paradas = [], 0
    for _ in range(n):
        pg.keyboard.press("Tab")
        info = pg.evaluate("""(() => { const e = document.activeElement; if (!e || e === document.body) return null;
          const s = getComputedStyle(e); const vis = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
          const sombra = s.boxShadow && s.boxShadow !== 'none'; const r = e.getBoundingClientRect();
          return { ok: vis || sombra, nome: (e.tagName + '.' + [...e.classList].slice(0,2).join('.') + ' ' + (e.textContent||e.placeholder||'').trim().slice(0,25)), dentro: r.bottom > 0 && r.top < innerHeight }; })()""")
        if not info:
            continue
        paradas += 1
        if not info["ok"]:
            sem.append(info["nome"])
    return paradas, sem


def main():
    saida = sys.argv[1]; os.makedirs(saida, exist_ok=True)
    w = int(sys.argv[2]) if len(sys.argv) > 2 else 1440; h = int(sys.argv[3]) if len(sys.argv) > 3 else 900
    linhas, focos = [], []
    with sync_playwright() as p:
        temas = [sys.argv[4]] if len(sys.argv) > 4 else ["claro", "escuro"]
        for tema in temas:
            for login, a in ROTEIRO:
                b, pg = entrar(p, login, tema, w, h); area(pg, a)
                ks = menus(pg, a)
                paradas, sem = foco(pg); focos.append({"tema": tema, "area": a, "login": login, "paradas": paradas, "semFoco": len(sem), "ex": sem[:6]})
                for k in ks:
                    try:
                        ir(pg, k); m = pg.evaluate(MEDIR)
                        m.update({"tema": tema, "area": a, "login": login, "tela": k}); linhas.append(m)
                    except Exception as e:
                        linhas.append({"tema": tema, "area": a, "login": login, "tela": k, "falha": str(e)[:200]})
                    fechar_janelas(pg)
                b.close()
                print(tema, a, len(ks), "telas", flush=True)
    suf = ("-" + sys.argv[4]) if len(sys.argv) > 4 else ""
    json.dump(linhas, open(os.path.join(saida, f"telas{suf}.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(focos, open(os.path.join(saida, f"foco{suf}.json"), "w"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
