#!/usr/bin/env python3
"""Homologação (24/12/2026): põe em cada usuário de demonstração a SUA senha temporária e encerra as sessões.
As senhas chegam pela entrada padrão, em JSON {"contas": {"login": "senha", ...}}, mandadas pelo homolog.sh
(que as guarda só em /etc/lg-homolog-contas.json, legível apenas pelo root). Nada é impresso além de contagens.
Usuários que não estão na lista recebem uma senha aleatória que ninguém conhece."""
import json, os, secrets, sys
if os.environ.get("LG_HOMOLOG") != "1":
    sys.exit("Só roda na homologação.")
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(AQUI, "..", "..")))
import lgapi
contas = (json.load(sys.stdin) or {}).get("contas") or {}
cam = os.environ.get("LG_CAMARA_TESTE", "vila-esperanca-sp")
c = lgapi._cam(cam); n = sem = 0
with lgapi._trava:
    for uid, login in c.execute("SELECT id, usuario FROM usuarios").fetchall():
        s = contas.get(str(login)) or contas.get(str(login).lower())
        if not s:
            s = secrets.token_urlsafe(24); sem += 1
        else:
            n += 1
        c.execute("UPDATE usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(s), uid))
    try:
        c.execute("DELETE FROM sessoes")
    except Exception:
        pass
# GR Central da homologação: Ricardo e Geraldo entram com a MESMA senha temporária que receberam no LegislaGov
# da homologação (na produção a Central usa a senha do painel de Neves Paulista, que aqui não existe)
nc = 0
try:
    import time, lgcentral
    cc = lgcentral._db()
    for login, nome in lgcentral.SOCIOS.items():
        s = contas.get(login.capitalize()) or contas.get(login)
        if not s:
            continue
        h = lgapi.hash_senha(s)
        if cc.execute("SELECT 1 FROM ct_usuarios WHERE usuario=?", (login,)).fetchone():
            cc.execute("UPDATE ct_usuarios SET senha=? WHERE usuario=?", (h, login))
        else:
            cc.execute("INSERT INTO ct_usuarios(id, usuario, nome, senha, criado) VALUES(?,?,?,?,?)", ("ct-" + login, login, nome, h, time.time()))
        nc += 1
    try:
        cc.execute("DELETE FROM ct_sess")
    except Exception:
        pass
except Exception as e:
    print("Central:", repr(e)[:120])
print(f"senhas temporárias aplicadas: {n} · sem acesso: {sem} · Central: {nc} · sessões encerradas")
