"""Quem está conectado agora em cada sistema (só na memória do servidor; nada vai para o banco).

Cada sessão válida que chega ao servidor marca: sistema, cliente (Câmara, horta, clínica...), usuário,
aparelho (o login daquele navegador), endereço (IP) e navegador. A Central mostra quem usou nos últimos
minutos e avisa quando o mesmo usuário está em mais de um aparelho ao mesmo tempo.
"""
import hashlib
import re
import threading
import time

JANELA = 5 * 60          # "conectado agora" = usou o sistema nos últimos 5 minutos
SESSAO_PAUSA = 20 * 60   # histórico: mais de 20 min parado = saiu; voltou depois = nova entrada
HIST_DIAS = 120          # o histórico de entradas e saídas fica guardado por 120 dias
GUARDA = 24 * 3600       # guarda até 24 h para mostrar "visto por último"
_ctx = threading.local()
_trava = threading.Lock()
_vistos = {}

NOMES_SISTEMA = {"camara": "LegislaGov (Câmaras)", "central": "GR Central", "rural": "GR Rural", "clinica": "GR Clínica",
                 "email": "Painel de e-mails", "comercio": "GR Comércio (restaurante, açougue e outros)"}


def contexto(ip, ua):
    """Chamado no começo de cada pedido: guarda o endereço e o navegador de quem pediu."""
    _ctx.ip = str(ip or "")[:64]
    _ctx.ua = str(ua or "")[:300]


def marcar(sistema, cliente, uid, nome="", login="", token="", ip=None, ua=None):
    try:
        if not uid:
            return
        ip = getattr(_ctx, "ip", "") if ip is None else ip
        ua = getattr(_ctx, "ua", "") if ua is None else ua
        tok = hashlib.sha256(str(token).encode()).hexdigest()[:16] if token else hashlib.sha256(f"{ip}|{ua}".encode()).hexdigest()[:16]
        k = (sistema, str(cliente or ""), str(uid), tok)
        agora = time.time()
        grava = None
        with _trava:
            x = _vistos.get(k)
            if x and agora - x["ultimo"] > SESSAO_PAUSA:   # voltou depois de um tempo parado: nova entrada no histórico
                x.update(sid=_novo_id(), inicio=agora, gravado=0)
            if x:
                x["ultimo"] = agora
                if ip:
                    x["ip"] = ip
                if ua:
                    x["ua"] = ua
                if nome:
                    x["nome"] = nome
            else:
                x = _vistos[k] = {"primeiro": agora, "ultimo": agora, "ip": ip, "ua": ua, "nome": nome or "", "login": login or "",
                                  "sid": _novo_id(), "inicio": agora, "gravado": 0}
            if agora - x.get("gravado", 0) > 60:   # grava no histórico no máximo 1 vez por minuto por aparelho
                x["gravado"] = agora
                grava = (x["sid"], sistema, str(cliente or ""), str(uid), x["nome"], x["login"], x["ip"] or "", aparelho(x["ua"]), x["inicio"], agora)
            if len(_vistos) > 20000:
                _limpar(agora)
        if grava:
            _gravar(grava)
    except Exception:
        pass


def _novo_id():
    import secrets
    return secrets.token_hex(8)


_hist = {"ok": False, "limpo": 0}


def _banco():
    import lgapi
    c = lgapi._db()
    if not _hist["ok"]:
        c.execute("""CREATE TABLE IF NOT EXISTS pr_sessao(id TEXT PRIMARY KEY, sistema TEXT, cliente TEXT, uid TEXT, nome TEXT, login TEXT,
            ip TEXT, aparelho TEXT, inicio REAL, fim REAL)""")
        c.execute("CREATE INDEX IF NOT EXISTS pr_sessao_fim ON pr_sessao(fim)")
        _hist["ok"] = True
    return c


def _gravar(t):
    """Histórico de entradas e saídas (banco geral): entrada = primeiro uso; saída = último uso antes de ficar parado."""
    try:
        import lgapi
        with lgapi._trava:
            c = _banco()
            c.execute("INSERT OR REPLACE INTO pr_sessao(id, sistema, cliente, uid, nome, login, ip, aparelho, inicio, fim) VALUES(?,?,?,?,?,?,?,?,?,?)", t)
            if time.time() - _hist["limpo"] > 6 * 3600:
                _hist["limpo"] = time.time()
                c.execute("DELETE FROM pr_sessao WHERE fim < ?", (time.time() - HIST_DIAS * 86400,))
    except Exception:
        pass


