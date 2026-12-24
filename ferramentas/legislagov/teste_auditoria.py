#!/usr/bin/env python3
"""Testes do registro de auditoria (11/12/2026), contra um servidor LOCAL de teste.

Uso:  LG_SENHA_TESTE=<senha dos usuários de teste> python3 teste_auditoria.py [http://127.0.0.1:8780] [pasta_dados]
Nunca rode contra produção: o teste cria eventos de auditoria de mentira.
"""
import http.cookiejar, json, os, random, sqlite3, sys, time, urllib.request, urllib.error

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8780"
DADOS = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("LG_DADOS", "")
CAM = os.environ.get("LG_CAMARA_TESTE", "vila-esperanca-sp")
SENHA = os.environ.get("LG_SENHA_TESTE") or sys.exit("Defina LG_SENHA_TESTE")
assert BASE.startswith(("http://127.0.0.1", "http://localhost")), "só servidor local"
ok_total, falhas = 0, []
RUN = f"{int(time.time() * 1000)}-{random.randint(10000, 99999)}"


def checa(cond, nome):
    global ok_total
    if cond:
        ok_total += 1; print("  ok  ", nome)
    else:
        falhas.append(nome); print("  FALHOU", nome)


class Cliente:
    def __init__(self, host=None):
        self.cj = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj), urllib.request.ProxyHandler({}))
        self.host = host

    def req(self, metodo, caminho, corpo=None, xlg=True):
        r = urllib.request.Request(BASE + caminho, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None)
        r.add_header("Content-Type", "application/json")
        if xlg: r.add_header("X-LG", "1")
        if self.host: r.add_header("Host", self.host)
        try:
            with self.op.open(r, timeout=60) as resp:
                return resp.status, json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read() or b"{}")
            except Exception: return e.code, {}

    def entrar(self, login):
        st, d = self.req("POST", "/api/login", {"usuario": login, "senha": SENHA})
        if not (st == 200 and d.get("ok")):
            print("    (entrada recusada:", st, d.get("erro"), ")")
        return st == 200 and d.get("ok")


def banco():
    return sqlite3.connect(os.path.join(DADOS, "camaras", CAM + ".db")) if DADOS else None


def linhas(login):
    b = banco()
    return b.execute("SELECT login, nome, acao, detalhe, quando FROM auditoria WHERE login=? ORDER BY id DESC", (login,)).fetchall() if b else []


print("1. Cada perfil grava eventos próprios (autoria e hora do servidor)")
for login in ["servidor", "vereadora", "procuradora", "presidente", "diretora", "Ricardo"]:
    c = Cliente()
    checa(c.entrar(login), f"{login}: entrou")
    antes = len(linhas(login))
    st, d = c.req("POST", "/api/auditoria", {"eventos": [{"id": RUN, "acao": f"Teste de auditoria ({login})", "detalhes": "evento de teste",
                                                          "usuario": "Fulano Falso", "email": "falso", "data": "01/01/2000"}]})
    checa(st == 200 and d.get("aceitos") == 1, f"{login}: evento aceito ({st} {d})")
    ls = linhas(login)
    checa(len(ls) == antes + 1 and ls[0][0] == login and ls[0][1] != "Fulano Falso", f"{login}: autoria vem da sessão")
    checa(ls and ls[0][4].startswith("20") and "2000" not in ls[0][4], f"{login}: hora do servidor")
    st, d = c.req("POST", "/api/auditoria", {"eventos": [{"id": RUN, "acao": "repetido"}]})
    checa(st == 200 and d.get("repetidos") == 1 and len(linhas(login)) == antes + 1, f"{login}: reenvio do mesmo evento não duplica")

print("2. Validação e falhas registradas")
c = Cliente(); c.entrar("servidor")
st, d = c.req("POST", "/api/auditoria", {"eventos": [{"acao": ""}, {"id": "../../x", "acao": "a"}, "texto"]})
checa(st == 422 and d.get("recusados") == 3, f"eventos inválidos recusados ({st} {d})")
st, d = c.req("POST", "/api/auditoria", {"eventos": [{"acao": "x" * 5000}]})
checa(st == 422, "ação longa demais recusada")
st, d = c.req("POST", "/api/auditoria", {"eventos": [{"acao": f"lote {i}"} for i in range(60)]})
checa(d.get("aceitos") == 50 and d.get("recusados") == 10, f"no máximo 50 por envio ({d})")
b = banco()
if b:
    n = b.execute("SELECT COUNT(*) FROM registro WHERE acao='Auditoria recusada' AND usuario='servidor'").fetchone()[0]
    checa(n >= 2, f"recusas anotadas no registro do servidor ({n})")
