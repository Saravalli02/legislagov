#!/usr/bin/env python3
"""Resume a auditoria: python3 resumo.py <pasta> [rótulo]. Lê telas-*.json e foco-*.json; imprime e grava resumo.json."""
import collections, glob, json, os, sys
pasta = sys.argv[1]
linhas, focos = [], []
for f in glob.glob(os.path.join(pasta, "telas*.json")):
    linhas += json.load(open(f))
for f in glob.glob(os.path.join(pasta, "foco*.json")):
    focos += json.load(open(f))
R = {}
for tema in ("claro", "escuro"):
    L = [x for x in linhas if x.get("tema") == tema and "falha" not in x]
    if not L:
        continue
    tam, fam, ic, tr = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
    for x in L:
        tam.update(x["tamanhos"]); fam.update(x["familias"]); ic.update(x["iconeTam"]); tr.update(x["traco"])
    soma = lambda k: sum(x[k] for x in L)
    telas_unicas = {(x["area"], x["tela"]) for x in L}
    contr = collections.Counter(e for x in L for e in x["exContraste"])
    F = [f for f in focos if f["tema"] == tema]
    R[tema] = {
        "telasMedidas": len(L), "telasUnicas": len(telas_unicas), "falhas": len([x for x in linhas if x.get("tema") == tema and "falha" in x]),
        "elementosDeTexto": soma("textos"), "tamanhosDeFonte": len(tam), "tamanhos": dict(sorted(tam.items(), key=lambda kv: float(kv[0][:-2]))),
        "familias": dict(fam), "textoMenorQue12px": soma("pequenos"), "telasComTextoPequeno": sum(1 for x in L if x["pequenos"]),
        "contrasteAbaixoAA": soma("contraste"), "telasComContrasteRuim": sum(1 for x in L if x["contraste"]),
        "exemplosContraste": [k for k, _ in contr.most_common(12)],
        "estilosInlineVisiveis": soma("inline"), "campos": soma("campos"), "camposLivres": soma("livres"), "camposSemNome": soma("semNome"),
        "exemplosSemNome": sorted({e for x in L for e in x["exSemNome"]})[:12],
        "botoes": soma("botoes"), "botoesSemNome": soma("botoesSemNome"), "exemplosBotaoSemNome": sorted({e for x in L for e in x["exBotoesSemNome"]})[:10],
        "icones": soma("svgs"), "tamanhosDeIcone": len(ic), "espessurasDeTraco": dict(tr), "botoesComEmoji": soma("emoji"),
        "formulariosVisiveis": soma("formularios"), "telasComElementoForaDaTela": sum(1 for x in L if x["foraDaTela"]),
        "telasComRolagemHorizontal": sum(1 for x in L if x["rolagemHorizontal"]),
        "exemplosFora": sorted({f"{x['area']}/{x['tela']}: {e}" for x in L for e in x["exFora"]})[:10],
        "foco": {"paradasTestadas": sum(f["paradas"] for f in F), "semIndicacaoVisivel": sum(f["semFoco"] for f in F),
                 "exemplos": sorted({e for f in F for e in f["ex"]})[:12]},
    }
json.dump(R, open(os.path.join(pasta, "resumo.json"), "w"), ensure_ascii=False, indent=1)
for tema, r in R.items():
    print(f"== {tema} ==")
    for k, v in r.items():
        if k not in ("tamanhos", "exemplosContraste", "exemplosSemNome", "exemplosBotaoSemNome", "exemplosFora", "espessurasDeTraco", "foco", "familias"):
            print(f"  {k}: {v}")
    print("  familias:", r["familias"]); print("  foco:", {k: v for k, v in r["foco"].items() if k != "exemplos"})
