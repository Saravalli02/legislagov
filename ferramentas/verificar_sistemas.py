#!/usr/bin/env python3
"""Verificação automática de todos os sistemas GR antes de publicar (criada em 04/12/2026).

Por quê: em 28/11 a importação de cardápio criou uma função com o mesmo nome de uma
função da impressão (impTexto). No navegador a última vence, e a impressora térmica da
Casa Saravalli parou de imprimir. Este script barra esse tipo de erro em TODOS os sistemas.

O que confere em cada página/arquivo de sistema:
 1. função declarada duas vezes no nível de cima (mesmo nome = uma apaga a outra);
 2. erro de sintaxe em cada <script> (com node --check, se o node existir);
 3. cópias do caixa: acougue e garcom iguais ao index.html; barbearia igual ao index.html
    trocando só o cabeçalho (ícone, título e prévia do link).

Uso: python3 ferramentas/verificar_sistemas.py   → sai com código 1 se achar problema.
Roda sozinho: no envio do site do comércio (enviar_restaurante.py) e no GitHub a cada envio.
"""
import os, re, subprocess, sys, tempfile, shutil

RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SITE = os.path.join(RAIZ, "ferramentas", "restaurante", "site")

# páginas de sistema (as que têm JavaScript próprio)
PAGINAS = [
    "ferramentas/restaurante/site/index.html", "ferramentas/restaurante/site/cardapio",
    "ferramentas/restaurante/site/reserva",
    "painel/index.html", "apps/central/index.html", "apps/rural/index.html", "apps/clinica/index.html", "apps/clinica/modelo/index.html",
    "apps/email/index.html", "apps/gr/index.html", "apps/gr/aulas/index.html",
    "portfolio/cliente/index.html", "portfolio/atendimento/index.html",
]
SCRIPTS_SOLTOS = ["apps/gr/lgseg.js"]

RE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>", re.S | re.I)
# substituições de propósito (a camada de testes locais do painel troca o login de propósito)
PERMITIDAS = {"fazerLogin", "fazerCadastro", "iniciarSessao", "fazerLogout", "setMode", "iniciarApp",
              "renderAdmin", "renderUsuarios", "abrirEsqueciSenha", "atualizarCargos"}
RE_FUNC = re.compile(r"^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(", re.M)


def scripts(texto):
    for attrs, corpo in RE_SCRIPT.findall(texto):
        if re.search(r"type\s*=\s*['\"]?(application/(ld\+)?json|text/template)", attrs, re.I):
            continue
        yield attrs, corpo


def topo(corpo):
    """Posições do código que estão no nível de cima (fora de chaves, textos e comentários)."""
    nivel, i, n, ok = 0, 0, len(corpo), []
    pilha = []            # dentro de `...${ }`: guarda o nível em que o ${ abriu
    prev = ""             # último caractere significativo (para saber se / é regex)
    while i < n:
        c = corpo[i]
        if c == "/" and corpo.startswith("//", i):
            j = corpo.find("\n", i); i = n if j < 0 else j; continue
        if c == "/" and corpo.startswith("/*", i):
            j = corpo.find("*/", i + 2); i = n if j < 0 else j + 2; continue
        if c in "'\"":
            i += 1
            while i < n and corpo[i] != c:
                if corpo[i] == "\\": i += 1
                elif corpo[i] == "\n": break
                i += 1
            i += 1; prev = "a"; continue
        if c == "`":
            i += 1
            while i < n:
                if corpo[i] == "\\": i += 2; continue
                if corpo[i] == "`": break
                if corpo.startswith("${", i):
                    pilha.append(nivel); nivel += 1; i += 2; break
                i += 1
            else:
                break
            if i < n and corpo[i] == "`": i += 1; prev = "a"
            continue
        if c == "/" and (prev == "" or prev in "(,=:[!&|?{};+-*%<>~^\n" ):
            i += 1; cls = False
            while i < n:
                if corpo[i] == "\\": i += 2; continue
                if corpo[i] == "[": cls = True
                elif corpo[i] == "]": cls = False
                elif corpo[i] == "/" and not cls: break
                elif corpo[i] == "\n": break
                i += 1
            i += 1
            while i < n and corpo[i].isalpha(): i += 1
            prev = "a"; continue
        if c == "{":
            nivel += 1
        elif c == "}":
            if pilha and nivel - 1 == pilha[-1]:
                nivel = pilha.pop(); i += 1
                # continua dentro do texto `...`
                while i < n:
                    if corpo[i] == "\\": i += 2; continue
                    if corpo[i] == "`": i += 1; break
                    if corpo.startswith("${", i):
                        pilha.append(nivel); nivel += 1; i += 2; break
                    i += 1
                prev = "a"; continue
            nivel = max(0, nivel - 1)
        elif nivel == 0 and (i == 0 or corpo[i - 1] == "\n"):
            ok.append(i)
        if not c.isspace():
            prev = c if not (c.isalnum() or c in "_$") else "a"
        elif c == "\n" and prev in ("", ";", "{", "}"):
            pass
        i += 1
    return set(ok)