st, d = Cliente().req("POST", "/api/auditoria", {"eventos": [{"acao": "sem sessão"}]})
checa(st == 401, f"sem sessão: recusado ({st})")
st, d = c.req("POST", "/api/auditoria", {"eventos": [{"acao": "sem cabeçalho"}]}, xlg=False)
checa(st == 403, f"sem o cabeçalho X-LG: recusado ({st})")

print("3. Registro antigo: preservado e sem escrita direta")
antigo = b.execute("SELECT valor, versao FROM dados WHERE chave='legislagov_audit_v1'").fetchone() if b else None
falso = [{"id": f"{int(time.time() * 1000) + 1}-zz{random.randint(100, 999)}", "acao": "Tela antiga", "usuario": "Ricardo Saravalli", "email": "Ricardo"}]
st, d = c.req("PUT", "/api/dados/legislagov_audit_v1", {"valor": json.dumps(falso), "versao": None})
checa(st == 200 and "valor" not in d, f"tela antiga (lista inteira) aceita sem devolver o conteúdo ({st})")
depois = b.execute("SELECT valor, versao FROM dados WHERE chave='legislagov_audit_v1'").fetchone() if b else None
checa(antigo == depois, "informação antiga legislagov_audit_v1 não mudou")
ult = linhas("servidor")[0]
checa(ult[2] == "Tela antiga" and ult[0] == "servidor", "evento da tela antiga gravado com o usuário da sessão, não com o que veio na lista")
st, d = c.req("DELETE", "/api/dados/legislagov_audit_v1")
checa(st == 403, f"apagar o registro antigo: recusado ({st})")

print("4. Banco recusa alterar ou apagar")
if b:
    for sql in ("UPDATE auditoria SET acao='mudado' WHERE id=1", "DELETE FROM auditoria WHERE id=1"):
        try:
            b.execute(sql); b.commit(); checa(False, sql)
        except sqlite3.DatabaseError as e:
            b.rollback()
            checa("auditoria" in str(e), f"{sql.split()[0]} recusado pelo banco")

print("5. Leitura só para a GR Software, com conferência do encadeamento")
st, d = c.req("GET", "/api/auditoria")
checa(st == 403, f"servidor não lê ({st})")
m = Cliente(); checa(m.entrar("Ricardo"), "Ricardo (GR) entrou de novo")
st, d = m.req("GET", "/api/auditoria")
checa(st == 200 and d.get("integro") is True and d.get("total", 0) > 0, f"master lê e o encadeamento confere ({st}, total {d.get('total')}, íntegro {d.get('integro')})")
checa(any(str(x.get("id", "")).startswith("a-") for x in d.get("itens", [])) and any(not str(x.get("id", "")).startswith("a-") for x in d.get("itens", [])) if antigo else True,
      "master vê o registro novo e o histórico antigo")

print("6. Isolamento entre Câmaras")
# a sessão de uma Câmara não vale no endereço de outra (teste.legislagov.com.br -> Câmara "teste" no dominios.txt)
outra_host = os.environ.get("LG_HOST_OUTRA", "teste.legislagov.com.br")
s1 = Cliente(); s1.entrar("servidor")
tok = next((ck.value for ck in s1.cj if ck.name == "lg_sessao"), "")
r = urllib.request.Request(BASE + "/api/auditoria", method="POST", data=json.dumps({"eventos": [{"acao": "outra Câmara"}]}).encode())
r.add_header("Content-Type", "application/json"); r.add_header("X-LG", "1"); r.add_header("Host", outra_host); r.add_header("Cookie", f"lg_sessao={tok}")
try:
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=60) as resp:
        st = resp.status
except urllib.error.HTTPError as e:
    st = e.code
checa(st == 401, f"sessão da Câmara {CAM} recusada em {outra_host} ({st})")
st, d = s1.req("GET", "/api/inicio")
checa(st == 200 and "legislagov_audit_v1" not in (d.get("dados") or {}), "quem não é GR não recebe o registro ao carregar o painel")

print(f"\n{ok_total} verificações ok, {len(falhas)} falharam")
sys.exit(1 if falhas else 0)
