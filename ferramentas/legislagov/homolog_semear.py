#!/usr/bin/env python3
"""Dados FICTÍCIOS da homologação (24/12/2026). Roda no servidor pelo ferramentas/aws/homolog.sh, uma vez.

1. Copia homolog/base.db.gz (Câmara fictícia de Vila Esperança: matérias, protocolos, sessões, Ouvidoria,
   licitações e emendas de teste) para a pasta de dados da homologação, se ainda não houver banco.
   O pacote não tem sessões nem senhas: todas foram apagadas ao gerar o pacote.
2. Roda o ambiente_local.py (cadastra a Câmara no banco geral e cria o usuário de cada cargo que faltar).
3. Tira a troca obrigatória de senha. As senhas de cada usuário são postas depois pelo homolog_senhas.py
   (uma senha temporária diferente por usuário, trocada pelo homolog.sh a cada 7 dias).

Recusa rodar fora de uma pasta de teste. Gerar o pacote (no computador de testes):
  python3 homolog_semear.py --empacotar <pasta de dados de teste>
"""
import gzip, os, shutil, sqlite3, subprocess, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
PACOTE = os.path.join(AQUI, "homolog", "base.db.gz")
CAM = os.environ.get("LG_CAMARA_TESTE", "vila-esperanca-sp")


def empacotar(pasta):
    origem = os.path.join(pasta, "camaras", CAM + ".db")
    tmp = "/tmp/homolog-base.db"
    src = sqlite3.connect(origem); dst = sqlite3.connect(tmp); src.backup(dst); src.close()
    for t in ("sessoes", "redefinir", "presenca"):
        try: dst.execute(f"DELETE FROM {t}")
        except sqlite3.OperationalError: pass
    dst.execute("UPDATE usuarios SET senha=''")          # nenhuma senha vai no pacote
    dst.commit(); dst.execute("VACUUM"); dst.close()
    os.makedirs(os.path.dirname(PACOTE), exist_ok=True)
    with open(tmp, "rb") as a, gzip.open(PACOTE, "wb", 9) as b: shutil.copyfileobj(a, b)
    os.remove(tmp)
    print("pacote:", PACOTE, os.path.getsize(PACOTE), "bytes")


def semear():
    dados = os.environ.get("LG_DADOS", "")
    senha = os.environ.get("LG_SENHA_TESTE", "")
    if not dados or dados.startswith("/var/lib/legislagov") or "dados_servidor" in dados or os.environ.get("LG_HOMOLOG") != "1":
        sys.exit("Só roda na homologação (LG_HOMOLOG=1 e pasta de dados própria).")
    senha = senha or __import__("secrets").token_urlsafe(24)   # provisória e desconhecida: o homolog_senhas.py troca em seguida
    os.environ["LG_SENHA_TESTE"] = senha
    banco = os.path.join(dados, "camaras", CAM + ".db")
    os.makedirs(os.path.dirname(banco), exist_ok=True)
    if not os.path.exists(banco) and os.path.exists(PACOTE):
        with gzip.open(PACOTE, "rb") as a, open(banco, "wb") as b: shutil.copyfileobj(a, b)
        print("base fictícia copiada")
    r = subprocess.run([sys.executable, os.path.join(AQUI, "ambiente_local.py")], env=os.environ, capture_output=True, text=True)
    print((r.stdout or "")[-600:], (r.stderr or "")[-600:])
    if r.returncode:
        sys.exit("ambiente_local.py falhou")
    sys.path.insert(0, os.path.abspath(os.path.join(AQUI, "..", "..")))
    import lgapi
    c = lgapi._cam(CAM)
    with lgapi._trava:
        n = 0
        for (uid,) in c.execute("SELECT id FROM usuarios").fetchall():
            c.execute("UPDATE usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(senha), uid)); n += 1
        try:
            for (uid, d) in c.execute("SELECT id, dados FROM usuarios").fetchall():
                import json
                x = json.loads(d or "{}"); x.pop("trocarSenha", None); x["ativo"] = True; x["pendente"] = False
                c.execute("UPDATE usuarios SET dados=? WHERE id=?", (json.dumps(x, ensure_ascii=False), uid))
        except Exception as e:
            print("aviso:", repr(e)[:120])
    print("usuários com a senha da homologação:", n)


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--empacotar":
        empacotar(sys.argv[2])
    else:
        semear()
