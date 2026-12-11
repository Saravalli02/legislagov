#!/usr/bin/env python3
"""Medição estática dos estilos do painel (CSS dentro do index.html e dos lg*.js): o que está fixo no código.

  python3 estatica.py [saida.json]
Conta: estilos inline, !important, cores fixas, sombras, raios, tamanhos e famílias de fonte, variáveis CSS por família,
formulários e campos nos modelos de HTML. Contagens são de ocorrências no código (não de telas).
"""
import glob, json, os, re, sys, collections
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
arqs = [os.path.join(RAIZ, "painel", "index.html")] + sorted(glob.glob(os.path.join(RAIZ, "painel", "lg*.js")))
arqs += [os.path.join(RAIZ, "assets", f) for f in ("sincronia.js", "carregando.js", "boasvindas.js")]
arqs += sorted(glob.glob(os.path.join(RAIZ, "painel", "*.css")))   # lg-ds.css: a fonte dos tokens
R = {"arquivos": len(arqs)}
C = collections.Counter
inline, imp, cores, sombras, raios, fsz, fam, vars_, forms, campos, tarea, sel, inp_tipos = 0, 0, C(), C(), C(), C(), C(), C(), 0, 0, 0, 0, C()
por_arquivo = {}
for a in arqs:
    t = open(a, encoding="utf-8", errors="ignore").read()
    n_inline = len(re.findall(r'style\s*=\s*["\'`]', t)) + len(re.findall(r"\.style\.cssText\s*=", t))
    n_imp = len(re.findall(r"!important", t))
    inline += n_inline; imp += n_imp
    por_arquivo[os.path.relpath(a, RAIZ)] = {"inline": n_inline, "important": n_imp, "bytes": len(t)}
    for m in re.findall(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|hsla?\([^)]*\)", t):
        cores[m.lower().replace(" ", "")] += 1
    for m in re.findall(r"box-shadow\s*:\s*([^;}\"'`]+)", t):
        sombras[m.strip().lower()] += 1
    for m in re.findall(r"border-radius\s*:\s*([^;}\"'`]+)", t):
        raios[m.strip().lower().replace("!important", "").strip()] += 1
    for m in re.findall(r"font-size\s*:\s*([^;}\"'`]+)", t):
        fsz[m.strip().lower().replace("!important", "").strip()] += 1
    for m in re.findall(r"font-family\s*:\s*([^;}\"'`]+)", t):
        fam[m.split(",")[0].strip().strip("'\"").lower()] += 1
    for m in re.findall(r"--([a-z][a-z0-9]*)-[\w-]+\s*:", t):
        vars_[m] += 1
    forms += len(re.findall(r"<form\b", t))
    campos += len(re.findall(r"<(input|select|textarea)\b", t))
    tarea += len(re.findall(r"<textarea\b", t)); sel += len(re.findall(r"<select\b", t))
    for m in re.findall(r"<input\b[^>]*?type=[\"']?([a-z]+)", t):
        inp_tipos[m] += 1
hex_ = [c for c in cores if c.startswith("#")]
R.update({
    "estilosInline": inline, "important": imp,
    "coresFixasDistintas": len(cores), "coresFixasOcorrencias": sum(cores.values()), "coresHexDistintas": len(hex_),
    "sombrasDistintas": len(sombras), "raiosDistintos": len(raios), "tamanhosFonteDistintos": len(fsz), "familiasFonte": dict(fam.most_common()),
    "familiasDeVariaveisCSS": dict(vars_.most_common()),
    "formulariosTag": forms, "camposNosModelos": campos, "textareas": tarea, "selects": sel, "tiposInput": dict(inp_tipos.most_common()),
    "topSombras": sombras.most_common(8), "topRaios": raios.most_common(12), "topTamanhos": fsz.most_common(15), "porArquivo": por_arquivo,
})
saida = sys.argv[1] if len(sys.argv) > 1 else None
txt = json.dumps(R, ensure_ascii=False, indent=1)
open(saida, "w").write(txt) if saida else print(txt)
if saida:
    print({k: R[k] for k in ("estilosInline", "important", "coresFixasDistintas", "coresFixasOcorrencias", "sombrasDistintas", "raiosDistintos", "tamanhosFonteDistintos", "formulariosTag", "camposNosModelos")})
    print("famílias de fonte:", R["familiasFonte"]); print("variáveis:", R["familiasDeVariaveisCSS"])
