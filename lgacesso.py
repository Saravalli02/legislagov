"""LegislaGov — liga e desliga o acesso de clientes e usuários de todos os sistemas (Central > Administração > Sistemas e clientes).

Uma linha em ct_acesso com bloqueado preenchido corta o acesso:
  usuario = ""   → o cliente inteiro (a Câmara, a horta, o órgão do e-mail, o restaurante)
  usuario = id   → só aquela pessoa
Cada sistema consulta bloqueado() ao entrar e a cada pedido com sessão, então o corte vale na hora.
"""
import json, os, re, secrets, time, uuid

import lgapi

SISTEMAS = ("camara", "rural", "email", "restaurante")
MSG = "O acesso foi suspenso pela LegislaGov. Fale com a LegislaGov."
_cache = {"ok": False, "set": set()}


def _db():
    c = lgapi._db()
    if not _cache["ok"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS ct_acesso(sistema TEXT NOT NULL, cliente TEXT NOT NULL, usuario TEXT NOT NULL DEFAULT '',
            bloqueado REAL, motivo TEXT, por TEXT, PRIMARY KEY(sistema, cliente, usuario));
        CREATE TABLE IF NOT EXISTS ct_rest_usuarios(id TEXT PRIMARY KEY, cliente TEXT NOT NULL, usuario TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
            perfil TEXT NOT NULL DEFAULT 'adm', senha TEXT NOT NULL, falhas INTEGER NOT NULL DEFAULT 0, janela REAL NOT NULL DEFAULT 0,
            bloqueio REAL NOT NULL DEFAULT 0, criado REAL, ultimo REAL);
        CREATE TABLE IF NOT EXISTS ct_rest_sess(token TEXT PRIMARY KEY, uid TEXT NOT NULL, cliente TEXT NOT NULL, expira REAL NOT NULL, criado REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS ct_clientes(sistema TEXT NOT NULL, id TEXT NOT NULL, nome TEXT, responsavel TEXT, obs TEXT, criado REAL,
            PRIMARY KEY(sistema, id));
        """)
        c.execute("INSERT OR IGNORE INTO ct_clientes(sistema, id, nome, responsavel, obs, criado) VALUES('restaurante', 'restaurante-1', 'Restaurante', 'Marina', 'Caixa: d1xi1g7etepsye.cloudfront.net', ?)",
                  (time.time(),))
        try:   # tipo do comércio: restaurante ou açougue (base única, um cadastro por cliente)
            c.execute("ALTER TABLE ct_clientes ADD COLUMN tipo TEXT NOT NULL DEFAULT 'restaurante'")
            # uma vez só, ao criar a coluna: o primeiro cliente passa a se chamar Casa Saravalli (pedido de 20/11/2026)
            c.execute("UPDATE ct_clientes SET nome='Casa Saravalli' WHERE sistema='restaurante' AND id='restaurante-1'")
        except Exception:
            pass
        try:   # pacote "WhatsApp com robô": só a GR libera, cliente por cliente (01/12/2026)
            c.execute("ALTER TABLE ct_clientes ADD COLUMN whatsapp INTEGER NOT NULL DEFAULT 0")
            c.execute("UPDATE ct_clientes SET whatsapp=1 WHERE sistema='restaurante' AND id='restaurante-1'")   # Casa Saravalli já tem o pacote
        except Exception:
            pass
        c.execute("CREATE TABLE IF NOT EXISTS ct_migr(id TEXT PRIMARY KEY, quando REAL)")
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='pedro-garcom'").fetchone():
            c.execute("UPDATE ct_rest_usuarios SET perfil='garcom' WHERE cliente='restaurante-1' AND (lower(nome) LIKE 'pedro%' OR lower(usuario) LIKE 'pedro%')")
            c.execute("INSERT INTO ct_migr VALUES('pedro-garcom', ?)", (time.time(),))
        try:   # horário de atendimento (24/12/2026): fora dele o cardápio não aceita pedido e o robô avisa ou fica quieto
            c.execute("ALTER TABLE ct_clientes ADD COLUMN atend TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
        try:   # 25/12/2026: o que cada comércio vê nos Ajustes e a modalidade (retirada/entrega), definidos pela GR Central
            c.execute("ALTER TABLE ct_clientes ADD COLUMN ajustes TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='casa-saravalli-horario'").fetchone():   # pedido do Ricardo 24/12/2026: sexta e sábado, 19h às 22h
            c.execute("UPDATE ct_clientes SET atend=? WHERE sistema='restaurante' AND id='restaurante-1' AND atend=''",
                      (json.dumps({"dias": [5, 6], "ini": "19:00", "fim": "22:00", "fora": "aviso"}),))
            c.execute("INSERT INTO ct_migr VALUES('casa-saravalli-horario', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='casa-saravalli-horario-2'").fetchone():   # pedido do Ricardo 25/12/2026: robô a partir das 18h40; fora do horário não responde ninguém
            r0 = c.execute("SELECT atend FROM ct_clientes WHERE sistema='restaurante' AND id='restaurante-1'").fetchone()
            try:
                a0 = json.loads(r0["atend"]) if r0 and r0["atend"] else {}
            except Exception:
                a0 = {}
            a0 = {"dias": a0.get("dias") or [5, 6], "ini": "18:40", "fim": a0.get("fim") or "22:00", "fora": "silencio", "msg": a0.get("msg") or ""}
            c.execute("UPDATE ct_clientes SET atend=? WHERE sistema='restaurante' AND id='restaurante-1'", (json.dumps(a0),))
            c.execute("INSERT INTO ct_migr VALUES('casa-saravalli-horario-2', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='casa-saravalli-retirada'").fetchone():
            c.execute("UPDATE ct_clientes SET ajustes=? WHERE sistema='restaurante' AND id='restaurante-1' AND ajustes=''",
                      (json.dumps({"bloq": ["tipo", "waTec", "licenca"], "delModo": "retirada"}),))
            c.execute("INSERT INTO ct_migr VALUES('casa-saravalli-retirada', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='casa-saravalli-ajustes-2'").fetchone():   # pedido do Ricardo 25/12/2026: esconder o que a Casa Saravalli não usa
            r0 = c.execute("SELECT ajustes FROM ct_clientes WHERE sistema='restaurante' AND id='restaurante-1'").fetchone()
            try:
                a0 = json.loads(r0["ajustes"]) if r0 and r0["ajustes"] else {}
            except Exception:
                a0 = {}
            b0 = sorted(set(a0.get("bloq") or []) | {"tipo", "pin", "agenda", "clientes", "fidelidade", "sorteio", "waTec", "licenca"})
            c.execute("UPDATE ct_clientes SET ajustes=? WHERE sistema='restaurante' AND id='restaurante-1'", (json.dumps({"bloq": b0, "delModo": a0.get("delModo") or "retirada"}),))
            c.execute("INSERT INTO ct_migr VALUES('casa-saravalli-ajustes-2', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='esquinao-pizzaria'").fetchone():   # pedido do Ricardo 26/12/2026: Esquinão Pizzaria pré-pronta para demonstração
            if not c.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id='esquinao-pizzaria'").fetchone():
                c.execute("INSERT INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante','esquinao-pizzaria','Esquinão Pizzaria','','Pré-pronto para demonstração (26/12/2026)',?,'restaurante')", (time.time(),))
                c.execute("UPDATE ct_clientes SET ajustes=? WHERE sistema='restaurante' AND id='esquinao-pizzaria'",
                          (json.dumps({"bloq": ["agenda", "licenca", "pin", "tipo", "waTec"], "delModo": "ambos"}),))
            c.execute("INSERT INTO ct_migr VALUES('esquinao-pizzaria', ?)", (time.time(),))
            try:
                import lgassin
                lgassin.renovar(c, "esquinao-pizzaria", "cortesia")
            except Exception:
                pass
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='quitanda-da-roca'").fetchone():   # 29/12/2026: cliente novo (Juan), loja de assinatura de cestas
            if not c.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id='quitanda-da-roca'").fetchone():
                c.execute("INSERT INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante','quitanda-da-roca','Quitanda da Roça','Juan','Loja de assinatura de cestas (29/12/2026)',?,'restaurante')", (time.time(),))
                c.execute("UPDATE ct_clientes SET ajustes=? WHERE sistema='restaurante' AND id='quitanda-da-roca'",
                          (json.dumps({"bloq": ["agenda", "licenca", "pin", "tipo"], "delModo": "entrega"}),))
            c.execute("INSERT INTO ct_migr VALUES('quitanda-da-roca', ?)", (time.time(),))
            try:
                import lgassin
                lgassin.renovar(c, "quitanda-da-roca", "cortesia")
            except Exception:
                pass
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='quitanda-vo-nena'").fetchone():   # 29/12/2026: a Quitanda da Roça passou a se chamar Quitanda da Vó Nena
            c.execute("UPDATE ct_clientes SET nome='Quitanda da Vó Nena' WHERE sistema='restaurante' AND id='quitanda-da-roca'")
            c.execute("INSERT INTO ct_migr VALUES('quitanda-vo-nena', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='quitanda-vo-nena-2'").fetchone():   # 30/12/2026: o nome registrado é "Quitanda Vó Nena" (sem o "da")
            c.execute("UPDATE ct_clientes SET nome='Quitanda Vó Nena' WHERE sistema='restaurante' AND id='quitanda-da-roca'")
            c.execute("INSERT INTO ct_migr VALUES('quitanda-vo-nena-2', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='esquinao-whatsapp'").fetchone():   # 26/12/2026: o dono conecta o WhatsApp dele (Facebook) pelo Ajustes
            r = c.execute("SELECT ajustes FROM ct_clientes WHERE sistema='restaurante' AND id='esquinao-pizzaria'").fetchone()
            if r:
                try:
                    aj = json.loads(r[0] or "{}")
                except Exception:
                    aj = {}
                aj["bloq"] = [x for x in (aj.get("bloq") or []) if x != "waTec"]
                c.execute("UPDATE ct_clientes SET whatsapp=1, ajustes=? WHERE sistema='restaurante' AND id='esquinao-pizzaria'", (json.dumps(aj),))
            c.execute("INSERT INTO ct_migr VALUES('esquinao-whatsapp', ?)", (time.time(),))
        try:   # app de celular: um usuário só (o dono), entra com PIN de 4 números (03/12/2026)
            c.execute("ALTER TABLE ct_clientes ADD COLUMN app_pin INTEGER NOT NULL DEFAULT 0")
        except Exception:
            pass
        try:
            c.execute("ALTER TABLE ct_rest_usuarios ADD COLUMN pin TEXT")
        except Exception:
            pass
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='casa-layout-novo'").fetchone():   # 07/12/2026: cópia da Casa Saravalli para o layout novo
            c.execute("INSERT OR IGNORE INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante', 'casa-saravalli-layout-novo', "
                      "'Casa Saravalli — layout novo (teste)', 'GR (teste)', 'Cópia dos dados da Casa Saravalli (07/12/2026) para testar o layout novo em /novo', ?, 'restaurante')", (time.time(),))
            c.execute("INSERT INTO ct_migr VALUES('casa-layout-novo', ?)", (time.time(),))
        try:   # menus liberados por usuário (17/12/2026); vazio = todos os do perfil
            c.execute("ALTER TABLE ct_rest_usuarios ADD COLUMN menus TEXT")
        except Exception:
            pass
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='esfiharia-carol'").fetchone():   # cliente novo de 17/12/2026 (pedido do Ricardo)
            c.execute("INSERT OR IGNORE INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante', 'esfiharia-carol', "
                      "'Esfiharia da Carol', 'Caroline', 'Cliente novo (17/12/2026): sistema limpo, mesma base da Casa Saravalli; esfirra meio a meio pelo sabor mais caro e adicional em meia esfirra', ?, 'restaurante')", (time.time(),))
            c.execute("INSERT INTO ct_migr VALUES('esfiharia-carol', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='esfiharia-carol-wa'").fetchone():   # 22/12/2026: pacote WhatsApp liberado para a Esfiharia da Carol (pedido do Ricardo)
            c.execute("UPDATE ct_clientes SET whatsapp=1 WHERE sistema='restaurante' AND id='esfiharia-carol'")
            c.execute("INSERT INTO ct_migr VALUES('esfiharia-carol-wa', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='barbearia-pedro'").fetchone():   # venda de 03/12/2026: sistema personalizado
            c.execute("INSERT OR IGNORE INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante', 'barbearia-pedro', 'Barbearia do Pedro Negueba', 'Pedro Negueba', 'Personalizado · barbearia.grsoftware.com.br · só celular, entra com PIN', ?, 'acougue')", (time.time(),))
            c.execute("INSERT INTO ct_migr VALUES('barbearia-pedro', ?)", (time.time(),))
        if not c.execute("SELECT 1 FROM ct_migr WHERE id='barbearia-pedro-pin'").fetchone():   # dono com PIN padrão 1530 (ele troca em Ajustes)
            c.execute("UPDATE ct_clientes SET app_pin=1 WHERE sistema='restaurante' AND id='barbearia-pedro'")
            if not c.execute("SELECT 1 FROM ct_rest_usuarios WHERE cliente='barbearia-pedro'").fetchone():
                login, n = "pedro", 2
                while c.execute("SELECT 1 FROM ct_rest_usuarios WHERE usuario=?", (login,)).fetchone():
                    login, n = f"pedro{n}", n + 1
                c.execute("INSERT INTO ct_rest_usuarios(id, cliente, usuario, nome, perfil, senha, criado, pin) VALUES(?,?,?,?,?,?,?,?)",
                          ("r" + uuid.uuid4().hex[:10], "barbearia-pedro", login, "Pedro Negueba", "adm", lgapi.hash_senha(secrets.token_urlsafe(18)), time.time(), lgapi.hash_senha(PIN_PADRAO)))
            c.execute("INSERT INTO ct_migr VALUES('barbearia-pedro-pin', ?)", (time.time(),))
        _cache["set"] = {(r["sistema"], r["cliente"], r["usuario"]) for r in c.execute("SELECT * FROM ct_acesso WHERE bloqueado IS NOT NULL")}
        _cache["ok"] = True
    return c


def bloqueado(sistema, cliente, usuario=""):
    """True quando o cliente inteiro ou a pessoa está com o acesso cortado."""
    try:
        with lgapi._trava:
            _db()
        s = _cache["set"]
        return (sistema, str(cliente or ""), "") in s or bool(usuario) and (sistema, str(cliente or ""), str(usuario)) in s
    except Exception as e:   # nunca derruba o sistema por causa desta conferência
        print("acesso:", repr(e), flush=True)
        return False


def definir(sistema, cliente, usuario, bloquear, motivo, por):
    if sistema not in SISTEMAS or not cliente:
        return 400, {"ok": False, "erro": "Pedido inválido."}
    c = _db()
    chave = (sistema, str(cliente), str(usuario or ""))
    if bloquear:
        c.execute("INSERT OR REPLACE INTO ct_acesso VALUES(?,?,?,?,?,?)", (*chave, time.time(), str(motivo or "")[:200], por))
        _cache["set"].add(chave)
    else:
        c.execute("DELETE FROM ct_acesso WHERE sistema=? AND cliente=? AND usuario=?", chave)
        _cache["set"].discard(chave)
    # quem estava dentro sai na hora
    if bloquear and sistema == "camara":
        if lgapi.eh_camara(chave[1]):
            cc = lgapi._cam(chave[1])
            if chave[2]:
                cc.execute("DELETE FROM sessoes WHERE camara=? AND usuario_id=?", (chave[1], chave[2]))
            else:
                cc.execute("DELETE FROM sessoes WHERE camara=?", (chave[1],))
    if bloquear and sistema == "email":
        if chave[2]:
            c.execute("DELETE FROM em_sess WHERE usuario_id=?", (chave[2],))
        else:
            c.execute("DELETE FROM em_sess WHERE usuario_id IN (SELECT id FROM em_usuarios WHERE org=?)", (chave[1],))
    if bloquear and sistema == "rural" and chave[2]:
        c.execute("DELETE FROM rural_sess WHERE usuario_id=?", (chave[2],))
        try:
            import lgrural
            lgrural._avisar()
        except Exception:
            pass
    return 200, {"ok": True}


def _info(c, sistema, cliente, usuario=""):
    r = c.execute("SELECT * FROM ct_acesso WHERE sistema=? AND cliente=? AND usuario=?", (sistema, cliente, usuario)).fetchone()
    return {"bloqueado": bool(r and r["bloqueado"]), "desde": r["bloqueado"] if r else None, "motivo": (r["motivo"] if r else "") or "", "por": (r["por"] if r else "") or ""}


NOMES_CAMARA = {"neves-paulista-sp": "Câmara Municipal de Neves Paulista", "teste": "Ambiente de teste"}


ENTRADA_PAINEL = "https://painel.legislagov.com.br/painel/"   # entrada única: a pessoa escolhe a Câmara na lista


def painel_url(camara):
    """Endereço do painel de cada câmara, tirado do dominios.txt (prefere o endereço legislagov.com.br)."""
    try:
        arq = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ferramentas", "aws", "dominios.txt")
        doms = []
        for ln in open(arq, encoding="utf-8"):
            p = ln.split("#")[0].split()
            if len(p) >= 3 and p[1] == camara and p[2] in ("site", "sistema"):
                doms.append(p[0])
        doms.sort(key=lambda d: (not d.endswith(".legislagov.com.br"), d.startswith("www."), len(d)))
        return f"https://{doms[0]}/painel/" if doms else ENTRADA_PAINEL
    except OSError:
        return ""


def site_url(camara):
    """Site LegislaGov da Câmara (endereço 'site' no dominios.txt), ou '' se ainda não tem."""
    try:
        arq = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ferramentas", "aws", "dominios.txt")
        doms = [p[0] for p in (ln.split("#")[0].split() for ln in open(arq, encoding="utf-8")) if len(p) >= 3 and p[1] == camara and p[2] == "site"]
        doms.sort(key=lambda d: (d.endswith(".legislagov.com.br"), d.startswith("www."), len(d)))
        return f"https://{doms[0]}/" if doms else ""
    except OSError:
        return ""


def painel(c):
    """Tudo o que a aba "Sistemas e clientes" mostra."""
    _db()
    out = {"ok": True}
    # Câmara (painel legislativo)
    camaras = []
    for cam in lgapi.camaras_ids():
        us, pend = [], 0
        for u in lgapi.usuarios(cam):
            if u.get("pendente"):
                pend += 0 if u.get("recusado") else 1
                continue
            us.append({"id": u["id"], "nome": u.get("nome") or u["usuario"], "usuario": u["usuario"],
                       "cargo": " · ".join(x for x in (("Administrador" if u.get("perfil") == "admin" or u.get("orgao") == "ambos" else ""),
                                                        ("" if u.get("cargo") == "Administrador do sistema" else u.get("cargo") or ("" if u.get("perfil") == "admin" else u.get("perfil")) or "")) if x),
                       "cargoId": u.get("cargoId") or "", "admin": u.get("perfil") == "admin" or u.get("orgao") == "ambos", "ativo": u.get("ativo") is not False, **_info(c, "camara", cam, u["id"]),
                       **email_info(c, "camara", "camara:" + u["id"])})
        us.sort(key=lambda x: x["nome"].lower())
        ci = lgapi.camara_info(cam) or {}
        camaras.append({"id": cam, "nome": ci.get("nome") or NOMES_CAMARA.get(cam, cam), "cidade": ci.get("cidade") or "", "uf": ci.get("uf") or "",
                        "cnpj": ci.get("cnpj") or "", "ativa": bool(ci.get("ativo", 1)), "painel": painel_url(cam), "usuarios": us, "pendentes": pend,
                        "site_externo": ci.get("site_externo") or "", "site": ci.get("site_externo") or site_url(cam), **_info(c, "camara", cam)})
    out["camara"] = camaras
    # Rural (cada horta é um cliente; a suspensão da horta usa a regra que o Rural já tinha)
    try:
        import lgrural
        rc = lgrural._db()
        hortas = []
        for h in lgrural.central_hortas(rc):
            us, _ = lgrural.central_usuarios(rc, h["codigo"])
            hortas.append({"id": h["codigo"], "nome": h["nome"], "bloqueado": h["suspensa"], "desde": h["suspensaEm"], "motivo": h["motivo"],
                           "usuarios": [{"id": u["id"], "nome": u["nome"], "usuario": u["usuario"],
                                         "cargo": "Administrador da horta" if u["perfil"] == "adm" else "Vendedor" + (" · " + u["vendedor"] if u["vendedor"] else ""),
                                         "perfil": u["perfil"], "vendedorId": u["vendedorId"],
                                         "ativo": True, **_info(c, "rural", h["codigo"], u["id"]), **email_info(c, "rural", "rural:" + u["id"])} for u in us]})
        out["rural"] = hortas
    except Exception as e:
        print("acesso: rural", repr(e), flush=True)
        out["rural"] = []
    # E-mail (cada órgão é um cliente)
    try:
        orgs = []
        for o in c.execute("SELECT id, nome, dominio FROM em_orgs ORDER BY nome").fetchall():
            us = [{"id": u["id"], "nome": u["nome"], "usuario": u["usuario"], "cargo": {"admin": "Administrador do órgão"}.get(u["perfil"], u["perfil"]),
                   "ativo": True, **_info(c, "email", o["id"], u["id"])}
                  for u in c.execute("SELECT * FROM em_usuarios WHERE org=? ORDER BY nome", (o["id"],)).fetchall()]
            orgs.append({"id": o["id"], "nome": f"{o['nome']} ({o['dominio']})", "usuarios": us, **_info(c, "email", o["id"])})
        out["email"] = orgs
    except Exception:
        out["email"] = []
    # Restaurante (cada instalação é um cliente; o servidor do restaurante consulta /api/central/licenca)
    out["restaurante"] = [{"id": r["id"], "nome": r["nome"], "responsavel": r["responsavel"] or "", "obs": r["obs"] or "", "tipo": _tipo(r), "whatsapp": bool(r["whatsapp"]) if "whatsapp" in r.keys() else False, "atend": (json.loads(r["atend"]) if "atend" in r.keys() and r["atend"] else None), "ajustes": (json.loads(r["ajustes"]) if "ajustes" in r.keys() and r["ajustes"] else None),
                           "usuarios": [{"id": u["id"], "nome": u["nome"], "usuario": u["usuario"],
                                         "cargo": PERFIS_REST.get(u["perfil"], "Administrador"), "perfil": u["perfil"] if u["perfil"] in PERFIS_REST else "adm", "menus": rest_menus_de(u),
                                         "ativo": True, "ultimo": u["ultimo"],
                                         **_info(c, "restaurante", r["id"], u["id"]), **email_info(c, "restaurante", "restaurante:" + u["id"])}
                                        for u in c.execute("SELECT * FROM ct_rest_usuarios WHERE cliente=? ORDER BY nome", (r["id"],))],
                           **_info(c, "restaurante", r["id"])} for r in c.execute("SELECT * FROM ct_clientes WHERE sistema='restaurante' ORDER BY nome")]
    return out


TIPOS = {"restaurante": "Restaurante (pizzaria, lanchonete, bar…)", "acougue": "Comércio (açougue, mercearia, papelaria…)"}


def _tipo(r):
    try:
        t = r["tipo"]
    except (IndexError, KeyError):
        t = None
    return t if t in TIPOS else "restaurante"


def atend_cliente(c, cli):
    """horário de atendimento do comércio: {dias:[0=domingo..6=sábado], ini:'HH:MM', fim:'HH:MM', fora:'aviso'|'silencio'|'normal', msg}"""
    try:
        r = c.execute("SELECT atend FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
        return json.loads(r["atend"]) if r and r["atend"] else None
    except Exception:
        return None


AJ_ITENS = ["loja", "tipo", "pin", "agenda", "taxas", "cardapio", "importar", "adicionais", "garcons", "mesas", "impressora", "whats", "waTec",
            "sorteio", "fidelidade", "servico", "cozinha", "nfce", "clientes", "licenca", "aulas", "conta",
            "logo", "recibo", "codigos", "waRobo", "waSaud", "waHor"]


def ajustes_cliente(c, cli):
    try:
        r = c.execute("SELECT ajustes FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
        return json.loads(r["ajustes"]) if r and r["ajustes"] else None
    except Exception:
        return None


def limpar_ajustes(a):
    a = a if isinstance(a, dict) else {}
    bloq = sorted({str(x) for x in (a.get("bloq") or []) if str(x) in AJ_ITENS})
    md = a.get("delModo") if a.get("delModo") in ("retirada", "entrega", "ambos") else "ambos"
    return {"bloq": bloq, "delModo": md}


def limpar_atend(a):
    if not a:
        return None
    hm = lambda v: v if isinstance(v, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v) else None
    dias = sorted({int(d) for d in (a.get("dias") or []) if str(d).isdigit() and 0 <= int(d) <= 6})
    ini, fim = hm(a.get("ini")), hm(a.get("fim"))
    if not dias or not ini or not fim:
        return None
    fora = a.get("fora") if a.get("fora") in ("aviso", "silencio", "normal") else "aviso"
    hd = {}
    for k, v in (a.get("h") or {}).items() if isinstance(a.get("h"), dict) else []:
        if str(k).isdigit() and int(k) in dias and isinstance(v, (list, tuple)) and len(v) == 2 and hm(v[0]) and hm(v[1]):
            hd[str(int(k))] = [v[0], v[1]]
    out = {"dias": dias, "ini": ini, "fim": fim, "fora": fora, "msg": str(a.get("msg") or "").strip()[:400]}
    if hd:
        out["h"] = hd
    return out


def whatsapp_cliente(c, cli):
    r = c.execute("SELECT whatsapp FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
    return bool(r and r["whatsapp"])


def tipo_cliente(c, cli):
    r = c.execute("SELECT * FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
    return _tipo(r) if r else "restaurante"


def salvar_cliente(c, d):
    """Edita (com id) ou cria (sem id) um cliente do LegislaGov Restaurante / Açougue."""
    if d.get("sistema") != "restaurante":
        return 400, {"ok": False, "erro": "Pedido inválido."}
    nome = str(d.get("nome") or "").strip()[:80]
    if not nome:
        return 400, {"ok": False, "erro": "Escreva o nome do cliente."}
    tipo = d.get("tipo") if d.get("tipo") in TIPOS else "restaurante"
    resp, obs = str(d.get("responsavel") or "").strip()[:80], str(d.get("obs") or "")[:200]
    if not d.get("id"):
        import unicodedata
        base = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", nome.lower()).encode("ascii", "ignore").decode()).strip("-")[:30] or "cliente"
        cid, n = base, 2
        while c.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cid,)).fetchone():
            cid, n = f"{base}-{n}", n + 1
        c.execute("INSERT INTO ct_clientes(sistema, id, nome, responsavel, obs, criado, tipo) VALUES('restaurante',?,?,?,?,?,?)",
                  (cid, nome, resp, obs, time.time(), tipo))
        return 200, {"ok": True, "id": cid}
    c.execute("UPDATE ct_clientes SET nome=?, responsavel=?, obs=?, tipo=? WHERE sistema=? AND id=?",
              (nome, resp, obs, tipo, d["sistema"], str(d["id"])))
    return 200, {"ok": True}


# ------------------------------------------------------------------ LegislaGov Restaurante: usuários e sessões
# O restaurante roda na Amazon (CloudFront + Lambda). A Lambda manda o usuário e a senha para cá e, a cada
# poucos segundos, confere se a sessão continua valendo. Assim, cortar o acesso na Central vale na hora.
REST_DIAS = 365
SENHA_MIN = 8


def _resumo(t):
    import hashlib
    return hashlib.sha256(("rest:" + str(t)).encode()).hexdigest()


def ponte_criar(c, quem, cli):
    """Link de uso único (2 minutos) para um sócio entrar no caixa de um comércio escolhido na Central."""
    c.execute("CREATE TABLE IF NOT EXISTS ct_rest_ponte(cod TEXT PRIMARY KEY, cliente TEXT NOT NULL, quem TEXT NOT NULL, expira REAL NOT NULL)")
    c.execute("DELETE FROM ct_rest_ponte WHERE expira < ?", (time.time(),))
    cod = secrets.token_urlsafe(24)
    c.execute("INSERT INTO ct_rest_ponte VALUES(?,?,?,?)", (_resumo("ponte:" + cod), str(cli), str(quem)[:60], time.time() + 120))
    return cod


def _ponte_entrar(c, cod):
    c.execute("CREATE TABLE IF NOT EXISTS ct_rest_ponte(cod TEXT PRIMARY KEY, cliente TEXT NOT NULL, quem TEXT NOT NULL, expira REAL NOT NULL)")
    r = c.execute("SELECT * FROM ct_rest_ponte WHERE cod=?", (_resumo("ponte:" + str(cod)),)).fetchone()
    if not r or r["expira"] < time.time():
        return 401, {"ok": False, "erro": "Link de acesso vencido. Abra de novo pela Central."}
    c.execute("DELETE FROM ct_rest_ponte WHERE cod=?", (r["cod"],))
    agora, t = time.time(), secrets.token_urlsafe(32)
    c.execute("INSERT INTO ct_rest_sess VALUES(?,?,?,?,?)", (_resumo(t), "master:" + r["quem"], r["cliente"], agora + 12 * 3600, agora))
    cl = c.execute("SELECT nome FROM ct_clientes WHERE sistema='restaurante' AND id=?", (r["cliente"],)).fetchone()
    return 200, {"ok": True, "token": t, "nome": MASTERS.get(r["quem"], r["quem"]) + " (GR · suporte)", "cliente": r["cliente"],
                 "tipo": tipo_cliente(c, r["cliente"]), "perfil": "adm", "unidade": cl["nome"] if cl else r["cliente"]}


def rest_entrar(c, login, senha, tipo=None, dev=None, ip='', ua='', codigo=None, ponte=None, aceite=None):
    if ponte:
        return _ponte_entrar(c, ponte)
    login = str(login or "").strip().lower()
    pin_cli = login[4:] if login.startswith("pin:") else None
    if pin_cli is not None:   # app de celular: o cliente tem um dono só e ele entra com o PIN
        u = dono_app(c, pin_cli)
        if not u:
            return 401, {"ok": False, "erro": "Este endereço não entra com PIN. Use o usuário e a senha."}
        login = u["usuario"]
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE usuario=?", (login,)).fetchone()
    agora = time.time()
    nome_m = master(login, senha) if login in MASTERS else None
    if nome_m:   # master: entra no primeiro cliente do tipo do app aberto (restaurante ou açougue)
        tipo = tipo if tipo in TIPOS else "restaurante"
        r = c.execute("SELECT id FROM ct_clientes WHERE sistema='restaurante' AND tipo=? ORDER BY criado LIMIT 1", (tipo,)).fetchone() or \
            c.execute("SELECT id FROM ct_clientes WHERE sistema='restaurante' ORDER BY criado LIMIT 1").fetchone()
        cli = r["id"] if r else "restaurante-1"
        t = secrets.token_urlsafe(32)
        c.execute("INSERT INTO ct_rest_sess VALUES(?,?,?,?,?)", (_resumo(t), "master:" + login, cli, agora + REST_DIAS * 86400, agora))
        return 200, {"ok": True, "token": t, "nome": nome_m + " (LegislaGov)", "cliente": cli, "tipo": tipo_cliente(c, cli)}
    if not u:
        if pin_cli is None and rest_cad_esperando(c, login, senha):
            return 403, {"ok": False, "esperando": True, "erro": "Sua conta foi criada e está esperando a GR Software liberar o acesso ao seu comércio. Tente de novo mais tarde."}
        lgapi.hash_senha("x")
        return 401, {"ok": False, "erro": "Usuário ou senha incorretos."}
    if u["bloqueio"] > agora:
        return 429, {"ok": False, "erro": f"Muitas tentativas erradas. Tente de novo em {int((u['bloqueio'] - agora) // 60) + 1} minuto(s)."}
    if not (confere_pin(u, senha) if pin_cli is not None else lgapi.confere_senha(str(senha or ""), u["senha"])):
        dentro = agora - u["janela"] < 900
        falhas = (u["falhas"] if dentro else 0) + 1
        c.execute("UPDATE ct_rest_usuarios SET falhas=?, janela=?, bloqueio=? WHERE id=?",
                  (falhas, u["janela"] if dentro else agora, agora + 1800 if falhas >= 3 else 0, u["id"]))
        return (429, {"ok": False, "erro": "Muitas tentativas erradas. Espere 30 minutos e tente de novo."}) if falhas >= 3 else \
               (401, {"ok": False, "erro": "PIN errado." if pin_cli is not None else "Usuário ou senha incorretos."})
    if bloqueado("restaurante", u["cliente"], u["id"]):
        return 423, {"ok": False, "erro": MSG}
    em = email_porta(c, "restaurante", "restaurante:" + u["id"], u["nome"], codigo)
    if em:
        return em
    import lgseg
    tm = lgseg.termos_porta("restaurante", "restaurante:" + u["id"], aceite, ip, ua, f"{u['nome']} ({u['usuario']})")
    if tm:
        return tm
    cl = c.execute("SELECT nome FROM ct_clientes WHERE sistema='restaurante' AND id=?", (u["cliente"],)).fetchone()
    # app de celular (dono único, entra com PIN): o aparelho novo entra no lugar do aparelho usado há mais tempo,
    # para o dono nunca ficar trancado do lado de fora (o PIN continua protegendo)
    barra = porta(c, "restaurante", "restaurante:" + u["id"], f"{u['nome']} ({u['usuario']}) · {cl['nome'] if cl else u['cliente']}", dev, ip, ua,
                  trocar_antigo=pin_cli is not None)
    if barra:
        return barra
    t = secrets.token_urlsafe(32)
    c.execute("INSERT INTO ct_rest_sess VALUES(?,?,?,?,?)", (_resumo(t), u["id"], u["cliente"], agora + REST_DIAS * 86400, agora))
    c.execute("UPDATE ct_rest_usuarios SET falhas=0, bloqueio=0, ultimo=? WHERE id=?", (agora, u["id"]))
    c.execute("DELETE FROM ct_rest_sess WHERE expira < ?", (agora,))
    return 200, {"ok": True, "token": t, "nome": u["nome"], "cliente": u["cliente"], "tipo": tipo_cliente(c, u["cliente"]), "perfil": u["perfil"], "menus": rest_menus_de(u)}


PIN_PADRAO = "1530"


def dono_app(c, cli):
    """O dono (primeiro administrador) de um cliente que usa o app de celular com PIN."""
    k = c.execute("SELECT app_pin FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
    if not k or not k["app_pin"]:
        return None
    return c.execute("SELECT * FROM ct_rest_usuarios WHERE cliente=? ORDER BY (perfil='adm') DESC, criado LIMIT 1", (str(cli),)).fetchone()


def confere_pin(u, pin):
    pin = re.sub(r"\D", "", str(pin or ""))
    if len(pin) != 4:
        return False
    h = u["pin"] if "pin" in u.keys() else None
    return lgapi.confere_senha(pin, h) if h else pin == PIN_PADRAO


def rest_appinfo(c, cli):
    u = dono_app(c, cli)
    if not u:
        return 200, {"ok": True, "pin": False}
    k = c.execute("SELECT nome FROM ct_clientes WHERE sistema='restaurante' AND id=?", (str(cli),)).fetchone()
    return 200, {"ok": True, "pin": True, "nome": (u["nome"] or "").split(" ")[0], "loja": k["nome"] if k else ""}


def rest_atendimento(c, token, atend):
    """25/12/2026: Ajustes › WhatsApp do comércio grava o horário de atendimento do robô (o mesmo campo que a Central edita)"""
    r = c.execute("SELECT * FROM ct_rest_sess WHERE token=?", (_resumo(token),)).fetchone() if token else None
    if not r or r["expira"] < time.time():
        return 401, {"ok": False, "erro": "Entre de novo no sistema."}
    if not r["uid"].startswith("master:"):
        u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (r["uid"],)).fetchone()
        if not u or (u["perfil"] or "adm") != "adm":
            return 403, {"ok": False, "erro": "Só o administrador muda o horário de atendimento."}
    a = limpar_atend(atend) if atend else None
    if atend and not a:
        return 400, {"ok": False, "erro": "Escolha pelo menos um dia e os horários de início e fim."}
    c.execute("UPDATE ct_clientes SET atend=? WHERE sistema='restaurante' AND id=?", (json.dumps(a) if a else "", r["cliente"]))
    return 200, {"ok": True, "atend": a}


def rest_pin(c, token, atual, novo):
    r = c.execute("SELECT * FROM ct_rest_sess WHERE token=?", (_resumo(token),)).fetchone() if token else None
    if not r or r["expira"] < time.time() or r["uid"].startswith("master:"):
        return 401, {"ok": False, "erro": "Entre de novo no app."}
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (r["uid"],)).fetchone()
    if not u:
        return 401, {"ok": False, "erro": "Entre de novo no app."}
    if u["bloqueio"] > time.time():
        return 429, {"ok": False, "erro": "Muitas tentativas erradas. Espere e tente de novo."}
    if not confere_pin(u, atual):
        return 400, {"ok": False, "erro": "O PIN atual está errado."}
    novo = re.sub(r"\D", "", str(novo or ""))
    if len(novo) != 4:
        return 400, {"ok": False, "erro": "O PIN novo precisa ter 4 números."}
    c.execute("UPDATE ct_rest_usuarios SET pin=? WHERE id=?", (lgapi.hash_senha(novo), u["id"]))
    return 200, {"ok": True}


def rest_sessao(c, token):
    r = c.execute("SELECT * FROM ct_rest_sess WHERE token=?", (_resumo(token),)).fetchone() if token else None
    if not r or r["expira"] < time.time():
        return 200, {"ok": False}
    if r["uid"].startswith("master:"):
        return 200, {"ok": True, "ativo": not bloqueado("restaurante", r["cliente"]), "nome": MASTERS.get(r["uid"][7:], r["uid"][7:] or "GR") + " (GR · suporte)",
                     "cliente": r["cliente"], "tipo": tipo_cliente(c, r["cliente"]), "perfil": "adm", "gr": True}
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (r["uid"],)).fetchone()
    if not u:
        return 200, {"ok": False}
    return 200, {"ok": True, "ativo": not bloqueado("restaurante", r["cliente"], u["id"]), "nome": u["nome"], "cliente": r["cliente"],
                 "tipo": tipo_cliente(c, r["cliente"]), "perfil": u["perfil"], "menus": rest_menus_de(u)}


def rest_sair(c, token):
    c.execute("DELETE FROM ct_rest_sess WHERE token=?", (_resumo(token),))
    return 200, {"ok": True}


def rest_criar(c, d):
    cli = str(d.get("cliente") or "")
    if not c.execute("SELECT 1 FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone():
        return 404, {"ok": False, "erro": "Cliente não encontrado."}
    nome, login, senha = str(d.get("nome") or "").strip()[:60], str(d.get("usuario") or "").strip().lower(), str(d.get("senha") or "")
    if not nome or not re.fullmatch(r"[a-z0-9._@-]{2,40}", login):
        return 400, {"ok": False, "erro": "Preencha o nome e um usuário sem espaços (letras, números, ponto)."}
    if not str(senha or "").strip():
        return 400, {"ok": False, "erro": "Escreva a senha."}   # criada pela GR na Central: qualquer senha (pedido do Ricardo, 17/12/2026)
    if c.execute("SELECT 1 FROM ct_rest_usuarios WHERE usuario=?", (login,)).fetchone():
        return 409, {"ok": False, "erro": "Este usuário já existe. Escolha outro."}
    perfil = d.get("perfil") if d.get("perfil") in PERFIS_REST else "adm"
    if str(d.get("email") or "").strip() and not email_ok(d.get("email")):
        return 400, {"ok": False, "erro": "E-mail inválido."}
    uid = "r" + uuid.uuid4().hex[:10]
    c.execute("INSERT INTO ct_rest_usuarios(id, cliente, usuario, nome, perfil, senha, criado) VALUES(?,?,?,?,?,?,?)",
              (uid, cli, login, nome, perfil, lgapi.hash_senha(senha), time.time()))
    if str(d.get("email") or "").strip():
        email_definir(c, "restaurante", "restaurante:" + uid, d.get("email"))
    if isinstance(d.get("menus"), list) and d.get("menus"):
        rest_menus(c, uid, d.get("menus"))
    return 200, {"ok": True, "id": uid}


PERFIS_REST = {"adm": "Administrador", "caixa": "Caixa", "garcom": "Garçom"}
# telas do caixa que a GR libera por usuário (Central › Clientes e usuários › Menus). Lista vazia/None = todas.
MENUS_REST = {"inicio": "Início", "mesas": "Caixa e mesas", "movimento": "Movimento (abrir e fechar o caixa)", "historico": "Histórico de vendas",
              "cozinha": "Cozinha", "pedidos": "Pedidos", "clientes": "Clientes", "agenda": "Agenda", "whats": "WhatsApp",
              "produtos": "Produtos", "estoque": "Estoque", "cardapio": "Cardápio digital", "listas": "Listas",
              "relatorios": "Relatórios e financeiro", "sorteio": "Sorteio", "config": "Ajustes",
              # Quitanda / hortifrúti e assinaturas (30/12/2026)
              "qped": "Pedidos da loja online", "qsep": "Separação", "qent": "Entregas", "assinantes": "Assinantes", "qplan": "Planos e cestas",
              "qcal": "Calendário de entregas", "qcomp": "Compras e fornecedores", "qperd": "Perdas e validade", "qfin": "Financeiro", "qrel": "Relatórios da quitanda"}


def rest_menus_de(u):
    try:
        v = json.loads(u["menus"]) if "menus" in u.keys() and u["menus"] else None
        return [m for m in v if m in MENUS_REST] if isinstance(v, list) else None
    except Exception:
        return None


def rest_menus(c, uid, menus):
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (str(uid),)).fetchone()
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    if menus is None or (isinstance(menus, list) and set(menus) >= set(MENUS_REST)):
        val = None
    elif isinstance(menus, list):
        ms = [m for m in MENUS_REST if m in menus]
        if not ms:
            return 400, {"ok": False, "erro": "Marque pelo menos uma tela."}
        val = json.dumps(ms)
    else:
        return 400, {"ok": False, "erro": "Lista de telas inválida."}
    c.execute("UPDATE ct_rest_usuarios SET menus=? WHERE id=?", (val, u["id"]))
    c.execute("DELETE FROM ct_rest_sess WHERE uid=?", (u["id"],))   # entra de novo já com as telas novas
    return 200, {"ok": True, "nome": u["nome"], "menus": json.loads(val) if val else None}


def rest_perfil(c, uid, perfil):
    if perfil not in PERFIS_REST:
        return 400, {"ok": False, "erro": "Função inválida."}
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (str(uid),)).fetchone()
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    c.execute("UPDATE ct_rest_usuarios SET perfil=? WHERE id=?", (perfil, u["id"]))
    c.execute("DELETE FROM ct_rest_sess WHERE uid=?", (u["id"],))   # entra de novo já com a função nova
    return 200, {"ok": True, "nome": u["nome"], "perfil": PERFIS_REST[perfil]}


def rest_senha(c, uid, senha):
    if not str(senha or "").strip():
        return 400, {"ok": False, "erro": "Escreva a senha."}   # criada pela GR na Central: qualquer senha (pedido do Ricardo, 17/12/2026)
    u = c.execute("SELECT * FROM ct_rest_usuarios WHERE id=?", (str(uid),)).fetchone()
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    c.execute("UPDATE ct_rest_usuarios SET senha=?, pin=NULL, falhas=0, bloqueio=0 WHERE id=?", (lgapi.hash_senha(senha), u["id"]))   # PIN volta ao padrão 1530
    c.execute("DELETE FROM ct_rest_sess WHERE uid=?", (u["id"],))   # sai de todos os aparelhos
    return 200, {"ok": True, "usuario": u["usuario"]}


def rest_excluir(c, uid):
    c.execute("DELETE FROM ct_rest_sess WHERE uid=?", (str(uid),))
    c.execute("DELETE FROM ct_rest_usuarios WHERE id=?", (str(uid),))
    return 200, {"ok": True}


# ------------------------------------------------------------------ usuário master (Ricardo)
# O usuário "ricardo" entra em TODOS os sistemas (Câmara, Central, Rural, Restaurante, E-mails e os próximos)
# com a mesma senha do painel da Câmara de Neves Paulista. Não há cópia da senha: cada sistema confere,
# na hora, contra o resumo (PBKDF2) guardado na Câmara. Trocou a senha lá, vale em todos.
MASTERS = {"ricardo": "Ricardo Saravalli"}
CAMARA_MASTER = "neves-paulista-sp"
_tent_master = {}


def master(login, senha):
    """Nome do master quando o usuário e a senha conferem; senão None. 5 erros em 15 min → espera 30 min."""
    login = str(login or "").strip().lower()
    if login not in MASTERS:
        return None
    agora = time.time()
    t = [x for x in _tent_master.get(login, []) if agora - x < 1800]
    if len([x for x in t if agora - x < 900]) >= 5:
        return None
    try:
        r = lgapi._cam(CAMARA_MASTER).execute("SELECT senha FROM usuarios WHERE camara=? AND lower(usuario)=?", (CAMARA_MASTER, login)).fetchone()
        ok = bool(r and str(r["senha"]).startswith("pbkdf2$") and lgapi.confere_senha(str(senha or ""), r["senha"]))
    except Exception:
        ok = False
    if ok:
        _tent_master.pop(login, None)
        return MASTERS[login]
    t.append(agora)
    _tent_master[login] = t
    return None


def master_hash(login):
    r = lgapi._cam(CAMARA_MASTER).execute("SELECT senha FROM usuarios WHERE camara=? AND lower(usuario)=?", (CAMARA_MASTER, str(login).lower())).fetchone()
    return r["senha"] if r else None


# ------------------------------------------------------------------ aparelhos autorizados (pedido de 20/11/2026)
# Cada computador/celular recebe uma marca (cookie lg_dev ou id do app) na primeira vez. Cada usuário pode ter
# 16/12/2026: sem limite (LIMITE_APARELHOS fica só como informação antiga); todo aparelho entra e fica registrado;
# a GR ainda pode recusar um aparelho na Central (Segurança › Aparelhos). Todo acesso fica registrado com IP, aparelho e horário.
# O usuário master (Ricardo) não tem limite.
LIMITE_APARELHOS = 3
_ap = {"ok": False}


def _apdb(c):
    if not _ap["ok"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS ct_aparelhos(sistema TEXT NOT NULL, conta TEXT NOT NULL, dev TEXT NOT NULL, rotulo TEXT, nome TEXT, ip TEXT, ua TEXT,
            primeiro REAL, ultimo REAL, status TEXT NOT NULL DEFAULT 'ok', PRIMARY KEY(sistema, conta, dev));
        CREATE TABLE IF NOT EXISTS ct_acessos(id INTEGER PRIMARY KEY AUTOINCREMENT, sistema TEXT, conta TEXT, rotulo TEXT, dev TEXT, nome TEXT,
            ip TEXT, quando REAL, resultado TEXT);
        """)
        _ap["ok"] = True
    return c


def nome_aparelho(ua):
    ua = str(ua or "")
    so = ("iPhone" if "iPhone" in ua else "iPad" if "iPad" in ua else "Celular Android" if "Android" in ua and "Mobile" in ua
          else "Tablet Android" if "Android" in ua else "Computador Windows" if "Windows" in ua else "Mac" if "Macintosh" in ua
          else "Linux" if "Linux" in ua else "Aparelho")
    nav = ("Edge" if "Edg/" in ua else "Opera" if "OPR/" in ua else "Samsung Internet" if "SamsungBrowser" in ua else "Chrome" if "Chrome/" in ua
           else "Firefox" if "Firefox/" in ua else "Safari" if "Safari/" in ua else "")
    return so + (" · " + nav if nav else "")


def dev_valido(dev):
    dev = str(dev or "")
    return dev if re.fullmatch(r"[A-Za-z0-9_-]{16,64}", dev) else ""


def porta(c, sistema, conta, rotulo, dev, ip, ua, trocar_antigo=False):
    """Confere o aparelho no login. Devolve None se pode entrar, ou (código, resposta) se não pode.
    trocar_antigo: no limite, o aparelho novo entra e o usado há mais tempo sai (apps de dono único com PIN)."""
    _apdb(c)
    agora, dev = time.time(), dev_valido(dev)
    nome = nome_aparelho(ua)
    if not dev:   # app antigo sem marca: registra o acesso, não barra (o app novo sempre manda)
        c.execute("INSERT INTO ct_acessos(sistema, conta, rotulo, dev, nome, ip, quando, resultado) VALUES(?,?,?,?,?,?,?,?)",
                  (sistema, conta, rotulo, "", nome, ip, agora, "entrou (app antigo, sem marca)"))
        return None
    r = c.execute("SELECT * FROM ct_aparelhos WHERE sistema=? AND conta=? AND dev=?", (sistema, conta, dev)).fetchone()
    res, bloq = "entrou", None
    # 16/12/2026 (pedido do Ricardo): sem limite de aparelhos — entra de qualquer lugar só com usuário e senha.
    # Só continua barrado o aparelho que a GR recusou de propósito na Central (Segurança › Aparelhos).
    if r and r["status"] == "recusado":
        res, bloq = "recusado", "Este aparelho foi recusado para este usuário. Fale com a GR Software."
        c.execute("UPDATE ct_aparelhos SET ultimo=?, ip=? WHERE sistema=? AND conta=? AND dev=?", (agora, ip, sistema, conta, dev))
    elif r:
        if r["status"] != "ok":
            res = "entrou (aparelho liberado: sem limite de aparelhos)"
        c.execute("UPDATE ct_aparelhos SET status='ok', ultimo=?, ip=?, ua=?, nome=?, rotulo=? WHERE sistema=? AND conta=? AND dev=?",
                  (agora, ip, str(ua)[:300], nome, rotulo, sistema, conta, dev))
    else:
        c.execute("INSERT INTO ct_aparelhos VALUES(?,?,?,?,?,?,?,?,?,'ok')", (sistema, conta, dev, rotulo, nome, ip, str(ua)[:300], agora, agora))
        res = "entrou (aparelho novo)"
    c.execute("INSERT INTO ct_acessos(sistema, conta, rotulo, dev, nome, ip, quando, resultado) VALUES(?,?,?,?,?,?,?,?)",
              (sistema, conta, rotulo, dev, nome, ip, agora, res))
    c.execute("DELETE FROM ct_acessos WHERE quando < ?", (agora - 190 * 86400,))   # Marco Civil, art. 15: guardar 6 meses
    if bloq:
        return 403, {"ok": False, "aparelho": True, "erro": bloq}
    return None


def aparelho_ok(c, sistema, conta, dev):
    """Para conferir sessões já abertas: o aparelho continua liberado?"""
    _apdb(c)
    dev = dev_valido(dev)
    if not dev:
        return True
    r = c.execute("SELECT status FROM ct_aparelhos WHERE sistema=? AND conta=? AND dev=?", (sistema, conta, dev)).fetchone()
    return not r or r["status"] != "recusado"


def aparelhos_lista(c):
    _apdb(c)
    ap = [dict(r) for r in c.execute("SELECT sistema, conta, dev, rotulo, nome, ip, primeiro, ultimo, status FROM ct_aparelhos ORDER BY ultimo DESC")]
    ac = [dict(r) for r in c.execute("SELECT sistema, conta, rotulo, dev, nome, ip, quando, resultado FROM ct_acessos ORDER BY id DESC LIMIT 300")]
    return {"ok": True, "limite": LIMITE_APARELHOS, "aparelhos": ap, "acessos": ac,
            "pendentes": sum(1 for a in ap if a["status"] == "pendente")}


def aparelhos_pendentes(c):
    try:
        _apdb(c)
        return c.execute("SELECT COUNT(*) FROM ct_aparelhos WHERE status='pendente'").fetchone()[0]
    except Exception:
        return 0


def _matar_sessoes(c, sistema, conta):
    uid = conta.split(":", 1)[1] if ":" in conta else conta
    try:
        if sistema == "restaurante":
            c.execute("DELETE FROM ct_rest_sess WHERE uid=?", (uid,))
        elif sistema == "rural":
            c.execute("DELETE FROM rural_sess WHERE usuario_id=?", (uid,))
        elif sistema == "email":
            c.execute("DELETE FROM em_sess WHERE usuario_id=?", (uid,))
    except Exception as e:
        print("aparelhos: encerrar sessões", sistema, repr(e), flush=True)


def aparelho_acao(c, d):
    _apdb(c)
    sis, conta, dev, acao = str(d.get("sistema") or ""), str(d.get("conta") or ""), str(d.get("dev") or ""), d.get("acao")
    r = c.execute("SELECT * FROM ct_aparelhos WHERE sistema=? AND conta=? AND dev=?", (sis, conta, dev)).fetchone()
    if not r:
        return 404, {"ok": False, "erro": "Aparelho não encontrado."}
    if acao == "liberar":
        c.execute("UPDATE ct_aparelhos SET status='ok' WHERE sistema=? AND conta=? AND dev=?", (sis, conta, dev))
    elif acao == "recusar":
        c.execute("UPDATE ct_aparelhos SET status='recusado' WHERE sistema=? AND conta=? AND dev=?", (sis, conta, dev))
        _matar_sessoes(c, sis, conta)
    elif acao == "remover":   # tira da lista: se voltar, conta como aparelho novo
        c.execute("DELETE FROM ct_aparelhos WHERE sistema=? AND conta=? AND dev=?", (sis, conta, dev))
        _matar_sessoes(c, sis, conta)
    else:
        return 400, {"ok": False, "erro": "Ação inválida."}
    return 200, {"ok": True, "rotulo": r["rotulo"], "nome": r["nome"]}


def dev_do_pedido(h):
    """Marca do aparelho pelo cookie lg_dev (sistemas no nosso servidor). Cria uma nova se não houver."""
    ck = h.headers.get("Cookie", "") or ""
    m = re.search(r"(?:^|;\s*)lg_dev=([A-Za-z0-9_-]{16,64})", ck)
    if m:
        return m.group(1)
    d = secrets.token_urlsafe(24)
    h._lg_cookie = f"lg_dev={d}; Path=/; Max-Age=157680000; HttpOnly; Secure; SameSite=Lax"
    return d


def porta_login(c, h, sistema, cod, r, ip, rotulo_fn, resumo_fn, codigo=None, aceite=None):
    """Chamado depois de um login 200: confere o aparelho; se não puder, desfaz a sessão e devolve o recusa."""
    if cod != 200 or not r.get("token"):
        return cod, r
    s = r.get("sessao") or {}
    uid = s.get("uid") or s.get("id")
    if not uid or str(uid).startswith("master:") or str(s.get("usuario", "")) in MASTERS:
        return cod, r
    import lgseg
    barra = email_porta(c, sistema, f"{sistema}:{uid}", s.get("nome") or s.get("usuario") or "", codigo) or \
        lgseg.termos_porta(sistema, f"{sistema}:{uid}", aceite, ip, h.headers.get("User-Agent", ""), rotulo_fn(s)) or \
        porta(c, sistema, f"{sistema}:{uid}", rotulo_fn(s), dev_do_pedido(h), ip, h.headers.get("User-Agent", ""))
    if barra:
        tabela, col = {"rural": ("rural_sess", "token"), "email": ("em_sess", "token")}[sistema]
        c.execute(f"DELETE FROM {tabela} WHERE {col}=?", (resumo_fn(r["token"]),))
        return barra
    return cod, r


# ------------------------------------------------------------------ usuários da Câmara criados pela Central (20/11/2026)
CARGOS_CAMARA = [  # mesmos cargos do painel (painel/lgcg-cargos.js)
    {"id": "vereador", "nome": "Vereador(a)", "perfil": "usuario", "setor": "Gabinete", "unico": False},
    {"id": "procurador", "nome": "Procurador(a) Legislativo", "perfil": "procurador", "setor": "Procuradoria Legislativa", "unico": True},
    {"id": "diretora", "nome": "Diretor(a) de Secretaria", "perfil": "secretaria", "setor": "Secretaria Legislativa", "unico": True},
    {"id": "contabil", "nome": "Técnico(a) Contábil", "perfil": "financeiro", "setor": "Contabilidade", "unico": True},
    {"id": "tesoureira", "nome": "Tesoureiro(a)", "perfil": "financeiro", "setor": "Tesouraria", "unico": True},
    {"id": "ouvidor", "nome": "Ouvidor(a)", "perfil": "ouvidor", "setor": "Ouvidoria", "unico": False},
    {"id": "licitacao", "nome": "Agente de contratação / Pregoeiro(a)", "perfil": "licitacao", "setor": "Licitações e Contratos", "unico": False},
    {"id": "servidor", "nome": "Servidor(a)", "perfil": "servidor", "setor": "", "unico": False},
]


def _cargo(cid):
    return next((x for x in CARGOS_CAMARA if x["id"] == cid), None)


def _cargo_ocupado(camara, cid, menos=None):
    if not (_cargo(cid) or {}).get("unico"):
        return False
    return any(u.get("cargoId") == cid and u["id"] != menos and (u.get("ativo") is not False or u.get("pendente")) for u in lgapi.usuarios(camara))


def camara_criar(c, d, por):
    cam, nome, login = str(d.get("camara") or ""), str(d.get("nome") or "").strip()[:120], str(d.get("usuario") or "").strip()
    senha, cg, adm = str(d.get("senha") or ""), _cargo(str(d.get("cargoId") or "")), bool(d.get("admin"))
    if not lgapi.eh_camara(cam):
        return 404, {"ok": False, "erro": "Câmara não encontrada."}
    lgapi.semear(cam)
    cc = lgapi._cam(cam)
    if not nome or not re.fullmatch(r"[\w.\-]{3,30}", login):
        return 400, {"ok": False, "erro": "Preencha o nome e um usuário de 3 a 30 letras ou números, sem espaços."}
    if not str(senha or "").strip():
        return 400, {"ok": False, "erro": "Escreva a senha."}   # criada pela GR na Central: qualquer senha (pedido do Ricardo, 17/12/2026)
    if not cg and not adm:
        return 400, {"ok": False, "erro": "Escolha o cargo (ou marque que é administrador)."}
    if cc.execute("SELECT 1 FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (cam, login)).fetchone():
        return 409, {"ok": False, "erro": "Este usuário já existe nesta Câmara."}
    if cg and _cargo_ocupado(cam, cg["id"]):
        return 409, {"ok": False, "erro": f"Já existe um usuário ativo no cargo {cg['nome']} (é um cargo único)."}
    cg = cg or {"id": "", "nome": "Administrador do sistema", "setor": "", "perfil": "admin"}
    dados = {"usuario": login, "nome": nome, "cargoId": cg["id"], "cargo": cg["nome"], "setor": cg["setor"],
             "perfil": "admin" if adm else cg["perfil"], "orgao": "cam", "municipio": lgapi.municipio_da_camara(cam),
             "ativo": True, "pendente": False, "criadoEm": lgapi.agora(), "trocarSenha": not adm}   # administrador não é obrigado a trocar no 1º acesso
    if str(d.get("email") or "").strip() and not email_ok(d.get("email")):
        return 400, {"ok": False, "erro": "E-mail inválido."}
    novo_id = lgapi._criar_usuario(cam, dados, senha)
    if str(d.get("email") or "").strip():
        email_definir(c, "camara", "camara:" + novo_id, d.get("email"))
        lgapi._gravar_dados_usuario(novo_id, lambda x: x.update({"email": email_ok(d.get("email"))}))
    lgapi.registrar(cam, por, "Usuário criado pela GR Central", f"{login} · {cg['nome']}{' · administrador' if adm and cg['id'] else ''}")
    return 200, {"ok": True}


def camara_editar(c, d, por):
    uid, cam = str(d.get("id") or ""), str(d.get("camara") or "")
    u = next((x for x in lgapi.usuarios(cam) if x["id"] == uid), None)
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    cg = _cargo(str(d.get("cargoId") or u.get("cargoId") or ""))
    adm = bool(d.get("admin"))
    if cg and cg["id"] != u.get("cargoId") and _cargo_ocupado(cam, cg["id"], uid):
        return 409, {"ok": False, "erro": f"Já existe um usuário ativo no cargo {cg['nome']} (é um cargo único)."}

    def muda(x):
        if cg:
            x.update({"cargoId": cg["id"], "cargo": cg["nome"], "setor": x.get("setor") or cg["setor"]})
        x["perfil"] = "admin" if adm else ((cg or {}).get("perfil") or ("usuario" if x.get("perfil") == "admin" else x.get("perfil") or "usuario"))
    lgapi._gravar_dados_usuario(uid, muda)
    lgapi._marcar_usuarios(cam)
    lgapi._cam(cam).execute("DELETE FROM sessoes WHERE usuario_id=?", (uid,))   # entra de novo já com o cargo novo
    lgapi.registrar(cam, por, "Cargo alterado pela GR Central", f"{u['usuario']} · {(cg or {}).get('nome', '')}{' · administrador' if adm else ''}")
    return 200, {"ok": True}


def camara_senha(c, d, por):
    uid, cam, senha = str(d.get("id") or ""), str(d.get("camara") or ""), str(d.get("senha") or "")
    if not str(senha or "").strip():
        return 400, {"ok": False, "erro": "Escreva a senha."}   # criada pela GR na Central: qualquer senha (pedido do Ricardo, 17/12/2026)
    u = next((x for x in lgapi.usuarios(cam) if x["id"] == uid), None)
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    cc = lgapi._cam(cam)
    cc.execute("UPDATE usuarios SET senha=? WHERE id=?", (lgapi.hash_senha(senha), uid))

    def muda(x):
        if x.get("perfil") == "admin":   # administrador não é obrigado a trocar
            x.pop("trocarSenha", None)
        else:
            x["trocarSenha"] = True
        x.pop("bloqueada", None)
        x.pop("falhasSenha", None)
    lgapi._gravar_dados_usuario(uid, muda)
    cc.execute("DELETE FROM sessoes WHERE usuario_id=?", (uid,))
    lgapi.registrar(cam, por, "Senha nova dada pela GR Central", u["usuario"])
    return 200, {"ok": True, "usuario": u["usuario"]}


# ------------------------------------------------------------------ confirmação de e-mail (21/11/2026)
# Usuário criado pela Central com e-mail: no primeiro acesso (e sempre que o e-mail mudar) recebe um código de 6 números
# e só entra depois de digitar o código. Quem não tem e-mail cadastrado entra como antes.
REMETENTE_EMAIL = {"camara": None}   # None = remetente padrão do LegislaGov; os outros saem como GR Software
NOME_SIS = {"restaurante": "GR Restaurante / Açougue", "rural": "GR Rural", "email": "Painel de e-mails", "camara": "LegislaGov"}


def _emdb(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ct_email(sistema TEXT NOT NULL, conta TEXT NOT NULL, email TEXT NOT NULL, confirmado REAL,
                 cod TEXT, expira REAL, tentativas INTEGER DEFAULT 0, enviado REAL, PRIMARY KEY(sistema, conta))""")
    return c


def email_ok(e):
    e = str(e or "").strip().lower()
    return e if re.fullmatch(r"[^@\s]{1,64}@[^@\s]+\.[a-z]{2,}", e) and len(e) <= 120 else ""


def mascara_email(e):
    u, _, d = e.partition("@")
    return (u[:2] + "•" * max(1, len(u) - 2)) + "@" + d


def email_definir(c, sistema, conta, email):
    """Guarda (ou troca) o e-mail do usuário. Vazio = tira. E-mail novo precisa ser confirmado no próximo acesso."""
    _emdb(c)
    e = email_ok(email)
    if not str(email or "").strip():
        c.execute("DELETE FROM ct_email WHERE sistema=? AND conta=?", (sistema, conta))
        return 200, {"ok": True}
    if not e:
        return 400, {"ok": False, "erro": "E-mail inválido."}
    r = c.execute("SELECT email FROM ct_email WHERE sistema=? AND conta=?", (sistema, conta)).fetchone()
    if r and r["email"] == e:
        return 200, {"ok": True}
    c.execute("INSERT OR REPLACE INTO ct_email(sistema, conta, email, confirmado, tentativas) VALUES(?,?,?,NULL,0)", (sistema, conta, e))
    return 200, {"ok": True}


def email_info(c, sistema, conta):
    _emdb(c)
    r = c.execute("SELECT email, confirmado FROM ct_email WHERE sistema=? AND conta=?", (sistema, conta)).fetchone()
    return {"email": r["email"], "emailOk": bool(r["confirmado"])} if r else {"email": "", "emailOk": False}


def _hash_cod(conta, cod):
    import hashlib
    return hashlib.sha256(f"{conta}|{cod}".encode()).hexdigest()


def email_porta(c, sistema, conta, nome, codigo):
    """No login, depois da senha certa. None = pode entrar; senão (403, resposta pedindo o código)."""
    _emdb(c)
    r = c.execute("SELECT * FROM ct_email WHERE sistema=? AND conta=?", (sistema, conta)).fetchone()
    if not r or r["confirmado"]:
        return None
    agora, codigo = time.time(), re.sub(r"\D", "", str(codigo or ""))
    base = {"ok": False, "precisaCodigo": True, "email": mascara_email(r["email"])}
    if codigo:
        if r["cod"] and (r["expira"] or 0) > agora and (r["tentativas"] or 0) < 5 and secrets.compare_digest(_hash_cod(conta, codigo), r["cod"]):
            c.execute("UPDATE ct_email SET confirmado=?, cod=NULL, expira=NULL, tentativas=0 WHERE sistema=? AND conta=?", (agora, sistema, conta))
            return None
        c.execute("UPDATE ct_email SET tentativas=COALESCE(tentativas,0)+1 WHERE sistema=? AND conta=?", (sistema, conta))
        if (r["tentativas"] or 0) + 1 >= 5 or (r["expira"] or 0) <= agora:
            c.execute("UPDATE ct_email SET cod=NULL, expira=NULL WHERE sistema=? AND conta=?", (sistema, conta))
            return 403, {**base, "erro": "Código vencido ou com muitas tentativas. Toque em Entrar de novo para receber um código novo."}
        return 403, {**base, "erro": "Código errado. Confira no e-mail e digite de novo."}
    if r["cod"] and (r["expira"] or 0) > agora and agora - (r["enviado"] or 0) < 60:
        return 403, {**base, "erro": f"Enviamos um código de 6 números para {base['email']}. Digite o código para entrar."}
    cod = f"{secrets.randbelow(10 ** 6):06d}"
    c.execute("UPDATE ct_email SET cod=?, expira=?, enviado=?, tentativas=0 WHERE sistema=? AND conta=?",
              (_hash_cod(conta, cod), agora + 15 * 60, agora, sistema, conta))
    import lgenvio
    sis = NOME_SIS.get(sistema, "GR Software")
    texto = (f"Olá, {nome}!\n\nSeu código para confirmar o e-mail e entrar no {sis} é:\n\n    {cod}\n\n"
             "Ele vale por 15 minutos. Copie e cole na tela de entrada.\n\n"
             "Se não foi você que tentou entrar, ignore este e-mail e avise o administrador.\n\n— "
             + ("LegislaGov" if sistema == "camara" else "GR Software · grsoftware.com.br"))
    ok = lgenvio.enviar(r["email"], f"{cod} é o seu código de confirmação — {sis}", texto,
                        None if sistema == "camara" else lgenvio.REMETENTE_GR)
    if not ok:
        return 503, {**base, "erro": "Não conseguimos enviar o código agora. Tente de novo em alguns minutos."}
    return 403, {**base, "erro": f"Enviamos um código de 6 números para {base['email']}. Digite o código para entrar."}


def email_admin(c, d):
    sis, uid = str(d.get("sistema") or ""), str(d.get("id") or "")
    if sis not in ("restaurante", "rural", "camara") or not re.fullmatch(r"[A-Za-z0-9_:.-]{1,80}", uid):
        return 400, {"ok": False, "erro": "Pedido inválido."}
    cod, r = email_definir(c, sis, f"{sis}:{uid}", d.get("email"))
    if cod == 200 and sis == "camara" and email_ok(d.get("email")):
        try:
            lgapi._gravar_dados_usuario(uid, lambda x: x.update({"email": email_ok(d.get("email"))}))
        except Exception:
            pass
    return cod, r


# Quem está conectado (Central → Conectados). O GR Comércio confere a sessão pelo servidor dele (a cada ~15 s),
# então aqui não chega o endereço nem o navegador de quem usa: cada login conta como um aparelho.
import lgpresenca as _pres
_rest_sessao_sem_presenca = rest_sessao


def rest_sessao(c, token):
    st, d = _rest_sessao_sem_presenca(c, token)
    try:
        if d.get("ok") and token:
            r = c.execute("SELECT uid FROM ct_rest_sess WHERE token=?", (_resumo(token),)).fetchone()
            if r:
                _pres.marcar("comercio", d.get("cliente"), r["uid"], d.get("nome", ""), "", token, ip="", ua="")
    except Exception:
        pass
    return st, d


# ------------------------------------------------------------------ Central › LegislaGov › Gerenciar usuários (04/12/2026)
AREAS_LG = ["legislativo", "procuradoria", "vereador", "transparencia", "site", "ouvidoria", "licitacoes"]


def _mascara_cpf(c):
    d = re.sub(r"\D", "", str(c or ""))
    return f"***.{d[3:6]}.{d[6:9]}-**" if len(d) == 11 else ""


def _areas_mapa(cam):
    r = lgapi._cam(cam).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgt_areas_v1'", (cam,)).fetchone()
    try:
        m = json.loads(r["valor"]) if r and r["valor"] else {}
    except Exception:
        m = {}
    return m if isinstance(m, dict) else {}


def camara_lista(c, d):
    """Todos os usuários da Câmara (inclusive os que esperam aprovação), com cargo, e-mail, Google e painéis."""
    cam = str(d.get("camara") or "")
    if not lgapi.eh_camara(cam):
        return 404, {"ok": False, "erro": "Câmara não encontrada."}
    lgapi.semear(cam)
    m = _areas_mapa(cam)
    out = []
    for u in lgapi.usuarios(cam):
        q = lgapi.Quem(cam, u)
        perfil = q.perfil
        login = str(u.get("usuario") or "").lower()
        out.append({"id": u["id"], "nome": u.get("nome") or u["usuario"], "usuario": u["usuario"], "cargo": u.get("cargo") or "", "cargoId": u.get("cargoId") or "",
                    "email": u.get("email") or "", "emailConfirmado": bool(u.get("emailConfirmado")), "cpf": _mascara_cpf(u.get("cpf")),
                    "google": bool(u.get("googleSub")), "pendente": bool(u.get("pendente")), "recusado": bool(u.get("recusado")),
                    "ativo": u.get("ativo") is not False, "admin": perfil == "adm", "gr": u.get("orgao") == "ambos" or str(u.get("id", "")).startswith(("usr-ricardo-", "usr-geraldo-")),
                    "perfil": perfil, "criadoEm": u.get("criadoEm") or "", "trocarSenha": bool(u.get("trocarSenha")),
                    "areas": {a: v for a, v in (m.get(login) or {}).items() if a in AREAS_LG},
                    "padrao": {a: lgapi.PERFIS_AREAS.get(perfil, lgapi.PERFIS_AREAS["servidor"]).get(a, "nenhum") for a in AREAS_LG},
                    **_info(c, "camara", cam, u["id"])})
    out.sort(key=lambda x: (not x["pendente"], x["gr"], x["nome"].lower()))
    ci = lgapi.camara_info(cam) or {}
    return 200, {"ok": True, "camara": {"id": cam, "nome": ci.get("nome") or cam, "painel": painel_url(cam)}, "usuarios": out, "areas": AREAS_LG}


def camara_aprovar(c, d, por):
    cam, uid = str(d.get("camara") or ""), str(d.get("id") or "")
    u = next((x for x in lgapi.usuarios(cam) if x["id"] == uid), None)
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    aprovar = d.get("acao") != "recusar"
    cg = _cargo(str(d.get("cargoId") or u.get("cargoId") or ""))
    if aprovar and cg and cg["unico"] and _cargo_ocupado(cam, cg["id"], uid):
        return 409, {"ok": False, "erro": f"Já existe um usuário ativo no cargo {cg['nome']} (é um cargo único). Escolha outro cargo."}

    def muda(x):
        x.pop("pendente", None)
        if aprovar:
            x["ativo"] = True
            x.pop("recusado", None)
            if cg:
                x.update({"cargoId": cg["id"], "cargo": cg["nome"], "setor": x.get("setor") or cg["setor"], "perfil": cg["perfil"] if x.get("perfil") != "admin" else "admin"})
            x["aprovadoEm"], x["aprovadoPor"] = lgapi.agora(), por
        else:
            x["ativo"], x["recusado"] = False, True
    lgapi._gravar_dados_usuario(uid, muda)
    lgapi._marcar_usuarios(cam)
    lgapi.registrar(cam, por, "Cadastro aprovado pela GR Central" if aprovar else "Cadastro recusado pela GR Central", u["usuario"])
    return 200, {"ok": True}


def camara_areas(c, d, por):
    """Painéis que a pessoa vê: grava só o que é diferente do padrão do cargo (Áreas e acessos do painel)."""
    cam, uid = str(d.get("camara") or ""), str(d.get("id") or "")
    u = next((x for x in lgapi.usuarios(cam) if x["id"] == uid), None)
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    perfil = lgapi.Quem(cam, u).perfil
    padrao = lgapi.PERFIS_AREAS.get(perfil, lgapi.PERFIS_AREAS["servidor"])
    novo = {}
    for a, v in (d.get("areas") or {}).items():
        if a in AREAS_LG and v in ("edicao", "consulta", "nenhum") and v != padrao.get(a, "nenhum"):
            novo[a] = v
    login = str(u["usuario"]).lower()
    with lgapi._trava:
        m = _areas_mapa(cam)
        atual = {k: v for k, v in (m.get(login) or {}).items() if k not in AREAS_LG}   # áreas que esta tela não mostra (ex.: financeiro)
        atual.update(novo)
        if atual:
            m[login] = atual
        else:
            m.pop(login, None)
        lgapi.gravar(cam, "lgt_areas_v1", json.dumps(m, ensure_ascii=False), None, por)
    lgapi.registrar(cam, por, "Painéis do usuário alterados pela GR Central", f"{u['usuario']}: " + (", ".join(f"{k}={v}" for k, v in novo.items()) or "padrão do cargo"))
    return 200, {"ok": True}


def camara_link(c, d, por):
    """Manda para o e-mail da pessoa o link para criar uma senha nova (vale 1 hora)."""
    cam, uid = str(d.get("camara") or ""), str(d.get("id") or "")
    u = next((x for x in lgapi.usuarios(cam) if x["id"] == uid), None)
    if not u:
        return 404, {"ok": False, "erro": "Usuário não encontrado."}
    email = str(u.get("email") or "").strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return 400, {"ok": False, "erro": "Esta pessoa não tem e-mail cadastrado. Cadastre o e-mail ou use “Senha nova”."}
    import lgenvio
    if not lgenvio.configurado():
        return 503, {"ok": False, "erro": "O envio de e-mails não está configurado no servidor."}
    pu = painel_url(cam)
    base = re.sub(r"/painel/?$", "", pu.rstrip("/")) if pu else "https://painel.legislagov.com.br"
    sufixo = f"&c={cam}" if "//painel." in base else ""
    t = secrets.token_urlsafe(32)
    lgapi._cam(cam).execute("INSERT INTO redefinir(token, usuario_id, camara, expira) VALUES(?,?,?,?)", (lgapi._resumo(t), u["id"], cam, time.time() + 3600))
    link = base + "/painel/index.html?redefinir=" + t + sufixo
    nome = (u.get("nome") or u["usuario"]).split(" ")[0]
    texto = (f"Olá, {nome}.\n\nA equipe da GR Software enviou um link para você criar uma senha nova no painel da Câmara (usuário {u['usuario']}).\n"
             f"Abra este link em até 1 hora:\n{link}\n\nSe você não pediu, ignore este e-mail: a sua senha continua a mesma.\n\nLegislaGov — mensagem automática, não responda.")
    import threading
    threading.Thread(target=lgenvio.enviar, args=(email, "Criar senha nova — painel da Câmara", texto), daemon=True).start()
    lgapi.registrar(cam, por, "Link de senha nova enviado pela GR Central", u["usuario"])
    dom = email.split("@")
    return 200, {"ok": True, "para": dom[0][:2] + "***@" + dom[-1]}


# ------------------------------------------------------------------ "Crie uma conta" do GR Comércio (16/12/2026)
# A pessoa cria a própria conta (nome, CPF, usuário e senha). A conta fica esperando; a GR liga a conta a um comércio
# na Central (Clientes e usuários › Contas novas) e escolhe a função. Só depois disso a pessoa entra.
_cad = {"ok": False}


def _caddb(c):
    if not _cad["ok"]:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS ct_rest_cad(id TEXT PRIMARY KEY, nome TEXT NOT NULL, cpf TEXT NOT NULL, email TEXT, usuario TEXT NOT NULL,
            senha TEXT NOT NULL, criado REAL NOT NULL, ip TEXT, status TEXT NOT NULL DEFAULT 'esperando', cliente TEXT, uid TEXT, por TEXT, quando REAL);
        CREATE INDEX IF NOT EXISTS ct_rest_cad_u ON ct_rest_cad(usuario);
        """)
        _cad["ok"] = True
    return c


def mascara_cpf(cpf):
    d = re.sub(r"\D", "", str(cpf or ""))
    return f"{d[:3]}.•••.•••-{d[-2:]}" if len(d) == 11 else ""


def _vinculos_auto():
    """Pedidos de vínculo deixados pela GR em ferramentas/central/vinculos.json: a próxima conta criada com aquele nome
    (dentro do prazo) já entra ligada ao comércio. Ex.: [{"nome": "marina", "cliente": "restaurante-1", "perfil": "adm", "ate": "2026-12-18T23:59:00-03:00"}]"""
    try:
        from datetime import datetime
        arq = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ferramentas", "central", "vinculos.json")
        with open(arq, encoding="utf-8") as f:
            lista = json.load(f)
        out = []
        for v in lista if isinstance(lista, list) else []:
            try:
                ate = datetime.fromisoformat(str(v.get("ate"))).timestamp()
            except Exception:
                continue
            if time.time() <= ate and v.get("nome") and v.get("cliente"):
                out.append({**v, "_ate": ate})
        return out
    except Exception:
        return []


def rest_cadastro(c, d, ip=""):
    _caddb(c)
    nome = re.sub(r"\s+", " ", str(d.get("nome") or "")).strip()[:60]
    cpf = re.sub(r"\D", "", str(d.get("cpf") or ""))
    login = str(d.get("usuario") or "").strip().lower()
    senha = str(d.get("senha") or "")
    email = str(d.get("email") or "").strip().lower()
    if len(nome) < 3 or " " not in nome:
        return 400, {"ok": False, "erro": "Escreva o nome completo (nome e sobrenome)."}
    if len(cpf) != 11 or not lgapi._cpf_valido(cpf):
        return 400, {"ok": False, "erro": "CPF inválido. Confira os números."}
    if not re.fullmatch(r"[a-z0-9._-]{3,30}", login) or login in MASTERS:
        return 400, {"ok": False, "erro": "Usuário: de 3 a 30 letras ou números, sem espaço (pode usar ponto). Ex.: maria.silva"}
    if len(senha) < SENHA_MIN:
        return 400, {"ok": False, "erro": f"A senha precisa ter pelo menos {SENHA_MIN} caracteres."}
    if senha.lower() == login or senha in ("12345678", "123456789", "87654321", "00000000", "11111111"):
        return 400, {"ok": False, "erro": "Escolha uma senha mais difícil de adivinhar."}
    if email and not email_ok(email):
        return 400, {"ok": False, "erro": "E-mail inválido."}
    if not d.get("aceite"):
        return 400, {"ok": False, "erro": "Para criar a conta, marque que leu e aceita os Termos de uso e a Privacidade."}
    agora = time.time()
    if c.execute("SELECT COUNT(*) FROM ct_rest_cad WHERE ip=? AND criado>?", (ip, agora - 3600)).fetchone()[0] >= 5:
        return 429, {"ok": False, "erro": "Muitos cadastros a partir desta internet. Tente de novo em 1 hora."}
    if c.execute("SELECT 1 FROM ct_rest_usuarios WHERE usuario=?", (login,)).fetchone() or \
            c.execute("SELECT 1 FROM ct_rest_cad WHERE usuario=? AND status='esperando'", (login,)).fetchone():
        return 409, {"ok": False, "erro": "Este usuário já existe. Escolha outro (ex.: com o sobrenome)."}
    if c.execute("SELECT 1 FROM ct_rest_cad WHERE cpf=? AND status='esperando'", (cpf,)).fetchone():
        return 409, {"ok": False, "erro": "Já existe uma conta com este CPF esperando liberação. Fale com a GR Software."}
    cid = "c" + uuid.uuid4().hex[:12]
    c.execute("INSERT INTO ct_rest_cad(id, nome, cpf, email, usuario, senha, criado, ip) VALUES(?,?,?,?,?,?,?,?)",
              (cid, nome, cpf, email, login, lgapi.hash_senha(senha), agora, str(ip)[:64]))
    import lgseg
    try:
        lgseg.termos_porta("restaurante", "cadastro:" + cid, lgseg.TERMOS_VERSAO, ip, str(d.get("ua") or "")[:300], nome)
    except Exception:
        pass
    ligado = None
    for v in _vinculos_auto():   # pedido da GR: a próxima conta com este nome já entra ligada ao comércio
        chave = f"vinculo:{v['nome']}:{v['cliente']}:{v['_ate']}"
        if nome.lower().startswith(str(v["nome"]).lower()) and not c.execute("SELECT 1 FROM ct_migr WHERE id=?", (chave,)).fetchone():
            cod, r = rest_cad_vincular(c, {"id": cid, "cliente": v["cliente"], "perfil": v.get("perfil") or "adm"}, "GR (pedido automático)")
            if cod == 200:
                c.execute("INSERT INTO ct_migr VALUES(?, ?)", (chave, agora))
                ligado = r.get("clienteNome")
            break
    if ligado:
        return 200, {"ok": True, "liberado": True, "msg": f"Conta criada e já liberada para {ligado}. Entre com o seu usuário e a sua senha."}
    return 200, {"ok": True, "liberado": False, "msg": "Conta criada! A GR Software vai liberar o acesso ao seu comércio. Depois é só entrar com o seu usuário e a sua senha."}


def rest_cad_lista(c):
    _caddb(c)
    rs = c.execute("SELECT id, nome, cpf, email, usuario, criado, status, cliente, por, quando FROM ct_rest_cad "
                   "WHERE status='esperando' OR quando > ? ORDER BY criado DESC LIMIT 200", (time.time() - 30 * 86400,)).fetchall()
    nomes = {r["id"]: r["nome"] for r in c.execute("SELECT id, nome FROM ct_clientes WHERE sistema='restaurante'")}
    return 200, {"ok": True, "perfis": PERFIS_REST, "contas": [{**{k: r[k] for k in ("id", "nome", "usuario", "criado", "status", "por", "quando")},
                 "cpf": mascara_cpf(r["cpf"]), "email": mascara_email(r["email"]) if r["email"] else "",
                 "cliente": r["cliente"] or "", "clienteNome": nomes.get(r["cliente"] or "", "")} for r in rs]}


def rest_cad_vincular(c, d, por):
    _caddb(c)
    r = c.execute("SELECT * FROM ct_rest_cad WHERE id=?", (str(d.get("id") or ""),)).fetchone()
    if not r or r["status"] != "esperando":
        return 404, {"ok": False, "erro": "Conta não encontrada ou já resolvida."}
    cli = str(d.get("cliente") or "")
    cl = c.execute("SELECT nome FROM ct_clientes WHERE sistema='restaurante' AND id=?", (cli,)).fetchone()
    if not cl:
        return 404, {"ok": False, "erro": "Escolha o comércio."}
    perfil = d.get("perfil") if d.get("perfil") in PERFIS_REST else "caixa"
    if c.execute("SELECT 1 FROM ct_rest_usuarios WHERE usuario=?", (r["usuario"],)).fetchone():
        return 409, {"ok": False, "erro": "Já existe um usuário com este login. Peça para a pessoa criar a conta com outro usuário."}
    uid = "r" + uuid.uuid4().hex[:10]
    agora = time.time()
    c.execute("INSERT INTO ct_rest_usuarios(id, cliente, usuario, nome, perfil, senha, criado) VALUES(?,?,?,?,?,?,?)",
              (uid, cli, r["usuario"], r["nome"], perfil, r["senha"], agora))
    c.execute("UPDATE ct_rest_cad SET status='vinculado', cliente=?, uid=?, por=?, quando=? WHERE id=?", (cli, uid, str(por)[:60], agora, r["id"]))
    return 200, {"ok": True, "uid": uid, "nome": r["nome"], "usuario": r["usuario"], "clienteNome": cl["nome"], "perfil": PERFIS_REST[perfil]}


def rest_cad_recusar(c, d, por):
    _caddb(c)
    r = c.execute("SELECT * FROM ct_rest_cad WHERE id=? AND status='esperando'", (str(d.get("id") or ""),)).fetchone()
    if not r:
        return 404, {"ok": False, "erro": "Conta não encontrada ou já resolvida."}
    c.execute("UPDATE ct_rest_cad SET status='recusado', senha='', por=?, quando=? WHERE id=?", (str(por)[:60], time.time(), r["id"]))
    return 200, {"ok": True, "nome": r["nome"]}


def rest_cad_esperando(c, login, senha):
    """No login: a conta existe mas ainda não foi ligada a um comércio?"""
    _caddb(c)
    r = c.execute("SELECT senha FROM ct_rest_cad WHERE usuario=? AND status='esperando'", (login,)).fetchone()
    return bool(r and lgapi.confere_senha(str(senha or ""), r["senha"]))


def rest_cad_n(c):
    try:
        _caddb(c)
        return c.execute("SELECT COUNT(*) FROM ct_rest_cad WHERE status='esperando'").fetchone()[0]
    except Exception:
        return 0
