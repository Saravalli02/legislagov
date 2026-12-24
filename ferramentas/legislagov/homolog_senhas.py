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
print(f"senhas temporárias aplicadas: {n} · sem acesso: {sem} · sessões encerradas")