def duplicadas(trechos):
    vistos, dup = {}, []
    for i, corpo in enumerate(trechos):
        inicio = topo(corpo)
        for m in RE_FUNC.finditer(corpo):
            if m.start() not in inicio:
                continue
            n = m.group(1)
            if n in PERMITIDAS:
                continue
            linha = corpo.count("\n", 0, m.start()) + 1
            if n in vistos:
                dup.append((n, vistos[n], (i, linha)))
            else:
                vistos[n] = (i, linha)
    return dup


def sintaxe(corpo, modulo):
    node = shutil.which("node")
    if not node or not corpo.strip():
        return None
    ext = ".mjs" if modulo else ".js"
    with tempfile.NamedTemporaryFile("w", suffix=ext, delete=False, encoding="utf-8") as f:
        f.write(corpo)
        nome = f.name
    try:
        r = subprocess.run([node, "--check", nome], capture_output=True, text=True, timeout=60)
        return None if r.returncode == 0 else (r.stderr.strip().splitlines() or ["erro"])[-1]
    finally:
        os.unlink(nome)


CAB_RESTAURANTE = """<link rel="icon" type="image/png" sizes="192x192" href="/favicon-gr.png"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-gr-48.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>GR Software · Sistemas personalizados</title>"""


def main():
    erros = []
    for rel in PAGINAS + SCRIPTS_SOLTOS:
        p = os.path.join(RAIZ, rel)
        if not os.path.isfile(p):
            continue
        texto = open(p, encoding="utf-8").read()
        if rel.endswith(".js"):
            partes = [("", texto)]
        else:
            partes = list(scripts(texto))
        classicos = [c for a, c in partes if "module" not in a.lower()]
        for n, a, b in duplicadas(classicos):
            erros.append(f"{rel}: a função {n}() está declarada duas vezes (script {a[0]+1} linha {a[1]} e script {b[0]+1} linha {b[1]}). Uma apaga a outra: renomeie uma delas.")
        for k, (a, c) in enumerate(partes):
            e = sintaxe(c, "module" in a.lower())
            if e:
                erros.append(f"{rel}: erro de sintaxe no script {k+1}: {e}")

    # cópias do caixa do comércio
    idx = open(os.path.join(SITE, "index.html"), encoding="utf-8").read()
    for copia in ("acougue", "garcom", "novo"):
        p = os.path.join(SITE, copia)
        if os.path.isfile(p) and open(p, encoding="utf-8").read() != idx:
            erros.append(f"ferramentas/restaurante/site/{copia} está diferente do index.html (copie: cp index.html {copia}).")
    p = os.path.join(SITE, "barbearia")
    if os.path.isfile(p):
        barb = open(p, encoding="utf-8").read()
        a = idx.split(CAB_RESTAURANTE, 1)
        if len(a) != 2 or not barb.startswith(a[0]) or not barb.endswith(a[1]):
            erros.append("ferramentas/restaurante/site/barbearia não é o index.html com o cabeçalho da barbearia (gere de novo a partir do index.html).")

    if erros:
        print("❌ VERIFICAÇÃO DOS SISTEMAS: NÃO PUBLICAR\n- " + "\n- ".join(erros))
        return 1
    print("✅ Verificação dos sistemas OK (funções sem nome repetido, scripts sem erro, cópias do caixa iguais).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