def historico(ini, fim, sistema="", nome_cliente=None):
    """Entradas e saídas entre ini e fim (segundos), por sistema → lista de sessões (mais recente primeiro)."""
    import lgapi
    with lgapi._trava:
        c = _banco()
        q = "SELECT * FROM pr_sessao WHERE fim >= ? AND inicio < ?" + (" AND sistema=?" if sistema else "") + " ORDER BY inicio DESC LIMIT 3000"
        rows = [dict(r) for r in c.execute(q, (ini, fim) + ((sistema,) if sistema else ()))]
    agora = time.time()
    nomes = {}
    sist = {}
    for r in rows:
        k = (r["sistema"], r["cliente"])
        if k not in nomes:
            try:
                nomes[k] = (nome_cliente(r["sistema"], r["cliente"]) if nome_cliente else "") or r["cliente"]
            except Exception:
                nomes[k] = r["cliente"]
        r["cliente_nome"] = nomes[k]
        r["agora"] = agora - r["fim"] <= JANELA
        r["minutos"] = max(1, round((r["fim"] - r["inicio"]) / 60))
        sist.setdefault(r["sistema"], []).append(r)
    ordem = list(NOMES_SISTEMA)
    saida = [{"sistema": s, "nome": NOMES_SISTEMA.get(s, s), "sessoes": l, "pessoas": len({(x["cliente"], x["uid"]) for x in l})}
             for s, l in sist.items()]
    saida.sort(key=lambda x: ordem.index(x["sistema"]) if x["sistema"] in ordem else 99)
    return {"ok": True, "agora": agora, "sistemas": saida, "total": len(rows)}


def _limpar(agora):
    for k in [k for k, v in _vistos.items() if agora - v["ultimo"] > GUARDA]:
        _vistos.pop(k, None)


def aparelho(ua):
    """Nome curto do aparelho a partir do navegador: 'Chrome no Windows', 'Safari no iPhone'..."""
    ua = ua or ""
    so = ("iPhone" if "iPhone" in ua else "iPad" if "iPad" in ua else "Android" if "Android" in ua else
          "Windows" if "Windows" in ua else "Mac" if "Mac OS" in ua else "Linux" if "Linux" in ua else "")
    nav = ("Edge" if "Edg/" in ua else "Opera" if "OPR/" in ua else "Samsung Internet" if "SamsungBrowser" in ua else
           "Firefox" if "Firefox" in ua else "Chrome" if re.search(r"Chrome|CriOS", ua) else "Safari" if "Safari" in ua else "")
    if not nav and not so:
        return "Navegador não identificado"
    return f"{nav or 'Navegador'}{' no ' + so if so else ''}"


def lista(janela=JANELA, nome_cliente=None):
    """Conectados agora, por sistema → cliente → usuário → aparelhos."""
    agora = time.time()
    with _trava:
        _limpar(agora)
        itens = [(k, dict(v)) for k, v in _vistos.items()]
    sist = {}
    for (s, cli, uid, tok), v in itens:
        on = agora - v["ultimo"] <= janela
        su = sist.setdefault(s, {})
        cu = su.setdefault(cli, {})
        u = cu.setdefault(uid, {"uid": uid, "nome": v["nome"], "login": v["login"], "aparelhos": [], "ultimo": 0})
        u["nome"] = u["nome"] or v["nome"]
        u["ultimo"] = max(u["ultimo"], v["ultimo"])
        if on:
            u["aparelhos"].append({"id": tok, "ip": v["ip"], "aparelho": aparelho(v["ua"]), "desde": v["primeiro"], "ultimo": v["ultimo"]})
    saida = []
    for s, clis in sist.items():
        clientes = []
        for cli, us in clis.items():
            usuarios = []
            for u in us.values():
                ap = sorted(u["aparelhos"], key=lambda a: -a["ultimo"])
                # aparelhos diferentes: endereço ou navegador diferentes (duas abas no mesmo navegador contam como um)
                unicos = {}
                for a in ap:   # mais recente primeiro; guarda uma linha por máquina
                    x = unicos.setdefault((a["ip"], a["aparelho"]), dict(a, logins=0))
                    x["logins"] += 1
                    x["desde"] = min(x["desde"], a["desde"])
                ap = list(unicos.values())
                u.update(aparelhos=ap, online=bool(ap), n_aparelhos=len(ap), varios=len(ap) > 1)
                usuarios.append(u)
            usuarios.sort(key=lambda u: (not u["online"], -u["ultimo"]))
            on = [u for u in usuarios if u["online"]]
            nome = cli
            try:
                nome = (nome_cliente(s, cli) if nome_cliente else "") or cli
            except Exception:
                pass
            clientes.append({"cliente": cli, "nome": nome, "pessoas": len(on), "aparelhos": sum(u["n_aparelhos"] for u in on),
                             "alertas": sum(1 for u in on if u["varios"]), "usuarios": usuarios})
        clientes.sort(key=lambda c: (-c["pessoas"], c["nome"]))
        on_s = [c for c in clientes if c["pessoas"]]
        saida.append({"sistema": s, "nome": NOMES_SISTEMA.get(s, s), "pessoas": sum(c["pessoas"] for c in on_s),
                      "aparelhos": sum(c["aparelhos"] for c in on_s), "alertas": sum(c["alertas"] for c in on_s), "clientes": clientes})
    ordem = list(NOMES_SISTEMA)
    saida.sort(key=lambda x: ordem.index(x["sistema"]) if x["sistema"] in ordem else 99)
    return {"ok": True, "agora": agora, "janela_min": janela // 60, "sistemas": saida,
            "total": {"pessoas": sum(x["pessoas"] for x in saida), "aparelhos": sum(x["aparelhos"] for x in saida),
                      "alertas": sum(x["alertas"] for x in saida)}}
