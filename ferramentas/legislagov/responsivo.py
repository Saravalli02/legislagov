#!/usr/bin/env python3
"""Resoluções e zoom: abre as telas principais em vários tamanhos e mede rolagem horizontal e elementos fora da tela.

  LG_SENHA_TESTE=... python3 responsivo.py <pasta>
Zoom do navegador é simulado pela largura útil (1440 px a 125% = 1152 px de CSS; 150% = 960; 200% = 720).
"""
import json, os, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from telas import entrar, area, ir
TAM = [("1280x720", 1280, 720), ("1366x768", 1366, 768), ("1440x900", 1440, 900), ("1920x1080", 1920, 1080),
       ("zoom125", 1152, 720), ("zoom150", 960, 600), ("zoom200", 720, 450), ("tablet", 820, 1180), ("celular", 390, 844)]
TELAS = [("diretora", "legislativo", ["inicio", "materias", "protocolo", "prazos", "relatorio"]), ("procuradora", "procuradoria", ["procMesa"]),
         ("presidente", "vereador", ["verInicio", "presMesa", "verMaterias"]), ("vereadora", "vereador", ["verProposituras"])]
MED = """(() => { const W = innerWidth, fora = [];
  for (const e of document.querySelectorAll('main *, #app > *')) { if (!e.getClientRects().length) continue; const r = e.getBoundingClientRect();
    if (r.width && r.right > W + 1 && getComputedStyle(e).position !== 'fixed') { let p = e.parentElement, cortado = false;
      while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { cortado = true; break; } p = p.parentElement; }
      if (!cortado) fora.push(e.tagName + '.' + [...e.classList].slice(0, 2).join('.')); } }
  return { rolagem: document.documentElement.scrollWidth > W + 1, fora: fora.length, ex: [...new Set(fora)].slice(0, 4) }; })()"""
pasta = sys.argv[1]; os.makedirs(pasta, exist_ok=True); out = []
with sync_playwright() as p:
    for nome, w, h in TAM:
        for login, a, ks in TELAS:
            b, pg = entrar(p, login, "claro", w, h); area(pg, a)
            for k in ks:
                ir(pg, k); m = pg.evaluate(MED); m.update(tam=nome, tela=f"{a}/{k}"); out.append(m)
                if nome in ("celular", "zoom200", "1280x720") and k in ("inicio", "presMesa", "procMesa", "verInicio"):
                    pg.screenshot(path=f"{pasta}/{nome}-{k}.png")
            b.close()
        print(nome, "ok", flush=True)
json.dump(out, open(os.path.join(pasta, "responsivo.json"), "w"), ensure_ascii=False, indent=1)
ruins = [x for x in out if x["rolagem"] or x["fora"]]
print(f"{len(out)} medições; {len(ruins)} com problema")
for x in ruins: print(" ", x["tam"], x["tela"], "rolagem" if x["rolagem"] else "", x["fora"], x["ex"])
