"""
LegislaGov — banco de dados e API (SQLite, só biblioteca padrão do Python).

Liga com LG_BANCO=1 (só no servidor da Amazon). Sem isso, o sistema continua no modo
demonstração (dados no navegador), como no Render.

Modelo: cada câmara tem seus dados separados (coluna `camara`). O navegador continua
usando as mesmas chaves de antes (protocolos, agenda, composição...); o arquivo
assets/sincronia.js copia essas chaves do servidor ao abrir e envia cada alteração.

Rotas:
  GET  /api/inicio                 dados para abrir a página (usuário logado + dados; ou só os públicos)
  POST /api/login | /api/logout    entrar / sair (cookie HttpOnly)
  POST /api/cadastro               pedido de cadastro (fica aguardando liberação)
  POST /api/senha                  trocar a própria senha
  GET  /api/cargos                 cargos únicos já ocupados (tela de cadastro)
  PUT  /api/dados/<chave>          grava uma chave (com controle de versão)
  GET  /api/mudancas?desde=N       o que mudou desde a última conferida
  POST /api/publico/enviar         envios do site (ouvidoria, e-SIC, fale conosco, inscrições)
"""
import base64
import datetime
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time

PASTA = os.path.dirname(os.path.abspath(__file__))
ATIVO = os.environ.get("LG_BANCO", "0") == "1"
PASTA_DADOS = os.environ.get("LG_DADOS") or os.path.join(PASTA, "dados_servidor")
ARQ = os.path.join(PASTA_DADOS, "legislagov.db")
SENHA_PROVISORIA = os.environ.get("LG_SENHA_PROVISORIA", "")   # sem senha padrão: quem cria o usuário define
SESSAO_DIAS = 7

_trava = threading.RLock()
_con = None

# ---------------------------------------------------------------- chaves
CHAVE_USUARIOS = "lg_camara_local_users_v3"
# só deste aparelho (aparência, rascunhos, caches): nunca vão para o servidor
LOCAIS = re.compile(r"^(site_(tema|fonte|cookies|contraste)|lg_contraste|lgv31_.*|lgv27_theme_v1|lgtr_.*|lg_brasao_v1|lgtv_cache_v1|"
                    r"lg_previa_.*|legislagov_v7_rascunho_.*|lgc_seguindo_v1|lg_area|lgp_escolher|lgvr_como|legislagov_session_v1|"
                    r"lg_camara_session_v3|lg_camara_lembrar|lgsync_.*)$")
# o site (sem login) pode ler
PUBLICAS = re.compile(r"^(lg_seed_perfis_v2|lgv_camara_v1|lgv11_agenda_v1|lgt_site_noticias_v1|lgt_transp_v1|lgt_publicadores_v1|lgt_site_cfg_v1|"
                      r"lgs_site_[a-z]+_v1|lgpl_v1|lgll_v1|legislagov_protocolos_v2_.*|lgo_v1|lgo_votos_v1|lgei_v1|lgsite_votos_v1)$")
# o site pode acrescentar itens (não pode ler o conteúdo completo)
ENVIO_PUBLICO = {"lgo_v1", "site_mensagens", "site_inscricoes", "lgc_inscricoes_v1", "lgtl_v1", "lgo_votos_v1", "lgsite_votos_v1", "lgsite_form_v1", "lgsite_news_v1"}
# só administrador / Procuradoria gravam
SO_GESTOR = {"lgt_areas_v1", "lg_ips_confiaveis_v1"}
CAMPOS_PESSOAIS = {"nome", "email", "telefone", "cpf", "endereco", "anexo", "anexos", "arquivo", "contato", "ip", "origemIp"}

CARGOS_UNICOS = {"diretora", "contabil", "tesoureira", "procurador"}


def ativo():
    return ATIVO


PASTA_CAMARAS = os.path.join(PASTA_DADOS, "camaras")
RE_CAMARA = re.compile(r"[a-z0-9][a-z0-9\-]{0,60}")
_cons = {}
ESQUEMA_CAMARA = """
CREATE TABLE IF NOT EXISTS usuarios(id TEXT PRIMARY KEY, camara TEXT NOT NULL, usuario TEXT NOT NULL, senha TEXT NOT NULL,
    dados TEXT NOT NULL, criado TEXT, UNIQUE(camara, usuario));
CREATE TABLE IF NOT EXISTS sessoes(token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, camara TEXT NOT NULL, expira REAL NOT NULL);
CREATE TABLE IF NOT EXISTS dados(camara TEXT NOT NULL, chave TEXT NOT NULL, valor TEXT NOT NULL, versao INTEGER NOT NULL,
    seq INTEGER NOT NULL, quando TEXT, por TEXT, PRIMARY KEY(camara, chave));
CREATE TABLE IF NOT EXISTS historico(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT, chave TEXT, versao INTEGER, valor TEXT, quando TEXT, por TEXT);
CREATE TABLE IF NOT EXISTS registro(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT, quando TEXT, usuario TEXT, acao TEXT, detalhe TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS contador(nome TEXT PRIMARY KEY, valor INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS auditoria(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT NOT NULL, quando TEXT NOT NULL, usuario_id TEXT,
    login TEXT NOT NULL, nome TEXT, perfil TEXT, acao TEXT NOT NULL, detalhe TEXT, ip TEXT, id_local TEXT, hash TEXT NOT NULL,
    UNIQUE(camara, login, id_local));
CREATE TRIGGER IF NOT EXISTS auditoria_sem_alterar BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria: registro não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS auditoria_sem_apagar BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria: registro não pode ser apagado'); END;
CREATE TABLE IF NOT EXISTS alteracoes(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT NOT NULL, chave TEXT NOT NULL, versao INTEGER,
    quando TEXT NOT NULL, por TEXT, mudancas TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS alteracoes_sem_alterar BEFORE UPDATE ON alteracoes BEGIN SELECT RAISE(ABORT, 'alteracoes: registro não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS alteracoes_sem_apagar BEFORE DELETE ON alteracoes BEGIN SELECT RAISE(ABORT, 'alteracoes: registro não pode ser apagado'); END;
CREATE INDEX IF NOT EXISTS ix_alt ON alteracoes(camara, quando);
CREATE TABLE IF NOT EXISTS visitas(camara TEXT NOT NULL, dia TEXT NOT NULL, pagina TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(camara, dia, pagina));
CREATE TABLE IF NOT EXISTS visitantes(camara TEXT NOT NULL, dia TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY(camara, dia, h));
CREATE TABLE IF NOT EXISTS arquivos(camara TEXT NOT NULL, id TEXT NOT NULL, tipo TEXT, tamanho INTEGER, publico INTEGER DEFAULT 0,
    criado TEXT, por TEXT, acesso TEXT, PRIMARY KEY(camara, id));
CREATE TABLE IF NOT EXISTS redefinir(token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, camara TEXT NOT NULL, expira REAL NOT NULL, usado REAL);
CREATE INDEX IF NOT EXISTS ix_dados_seq ON dados(camara, seq);
CREATE INDEX IF NOT EXISTS ix_hist ON historico(camara, chave, id);
"""
TABELAS_CAMARA = ("usuarios", "sessoes", "dados", "historico", "registro", "arquivos", "redefinir")


def _abrir(arq):
    con = sqlite3.connect(arq, check_same_thread=False, isolation_level=None, timeout=15)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA synchronous=NORMAL")
    return con


def _geral():
    """Banco geral do servidor: GR Central, Rural, e-mails, WhatsApp, monitoramento, endereços bloqueados,
    a lista de Câmaras e o índice usuário → Câmara. Os dados de cada Câmara ficam no banco dela (camaras/<id>.db)."""
    global _con
    if _con is None:
        os.makedirs(PASTA_DADOS, exist_ok=True)
        _con = _abrir(ARQ)
        _con.executescript("""
        CREATE TABLE IF NOT EXISTS contador(nome TEXT PRIMARY KEY, valor INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS registro(id INTEGER PRIMARY KEY AUTOINCREMENT, camara TEXT, quando TEXT, usuario TEXT, acao TEXT, detalhe TEXT, ip TEXT);
        CREATE TABLE IF NOT EXISTS camaras(id TEXT PRIMARY KEY, nome TEXT NOT NULL, cidade TEXT, uf TEXT, cnpj TEXT, ativo INTEGER NOT NULL DEFAULT 1,
            criado TEXT, por TEXT);
        CREATE TABLE IF NOT EXISTS usuario_camara(id TEXT PRIMARY KEY, camara TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS servidor_cfg(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
        """)
        try:
            _separar_camaras(_con)
        except Exception:
            # não segue com bancos pela metade: o próximo pedido tenta de novo (a cópia é refeita sem duplicar)
            c, _con = _con, None
            c.close()
            raise
    return _con


_db = _geral   # os outros módulos (Central, Rural, e-mails, WhatsApp, acessos) usam o banco geral


def _cam(camara):
    """Banco da Câmara (um arquivo para cada Câmara: nada de uma Câmara fica no banco de outra)."""
    camara = str(camara or "")
    c = _cons.get(camara)
    if c is not None:
        return c
    if not RE_CAMARA.fullmatch(camara):
        raise ValueError("Câmara inválida: " + camara[:40])
    _geral()
    os.makedirs(PASTA_CAMARAS, exist_ok=True)
    c = _abrir(os.path.join(PASTA_CAMARAS, camara + ".db"))
    c.executescript(ESQUEMA_CAMARA)
    import lgassina
    lgassina.preparar(c)
    _cons[camara] = c
    return c


def eh_camara(camara):
    """Câmara cadastrada (ou com banco próprio já criado)."""
    camara = str(camara or "")
    if not RE_CAMARA.fullmatch(camara):
        return False
    if camara in _cons or os.path.exists(os.path.join(PASTA_CAMARAS, camara + ".db")):
        return True
    return bool(_geral().execute("SELECT 1 FROM camaras WHERE id=?", (camara,)).fetchone())


def bancos_das_camaras():
    """Câmaras com banco próprio (para a cópia diária, a Central e o relatório)."""
    try:
        return sorted(f[:-3] for f in os.listdir(PASTA_CAMARAS) if f.endswith(".db") and RE_CAMARA.fullmatch(f[:-3]))
    except OSError:
        return []


# ---------------------------------------------------------------- cadastro das Câmaras (GR Central)
CAMARAS_INICIAIS = [("neves-paulista-sp", "Câmara Municipal de Neves Paulista", "Neves Paulista", "SP"),
                    ("teste", "Ambiente de teste", "Neves Paulista", "SP")]


def _semear_cadastro():
    g = _geral()
    if g.execute("SELECT 1 FROM contador WHERE nome='camaras_cadastro_v1'").fetchone():
        return
    for cid, nome, cidade, uf in CAMARAS_INICIAIS:
        g.execute("INSERT OR IGNORE INTO camaras(id, nome, cidade, uf, cnpj, ativo, criado, por) VALUES(?,?,?,?,?,1,?,?)",
                  (cid, nome, cidade, uf, "", agora(), "sistema"))
    g.execute("INSERT OR IGNORE INTO contador(nome, valor) VALUES('camaras_cadastro_v1', 1)")


def camaras(so_ativas=False):
    _semear_cadastro()
    _coluna_site()
    q = "SELECT * FROM camaras" + (" WHERE ativo=1" if so_ativas else "") + " ORDER BY (id='teste'), nome"
    return [dict(r) for r in _geral().execute(q)]


def camaras_ids():
    return [c["id"] for c in camaras()]


def _coluna_site():
    g = _geral()
    if not getattr(_coluna_site, "ok", False):
        if "site_externo" not in {r[1] for r in g.execute("PRAGMA table_info(camaras)").fetchall()}:
            g.execute("ALTER TABLE camaras ADD COLUMN site_externo TEXT")
        _coluna_site.ok = True


def site_externo_ok(url):
    """Site próprio da Câmara (vinculado na Central). Devolve o endereço limpo ou '' (vazio = site LegislaGov)."""
    u = str(url or "").strip()
    if not u:
        return ""
    if not re.match(r"^https?://", u, re.I):
        u = "https://" + u
    if not re.fullmatch(r"https?://[\w.-]+\.[a-z]{2,}(:\d+)?(/[^\s<>\"']*)?", u, re.I):
        return None
    return u if u.count("/") > 2 else u + "/"


def camara_info(camara):
    _semear_cadastro()
    _coluna_site()
    r = _geral().execute("SELECT * FROM camaras WHERE id=?", (str(camara or ""),)).fetchone()
    return dict(r) if r else None


def municipio_da_camara(camara):
    i = camara_info(camara) or {}
    return f"{i.get('cidade')} — {i.get('uf')}" if i.get("cidade") else "Neves Paulista — SP"


def _sem_acentos(t):
    import unicodedata
    return unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode()


def cnpj_ok(cnpj):
    d = re.sub(r"\D", "", str(cnpj or ""))
    if len(d) != 14 or d == d[0] * 14:
        return False
    for n in (12, 13):
        pesos = ([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] if n == 12 else [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
        s = sum(int(d[i]) * pesos[i] for i in range(n))
        dv = 0 if s % 11 < 2 else 11 - s % 11
        if int(d[n]) != dv:
            return False
    return True


UFS = {"AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"}


def salvar_camara(d, por):
    """Cadastra ou altera uma Câmara (GR Central). Câmara nova = banco novo, vazio, só dela."""
    _semear_cadastro()
    cid = str(d.get("id") or "").strip()
    nome = re.sub(r"\s+", " ", str(d.get("nome") or "")).strip()[:120]
    cidade = re.sub(r"\s+", " ", str(d.get("cidade") or "")).strip()[:80]
    uf = str(d.get("uf") or "").strip().upper()[:2]
    cnpj = re.sub(r"\D", "", str(d.get("cnpj") or ""))
    if not nome or not cidade:
        return 400, {"ok": False, "erro": "Preencha o nome da Câmara e a cidade."}
    if uf not in UFS:
        return 400, {"ok": False, "erro": "Escolha o estado (UF)."}
    if cnpj and not cnpj_ok(cnpj):
        return 400, {"ok": False, "erro": "CNPJ inválido. Confira os números."}
    site = site_externo_ok(d.get("site_externo"))
    if site is None:
        return 400, {"ok": False, "erro": "Endereço do site inválido. Exemplo: https://www.camaracb.sp.gov.br/"}
    _coluna_site()
    g = _geral()
    if cnpj and g.execute("SELECT 1 FROM camaras WHERE cnpj=? AND id<>?", (cnpj, cid)).fetchone():
        return 409, {"ok": False, "erro": "Já existe uma Câmara com este CNPJ."}
    if cid:
        if not camara_info(cid):
            return 404, {"ok": False, "erro": "Câmara não encontrada."}
        ativo = 1 if d.get("ativo", True) else 0
        g.execute("UPDATE camaras SET nome=?, cidade=?, uf=?, cnpj=?, ativo=?, site_externo=? WHERE id=?", (nome, cidade, uf, cnpj, ativo, site, cid))
        registrar(cid, por, "Cadastro da Câmara alterado", f"{nome} · {cidade}/{uf}" + (f" · site vinculado {site}" if site else " · site LegislaGov"))
        return 200, {"ok": True, "camara": camara_info(cid)}
    base = re.sub(r"[^a-z0-9]+", "-", _sem_acentos(cidade).lower()).strip("-")[:50] + "-" + uf.lower()
    cid, n = base, 2
    while camara_info(cid) or os.path.exists(os.path.join(PASTA_CAMARAS, cid + ".db")):
        cid, n = f"{base}-{n}", n + 1
    g.execute("INSERT INTO camaras(id, nome, cidade, uf, cnpj, ativo, criado, por, site_externo) VALUES(?,?,?,?,?,1,?,?,?)",
              (cid, nome, cidade, uf, cnpj, agora(), por, site))
    semear(cid)   # banco novo da Câmara, com os administradores da GR
    registrar(cid, por, "Câmara cadastrada", f"{nome} · {cidade}/{uf}" + (f" · CNPJ {cnpj}" if cnpj else ""))
    return 200, {"ok": True, "camara": camara_info(cid)}


def _camara_do_usuario(uid):
    r = _geral().execute("SELECT camara FROM usuario_camara WHERE id=?", (str(uid),)).fetchone()
    if r:
        return r["camara"]
    for cam in bancos_das_camaras():   # índice incompleto: procura e anota
        if _cam(cam).execute("SELECT 1 FROM usuarios WHERE id=?", (str(uid),)).fetchone():
            _geral().execute("INSERT OR REPLACE INTO usuario_camara(id, camara) VALUES(?,?)", (str(uid), cam))
            return cam
    return None


def _separar_camaras(g):
    """26/11/2026: antes todas as Câmaras ficavam no mesmo banco (separadas pela coluna 'camara').
    Uma vez só: copia cada Câmara para o arquivo dela, confere as contagens e renomeia as tabelas antigas
    para antigo_* (ficam guardadas, ninguém mais lê). O segredo do recibo de protocolo vai para servidor_cfg."""
    if g.execute("SELECT 1 FROM contador WHERE nome='camaras_separadas_v1'").fetchone():
        return
    tem = {r[0] for r in g.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "usuarios" in tem or "dados" in tem:
        # cópia inteira do banco como estava, antes de separar (fica em copias/, não é apagada)
        guarda = os.path.join(PASTA_DADOS, "copias", "legislagov-antes-de-separar-camaras.db")
        if not os.path.exists(guarda):
            os.makedirs(os.path.dirname(guarda), exist_ok=True)
            b = sqlite3.connect(guarda)
            try:
                g.backup(b)
            finally:
                b.close()
        r = g.execute("SELECT valor FROM dados WHERE camara='__servidor__' AND chave='segredo_protocolo'").fetchone() if "dados" in tem else None
        if r:
            g.execute("INSERT OR IGNORE INTO servidor_cfg(chave, valor) VALUES('segredo_protocolo', ?)", (r[0],))
        cams = set()
        for t in TABELAS_CAMARA:
            if t in tem:
                cams |= {x[0] for x in g.execute(f"SELECT DISTINCT camara FROM {t}") if x[0]}
        cams = sorted(x for x in cams if RE_CAMARA.fullmatch(x) and x != "__servidor__")
        os.makedirs(PASTA_CAMARAS, exist_ok=True)
        seq = (g.execute("SELECT valor FROM contador WHERE nome='seq'").fetchone() or [0])[0]
        for cam in cams:
            arq = os.path.join(PASTA_CAMARAS, cam + ".db")
            g.execute("ATTACH DATABASE ? AS n", (arq,))
            try:
                for comando in [x for x in ESQUEMA_CAMARA.split(";") if x.strip()]:
                    g.execute(comando.replace("CREATE TABLE IF NOT EXISTS ", "CREATE TABLE IF NOT EXISTS n.").replace("CREATE INDEX IF NOT EXISTS ix_", "CREATE INDEX IF NOT EXISTS n.ix_"))
                g.execute("BEGIN")
                for t in TABELAS_CAMARA:
                    if t not in tem:
                        continue
                    cols = [x[1] for x in g.execute(f"PRAGMA main.table_info({t})")]
                    lista = ", ".join(cols)
                    g.execute(f"INSERT OR IGNORE INTO n.{t}({lista}) SELECT {lista} FROM main.{t} WHERE camara=?", (cam,))
                    a = g.execute(f"SELECT COUNT(*) FROM main.{t} WHERE camara=?", (cam,)).fetchone()[0]
                    b = g.execute(f"SELECT COUNT(*) FROM n.{t} WHERE camara=?", (cam,)).fetchone()[0]
                    if b < a:
                        raise RuntimeError(f"cópia incompleta {cam}.{t}: {b} de {a}")
                like = "%" + cam + "%"
                g.execute("INSERT OR IGNORE INTO n.contador(nome, valor) SELECT nome, valor FROM main.contador WHERE nome LIKE ? OR nome='sessoes_resumo_v1'", (like,))
                g.execute("INSERT OR REPLACE INTO n.contador(nome, valor) VALUES('seq', ?)", (max(seq, (g.execute("SELECT MAX(seq) FROM n.dados").fetchone()[0] or 0)),))
                if "usuarios" in tem:
                    g.execute("INSERT OR REPLACE INTO main.usuario_camara(id, camara) SELECT id, camara FROM main.usuarios WHERE camara=?", (cam,))
                g.execute("COMMIT")
            except Exception:
                try:
                    g.execute("ROLLBACK")
                except Exception:
                    pass
                g.execute("DETACH DATABASE n")
                raise
            g.execute("DETACH DATABASE n")
        g.execute("BEGIN")
        for t in TABELAS_CAMARA:
            if t in tem and t != "registro":
                g.execute(f"ALTER TABLE {t} RENAME TO antigo_{t}")
        if "registro" in tem and cams:   # o registro geral fica (Rural, Central); o de cada Câmara foi para o banco dela
            g.execute("DELETE FROM registro WHERE camara IN (%s)" % ",".join("?" * len(cams)), cams)
        g.execute("COMMIT")
        print("bancos separados por Câmara:", ", ".join(cams), flush=True)
    g.execute("INSERT OR IGNORE INTO contador(nome, valor) VALUES('camaras_separadas_v1', 1)")


def _resumo(token):
    return "h:" + hashlib.sha256(str(token).encode()).hexdigest()


def agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _seq(c):
    c.execute("INSERT INTO contador(nome, valor) VALUES('seq', 1) ON CONFLICT(nome) DO UPDATE SET valor = valor + 1")
    return c.execute("SELECT valor FROM contador WHERE nome='seq'").fetchone()[0]


def registrar(camara, usuario, acao, detalhe="", ip=""):
    try:
        (_cam(camara) if eh_camara(camara) else _geral()).execute("INSERT INTO registro(camara, quando, usuario, acao, detalhe, ip) VALUES(?,?,?,?,?,?)",
                      (camara, agora(), usuario, acao, str(detalhe)[:500], ip))
    except Exception:
        pass


# ---------------------------------------------------------------- senhas
def hash_senha(senha):
    sal = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal, 240_000)
    return "pbkdf2$240000$" + sal.hex() + "$" + h.hex()


def confere_senha(senha, guardado):
    try:
        _, it, sal, h = guardado.split("$")
        novo = hashlib.pbkdf2_hmac("sha256", senha.encode(), bytes.fromhex(sal), int(it))
        return hmac.compare_digest(novo.hex(), h)
    except Exception:
        return False


# ---------------------------------------------------------------- usuários
def _sem_senha(d):
    return {k: v for k, v in d.items() if k not in ("senha", "senhaHash")}


def usuarios(camara):
    lin = _cam(camara).execute("SELECT id, usuario, dados FROM usuarios WHERE camara=?", (camara,)).fetchall()
    out = []
    for r in lin:
        d = json.loads(r["dados"])
        d["id"], d["usuario"] = r["id"], r["usuario"]
        out.append(_sem_senha(d))
    return out


def _usuario(uid):
    cam = _camara_do_usuario(uid)
    r = _cam(cam).execute("SELECT * FROM usuarios WHERE id=?", (uid,)).fetchone() if cam else None
    if not r:
        return None
    d = json.loads(r["dados"])
    d["id"], d["usuario"], d["camara"] = r["id"], r["usuario"], r["camara"]
    return d


def eh_gestor(u):
    if not u:
        return False
    return u.get("perfil") in ("admin", "procurador") or u.get("orgao") == "ambos" or u.get("cargoId") == "procurador"


def _marcar_usuarios(camara):
    """Avisa as telas abertas que a lista de usuários mudou (a lista vem da tabela de usuários)."""
    _cam(camara).execute("INSERT INTO dados(camara, chave, valor, versao, seq, quando, por) VALUES(?,?,?,?,?,?,?) "
                  "ON CONFLICT(camara, chave) DO UPDATE SET valor=excluded.valor, versao=dados.versao+1, seq=excluded.seq, quando=excluded.quando",
                  (camara, CHAVE_USUARIOS, str(time.time()), 1, _seq(_cam(camara)), agora(), "sistema"))


def _criar_usuario(camara, dados, senha):
    uid = dados.get("id") or ("usr-" + secrets.token_hex(6))
    login = str(dados["usuario"]).strip()
    d = _sem_senha({k: v for k, v in dados.items() if k not in ("id", "usuario", "camara")})
    _cam(camara).execute("INSERT INTO usuarios(id, camara, usuario, senha, dados, criado) VALUES(?,?,?,?,?,?)",
                  (uid, camara, login, hash_senha(senha), json.dumps(d, ensure_ascii=False), agora()))
    _geral().execute("INSERT OR REPLACE INTO usuario_camara(id, camara) VALUES(?,?)", (uid, camara))
    _marcar_usuarios(camara)
    return uid


ADMINS = [("usr-ricardo", "Ricardo", "Ricardo Saravalli"), ("usr-geraldo", "Geraldo", "Geraldo José de Almeida Neto")]


def _id_admin(uid, camara):
    """O id do usuário é único no servidor inteiro; cada câmara tem os seus."""
    return f"{uid}-{camara}"


def _sem_senha_valida():
    """Senha impossível de acertar: a pessoa define a dela no servidor (legislagov-senha)."""
    return "!" + secrets.token_hex(24)


def semear(camara):
    """Primeiro acesso de uma câmara: só os administradores (Ricardo e Geraldo), sem cargo.
    Os demais se cadastram pela tela e o administrador libera."""
    c = _cam(camara)
    if not c.execute("SELECT 1 FROM usuarios WHERE camara=? LIMIT 1", (camara,)).fetchone():
        for uid, login_, nome in ADMINS:
            uid = _id_admin(uid, camara)
            _criar_usuario(camara, {"id": uid, "usuario": login_, "nome": nome, "cargo": "Administrador do sistema", "perfil": "admin",
                                    "orgao": "ambos", "municipio": municipio_da_camara(camara), "ativo": True}, "")
            c.execute("UPDATE usuarios SET senha=? WHERE id=?", (_sem_senha_valida(), uid))
        gravar(camara, "lg_seed_perfis_v2", "1", None, "sistema")
        registrar(camara, "sistema", "Câmara criada no banco", "administradores Ricardo e Geraldo")
    _limpeza_v2(camara)
    _limpeza_v3(camara)
    migrar_arquivos(camara)
    _herdar_senha_admins(camara)


# Endereços do Atendimento WhatsApp: os administradores (Ricardo e Geraldo) entram com a MESMA senha
# do painel da Câmara. Só copia o resumo (pbkdf2) da senha enquanto a pessoa ainda não definiu uma
# própria naquele endereço; nenhuma senha fica no código.
HERDA_SENHA = {"teste": "neves-paulista-sp", "prefeitura-neves-sp": "neves-paulista-sp"}


def _herdar_senha_admins(camara):
    origem = HERDA_SENHA.get(camara)
    if not origem:
        return
    c = _cam(camara)
    for _uid, login_, _nome in ADMINS:
        alvo = c.execute("SELECT id, senha FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone()
        fonte = _cam(origem).execute("SELECT senha FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (origem, login_)).fetchone()
        if alvo and fonte and str(alvo["senha"]).startswith("!") and str(fonte["senha"]).startswith("pbkdf2$"):
            c.execute("UPDATE usuarios SET senha=? WHERE id=?", (fonte["senha"], alvo["id"]))
            registrar(camara, "sistema", "Senha do administrador igual à do painel da Câmara", login_)


def _limpeza_v2(camara):
    """11/11/2026: tira os usuários de teste e a senha provisória; ficam só Ricardo e Geraldo."""
    c = _cam(camara)
    marca = "limpeza_v2:" + camara
    if c.execute("SELECT 1 FROM contador WHERE nome=?", (marca,)).fetchone():
        return
    manter = {_id_admin(a[0], camara) for a in ADMINS} | {a[0] for a in ADMINS}
    c.execute("DELETE FROM usuarios WHERE camara=? AND id NOT IN (%s)" % ",".join("?" * len(manter)), (camara, *manter))
    for uid, login_, nome in ADMINS:
        r0 = c.execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone()
        uid = r0["id"] if r0 else _id_admin(uid, camara)
        if not r0:
            _criar_usuario(camara, {"id": uid, "usuario": login_, "nome": nome, "cargo": "Administrador do sistema", "perfil": "admin",
                                    "orgao": "ambos", "municipio": municipio_da_camara(camara), "ativo": True}, "")
        c.execute("UPDATE usuarios SET senha=? WHERE id=? AND senha NOT LIKE 'pbkdf2$%'", (_sem_senha_valida(), uid))
        r = c.execute("SELECT senha FROM usuarios WHERE id=?", (uid,)).fetchone()
        if r and confere_senha("123456", r["senha"]):
            c.execute("UPDATE usuarios SET senha=? WHERE id=?", (_sem_senha_valida(), uid))
    c.execute("DELETE FROM sessoes WHERE camara=?", (camara,))
    # vereadores sem vínculo com os logins de teste
    r = c.execute("SELECT valor FROM dados WHERE camara=? AND chave='lgv_camara_v1'", (camara,)).fetchone()
    if r:
        try:
            comp = json.loads(r["valor"])
            for v in comp.get("vereadores", []):
                v.pop("usuario", None)
            gravar(camara, "lgv_camara_v1", json.dumps(comp, ensure_ascii=False), None, "sistema")
        except Exception:
            pass
    c.execute("INSERT INTO contador(nome, valor) VALUES(?, 1)", (marca,))
    _marcar_usuarios(camara)
    registrar(camara, "sistema", "Limpeza de usuários", "ficaram só os administradores")


EXEMPLOS_ANTIGOS = {"pl024", "pl025", "pl026", "pl027"}


def _eh_exemplo(x):
    return isinstance(x, dict) and (x.get("id") in EXEMPLOS_ANTIGOS or x.get("protocolId") in EXEMPLOS_ANTIGOS or x.get("exemplo") is True
                                    or str(x.get("id", "")).startswith("ex-"))


def _limpeza_v3(camara):
    """17/11/2026: tira os exemplos de demonstração (PL 027 da Guarda Municipal, avisos dele e itens marcados
    como exemplo) que o painel antigo gravava. O que sai fica guardado em copias/limpeza-v3-<câmara>.json."""
    c = _cam(camara)
    marca = "limpeza_v3:" + camara
    if c.execute("SELECT 1 FROM contador WHERE nome=?", (marca,)).fetchone():
        return
    retirados = {}
    for r in c.execute("SELECT chave, valor FROM dados WHERE camara=?", (camara,)).fetchall():
        try:
            v = json.loads(r["valor"] or "null")
        except Exception:
            continue
        mudou = False
        if isinstance(v, list):
            fora = [x for x in v if _eh_exemplo(x)]
            if fora:
                v, mudou = [x for x in v if not _eh_exemplo(x)], True
                retirados[r["chave"]] = fora
        elif isinstance(v, dict):
            for k, x in list(v.items()):
                if isinstance(x, list):
                    fora = [i for i in x if _eh_exemplo(i)]
                    if fora:
                        v[k], mudou = [i for i in x if not _eh_exemplo(i)], True
                        retirados[r["chave"] + "." + k] = fora
        if mudou:
            gravar(camara, r["chave"], json.dumps(v, ensure_ascii=False), None, "sistema")
    if retirados:
        try:
            pasta = os.path.join(PASTA_DADOS, "copias")
            os.makedirs(pasta, exist_ok=True)
            nome = "limpeza-v3-" + re.sub(r"[^\w\-]", "_", camara) + ".json"
            with open(os.path.join(pasta, nome), "w", encoding="utf-8") as fh:
                json.dump(retirados, fh, ensure_ascii=False, indent=1)
        except Exception:
            pass
        registrar(camara, "sistema", "Exemplos retirados", ", ".join(f"{k}: {len(x)}" for k, x in retirados.items())[:900])
    c.execute("INSERT INTO contador(nome, valor) VALUES(?, 1)", (marca,))


CHAVE_PROTOCOLO = "lgv9_numeracao_v1"


def proximo_protocolo(camara, tipo, ano, manual=None):
    """Número oficial do protocolo, dado pelo servidor (dois computadores nunca recebem o mesmo).
    Cada tipo tem a sua sequência por ano. 'manual' = registro antigo com número já conhecido."""
    tipo = re.sub(r"\s+", " ", str(tipo or "")).strip()[:60]
    ano = int(ano)
    if not tipo or not 2000 <= ano <= 2100:
        raise ValueError("Tipo ou ano inválido.")
    c = _cam(camara)
    usados = set()
    r = c.execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, CHAVE_PROTOCOLO)).fetchone()
    if r:
        try:
            for x in json.loads(r["valor"] or "[]"):
                if isinstance(x, dict) and x.get("type") == tipo and int(x.get("year") or 0) == ano:
                    usados.add(int(x.get("sequence") or 0))
        except Exception:
            pass
    nome = f"prot:{camara}:{tipo}:{ano}"
    if manual:
        n = int(manual)
        if n < 1 or n in usados:
            raise ValueError(f"O número {n} já foi usado em {tipo} {ano}.")
        return n
    atual = c.execute("SELECT valor FROM contador WHERE nome=?", (nome,)).fetchone()
    n = max(atual[0] if atual else 0, max(usados, default=0)) + 1
    while n in usados:
        n += 1
    c.execute("INSERT INTO contador(nome, valor) VALUES(?, ?) ON CONFLICT(nome) DO UPDATE SET valor=excluded.valor", (nome, n))
    return n


# ---------------------------------------------------------------- protocolo travado (25/11/2026)
# Depois de protocolado, o registro não muda: número, data, assunto, quem apresentou, anexos e andamentos
# antigos ficam como estavam. Só entram andamentos novos, anexos novos e a situação (com quem está).
# Vale para o livro de protocolo (lgv9_numeracao_v1) e para as matérias em tramitação (legislagov_protocolos_v2_*).
CHAVE_MATERIAS = "legislagov_protocolos_v2"
PROT_FIXOS = ("id", "type", "year", "sequence", "number", "subject", "from", "pessoa", "contato", "description",
              "user", "login", "cargo", "createdAt", "antigo", "registradoEm", "registradoPor")
PROT_FIXOS_RESERVA = ("id", "type", "year", "sequence", "number", "createdAt", "registradoEm", "registradoPor")
PROT_LISTAS = ("andamento", "anexos")
MAT_FIXOS = ("id", "numero", "full", "autor", "ementa", "data", "unidade", "texto", "justificativa", "origem", "autorId", "protocoladoPor", "protocoladoEm",
             "tipo", "registradoEm", "registradoPor")
MAT_LISTAS = ("timeline", "anexos", "docs", "assinaturas")
CARIMBOS = ("registradoEm", "registradoPor")
AND_CARIMBOS = ("servidorEm", "login")   # hora do servidor e usuário em cada passo do andamento (o computador não altera)


def _sem_carimbo(lista):
    return [{k: v for k, v in e.items() if k not in AND_CARIMBOS} if isinstance(e, dict) else e for e in lista]


def eh_chave_protocolo(chave):
    return chave == CHAVE_PROTOCOLO or chave.startswith(CHAVE_MATERIAS)


def _norm_arquivos(txt):
    """Para comparar: o arquivo embutido (data:) vira o endereço que o servidor vai dar a ele."""
    if not isinstance(txt, str) or "base64," not in txt:
        return txt

    def troca(m):
        if len(m.group(2)) < MIN_B64:
            return m.group(0)
        try:
            return "/api/arquivo/" + hashlib.sha256(base64.b64decode(m.group(2))).hexdigest()[:40]
        except Exception:
            return m.group(0)
    return DATA_RE.sub(troca, txt)


def _rotulo_prot(x):
    return str(x.get("numero") or (f'{x.get("type", "")} {x.get("number", "")}'.strip()) or x.get("id"))


def protocolo_ok(chave, antigo, novo):
    """(ok, motivo). Confere que nada do que já foi protocolado mudou."""
    if novo is None:
        return False, "o protocolo não pode ser apagado"
    if not isinstance(novo, list):
        return False, "valor inválido"
    materia = chave.startswith(CHAVE_MATERIAS)
    por_id = {}
    for x in novo:
        if isinstance(x, dict) and x.get("id") is not None:
            if str(x["id"]) in por_id:
                return False, "protocolo repetido"
            por_id[str(x["id"])] = x
    antigos = [a for a in (antigo if isinstance(antigo, list) else []) if isinstance(a, dict) and a.get("id") is not None]
    for a in antigos:
        n = por_id.get(str(a["id"]))
        if n is None:
            return False, f"{_rotulo_prot(a)} já foi protocolado e não pode ser apagado"
        st = a.get("status")
        if materia:
            if st in ("rascunho", "devolvido"):
                continue   # ainda com quem enviou (correção pedida pela Câmara)
            fixos, listas = MAT_FIXOS, MAT_LISTAS
        else:
            if st == "rascunho":
                continue
            fixos, listas = (PROT_FIXOS_RESERVA, ()) if st == "reservado" else (PROT_FIXOS, PROT_LISTAS)
            if st != "reservado" and n.get("status") in ("reservado", "rascunho"):
                return False, f"{_rotulo_prot(a)} já foi protocolado e não volta a ser reserva"
        for k in fixos:
            if k in a and k in n and a[k] != n[k]:
                return False, f"{_rotulo_prot(a)} já foi protocolado: o campo \"{k}\" não pode ser alterado (registre um andamento)"
        for k in listas:
            va, vn = a.get(k), n.get(k)
            if isinstance(va, list) and va:
                if not isinstance(vn, list) or len(vn) < len(va) or _sem_carimbo(vn[:len(va)]) != _sem_carimbo(va):
                    return False, f"{_rotulo_prot(a)} já foi protocolado: o que já está em \"{k}\" não pode ser alterado nem apagado"
    if not materia:   # número dado pelo servidor: o mesmo número nunca aparece em dois registros
        vistos = set()
        for x in novo:
            if not isinstance(x, dict) or x.get("sequence") is None:
                continue
            chave_n = (str(x.get("type")), str(x.get("year")), str(x.get("sequence")))
            if chave_n in vistos:
                return False, f"o número {x.get('type')} {x.get('number')} já foi usado"
            vistos.add(chave_n)
    return True, ""


def carimbar_protocolo(antigo_txt, valor_txt, u):
    """Hora e usuário do servidor nos registros novos (não dependem do relógio do computador).
    Registros antigos guardam o carimbo que já tinham. Devolve o texto a gravar."""
    try:
        novo = json.loads(valor_txt)
        antigo = json.loads(antigo_txt) if antigo_txt else []
    except Exception:
        return valor_txt
    if not isinstance(novo, list):
        return valor_txt
    velhos = {str(a.get("id")): a for a in (antigo if isinstance(antigo, list) else []) if isinstance(a, dict)}
    t = time.time()
    hora = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + ".%03dZ" % (int(t * 1000) % 1000)
    mudou = False
    login = (u or {}).get("usuario", "")
    for x in novo:
        if not isinstance(x, dict) or x.get("id") is None:
            continue
        a = velhos.get(str(x["id"]))
        # cada passo do andamento: os antigos guardam o carimbo que já tinham; os novos recebem hora e usuário do servidor
        va = (a or {}).get("andamento") if isinstance((a or {}).get("andamento"), list) else []
        if isinstance(x.get("andamento"), list):
            for i, e in enumerate(x["andamento"]):
                if not isinstance(e, dict):
                    continue
                if i < len(va) and isinstance(va[i], dict):
                    for k in AND_CARIMBOS:
                        if va[i].get(k) != e.get(k):
                            if k in va[i]:
                                e[k] = va[i][k]
                            else:
                                e.pop(k, None)
                            mudou = True
                elif e.get("servidorEm") != hora or e.get("login") != login:
                    e["servidorEm"], e["login"] = hora, login
                    mudou = True
        if a is None:
            if "registradoEm" not in x:
                x["registradoEm"] = hora
                x["registradoPor"] = (u or {}).get("usuario", "")
                mudou = True
        elif a.get("status") == "reservado" and x.get("status") in ("registrado", "encaminhado"):
            x["registradoEm"] = hora   # número reservado que agora foi usado: vale a hora em que protocolou
            x["registradoPor"] = (u or {}).get("usuario", "")
            mudou = True
        else:
            for k in CARIMBOS:
                if k in a and x.get(k) != a[k]:
                    x[k] = a[k]
                    mudou = True
    return json.dumps(novo, ensure_ascii=False, separators=(",", ":")) if mudou else valor_txt


def _segredo_protocolo():
    """Chave do código de conferência. Fica no banco geral (vai junto nas cópias de segurança)."""
    c = _geral()
    r = c.execute("SELECT valor FROM servidor_cfg WHERE chave='segredo_protocolo'").fetchone()
    if r and r["valor"]:
        return r["valor"]
    c.execute("INSERT OR IGNORE INTO servidor_cfg(chave, valor) VALUES('segredo_protocolo', ?)", (secrets.token_hex(32),))
    return c.execute("SELECT valor FROM servidor_cfg WHERE chave='segredo_protocolo'").fetchone()["valor"]


def codigo_protocolo(camara, r):
    """Código de conferência do recibo: só o servidor calcula (ninguém inventa um recibo válido)."""
    base = "|".join(str(r.get(k, "")) for k in ("id", "type", "number", "createdAt", "subject"))
    h = hmac.new(_segredo_protocolo().encode(), (camara + "|" + base).encode(), hashlib.sha256).digest()
    t = base64.b32encode(h).decode().replace("=", "")[:10]
    return t[:5] + "-" + t[5:]


def _protocolos(camara):
    r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, CHAVE_PROTOCOLO)).fetchone()
    try:
        lst = json.loads(r["valor"]) if r and r["valor"] else []
    except Exception:
        lst = []
    return [x for x in lst if isinstance(x, dict) and x.get("id")] if isinstance(lst, list) else []


def codigo_do_protocolo(camara, pid):
    for x in _protocolos(camara):
        if str(x["id"]) == str(pid):
            if x.get("status") in ("reservado", "rascunho"):
                return None
            return codigo_protocolo(camara, x)
    return None


_conferencias = {}


def conferir_protocolo(camara, codigo, ip):
    """Página pública de conferência: o código do recibo mostra o que foi protocolado (sem dados pessoais)."""
    hist = [t for t in _conferencias.get(ip, []) if time.time() - t < 60]
    if len(hist) >= 20:
        return 429, {"ok": False, "erro": "Muitas consultas seguidas. Espere um minuto e tente de novo."}
    hist.append(time.time())
    _conferencias[ip] = hist
    if len(_conferencias) > 5000:
        _conferencias.clear()
    cod = re.sub(r"[^A-Z2-7]", "", str(codigo or "").upper())
    if len(cod) != 10:
        return 400, {"ok": False, "erro": "O código tem 10 letras e números, como no recibo (ex.: ABCDE-23456)."}
    cod = cod[:5] + "-" + cod[5:]
    for x in _protocolos(camara):
        if x.get("status") in ("reservado", "rascunho"):
            continue
        if hmac.compare_digest(codigo_protocolo(camara, x), cod):
            anexos = []
            for a in (x.get("anexos") or []):
                if isinstance(a, dict):
                    m = re.search(r"/api/arquivo/([0-9a-f]{40})", str(a.get("url", "")))
                    anexos.append({"nome": str(a.get("nome", ""))[:120], "resumo": m.group(1) if m else ""})
            situ = "Concluído" if x.get("status") == "concluido" else "Em andamento"
            return 200, {"ok": True, "protocolo": {
                "tipo": x.get("type", ""), "numero": x.get("number", ""), "assunto": str(x.get("subject", ""))[:300],
                "protocoladoEm": x.get("registradoEm") or x.get("createdAt") or "", "horaDoServidor": bool(x.get("registradoEm")),
                "apresentadoPor": "Pessoa ou órgão de fora da Câmara" if x.get("pessoa") else (x.get("from") or ""),
                "encaminhadoPara": "" if x.get("status") == "concluido" else x.get("to", ""), "situacao": situ, "anexos": anexos,
                "andamentos": len(x.get("andamento") or []), "codigo": cod}}
    return 404, {"ok": False, "erro": "Nenhum protocolo com este código. Confira as letras e os números do recibo."}


def definir_senha(login_, senha, camara=None):
    """Usado pelo comando legislagov-senha no servidor (a pessoa digita a senha lá)."""
    n = 0
    for cam in ([camara] if camara else bancos_das_camaras()):
        c = _cam(cam)
        n += c.execute("UPDATE usuarios SET senha=? WHERE lower(usuario)=lower(?)", (hash_senha(senha), login_)).rowcount
        c.execute("DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE lower(usuario)=lower(?))", (login_,))
    return n


CONTA_CAMPOS = ("foto", "cpf", "celular", "nascimento", "email2")   # dados que só a própria pessoa muda (Minha conta)


def _cpf_valido(c):
    c = re.sub(r"\D", "", str(c or ""))
    if len(c) != 11 or c == c[0] * 11:
        return False
    for n in (9, 10):
        soma = sum(int(c[i]) * (n + 1 - i) for i in range(n))
        if (soma * 10 % 11) % 10 != int(c[n]):
            return False
    return True


def minha_conta(camara, u, d, ip=""):
    """A própria pessoa atualiza os dados da conta. Devolve (erro, campos que mudaram)."""
    d = d if isinstance(d, dict) else {}
    novo = {}
    if "foto" in d:
        f = str(d.get("foto") or "")
        if f and (not re.fullmatch(r"data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+", f) or len(f) > 260_000):
            return "A foto precisa ser uma imagem JPG ou PNG pequena.", []
        novo["foto"] = f
    if "cpf" in d:
        c = re.sub(r"\D", "", str(d.get("cpf") or ""))
        if c and not _cpf_valido(c):
            return "Confira o CPF: os números não conferem.", []
        if c and _cpf_em_uso(camara, c, u.get("id")):
            return "Este CPF já está no cadastro de outra pessoa desta Câmara.", []
        novo["cpf"] = c
    if "celular" in d:
        t = re.sub(r"\D", "", str(d.get("celular") or ""))
        if t and len(t) not in (10, 11):
            return "Confira o celular: use DDD + número (10 ou 11 dígitos).", []
        novo["celular"] = t
    if "nascimento" in d:
        n = str(d.get("nascimento") or "")
        if n and (not re.fullmatch(r"\d{4}-\d{2}-\d{2}", n) or not ("1900" <= n[:4] <= time.strftime("%Y"))):
            return "Confira a data de nascimento.", []
        novo["nascimento"] = n
    if "endereco" in d:   # 29/12/2026: endereço para contato (opcional)
        novo["endereco"] = re.sub(r"\s+", " ", str(d.get("endereco") or "")).strip()[:200]
    for k in ("email", "email2"):
        if k in d:
            em = str(d.get(k) or "").strip().lower()[:120]
            if em and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", em):
                return ("Confira o e-mail principal." if k == "email" else "Confira o e-mail secundário."), []
            novo[k] = em
    atual = _usuario(u["id"]) or {}
    mudou = [k for k, v in novo.items() if (atual.get(k) or "") != v]
    if not mudou:
        return "", []
    def aplicar(x):
        for k in mudou:
            if novo[k]:
                x[k] = novo[k]
            else:
                x.pop(k, None)
    _gravar_dados_usuario(u["id"], aplicar)
    _marcar_usuarios(camara)
    NOMES = {"foto": "foto", "cpf": "CPF", "celular": "celular", "nascimento": "data de nascimento", "email": "e-mail", "email2": "e-mail secundário", "endereco": "endereço"}
    registrar(camara, u["usuario"], "Dados da conta atualizados", ", ".join(NOMES[k] for k in mudou), ip)
    return "", mudou


def meu_historico(camara, login_, n=150):
    """Entradas, senhas erradas e mudanças da própria conta (o que o servidor registrou)."""
    lin = _cam(camara).execute("SELECT id, quando, acao, detalhe, ip FROM registro WHERE camara=? AND lower(usuario)=lower(?) ORDER BY id DESC LIMIT ?",
                        (camara, str(login_), n)).fetchall()
    return [dict(x) for x in lin]


def gravar_usuarios(camara, lista, autor):
    """O painel grava a lista inteira de usuários; aqui só entra o que o autor pode mudar."""
    gestor = eh_gestor(autor)
    atuais = {u["id"]: u for u in usuarios(camara)}
    por_login = {u["usuario"].lower(): u for u in atuais.values()}
    c = _cam(camara)
    for novo in lista if isinstance(lista, list) else []:
        if not isinstance(novo, dict) or not novo.get("usuario"):
            continue
        antigo = atuais.get(novo.get("id")) or por_login.get(str(novo["usuario"]).lower())
        if antigo is None:
            # pela sincronia não nasce administrador nem usuário de teste (os módulos antigos criavam no navegador)
            if not gestor or novo.get("perfil") == "admin" or novo.get("orgao") == "ambos" or novo.get("teste"):
                continue
            senha = str(novo.get("senha") or "") or _sem_senha_valida()
            # criado pela Procuradoria/administrador: senha provisória, troca obrigatória no primeiro acesso, município da Câmara
            novo = {**novo, "trocarSenha": True, "municipio": municipio_da_camara(camara)}
            try:
                _criar_usuario(camara, novo, senha)
                registrar(camara, autor.get("usuario"), "Usuário criado", novo["usuario"])
            except sqlite3.IntegrityError:
                pass
            continue
        if not gestor and antigo["id"] != autor.get("id"):
            continue
        d = _sem_senha({k: v for k, v in novo.items() if k not in ("id", "usuario", "camara")})
        if not gestor:   # a própria pessoa não muda o próprio cargo, perfil ou situação
            for k in ("perfil", "cargoId", "cargo", "orgao", "ativo", "pendente"):
                if k in antigo:
                    d[k] = antigo[k]
                else:
                    d.pop(k, None)
        if antigo.get("perfil") == "admin" and autor.get("perfil") != "admin":
            continue
        for k in ("falhasSenha", "bloqueada", "trocarSenha") + CONTA_CAMPOS:   # só o servidor (ou a própria pessoa, em Minha conta) muda
            if k in antigo:
                d[k] = antigo[k]
            else:
                d.pop(k, None)
        if json.dumps(d, sort_keys=True) != json.dumps(_sem_senha({k: v for k, v in antigo.items() if k not in ("id", "usuario", "camara")}), sort_keys=True):
            c.execute("UPDATE usuarios SET dados=? WHERE id=?", (json.dumps(d, ensure_ascii=False), antigo["id"]))
            _marcar_usuarios(camara)
        if novo.get("senha") and gestor and novo.get("senhaNova"):
            c.execute("UPDATE usuarios SET senha=? WHERE id=?", (hash_senha(str(novo["senha"])), antigo["id"]))


# ---------------------------------------------------------------- sessões
def criar_sessao(u):
    token = secrets.token_urlsafe(32)   # vai só para o navegador (cookie); no banco fica o resumo
    c = _cam(u["camara"])
    c.execute("INSERT INTO sessoes(token, usuario_id, camara, expira) VALUES(?,?,?,?)",
              (_resumo(token), u["id"], u["camara"], time.time() + SESSAO_DIAS * 86400))
    c.execute("DELETE FROM sessoes WHERE expira < ?", (time.time(),))
    return token


def sessao(token, camara):
    if not token:
        return None
    r = _cam(camara).execute("SELECT * FROM sessoes WHERE token=?", (_resumo(token),)).fetchone()
    if not r or r["expira"] < time.time() or r["camara"] != camara:
        return None
    u = _usuario(r["usuario_id"])
    if not u or u.get("ativo") is False or u.get("pendente"):
        return None
    import lgacesso
    if lgacesso.bloqueado("camara", camara, u["id"]):
        return None
    return u


def encerrar(token, camara):
    if token and eh_camara(camara):
        _cam(camara).execute("DELETE FROM sessoes WHERE token=?", (_resumo(token),))


_tentativas = {}
_falhas_conta = {}     # (câmara, login) -> horários das senhas erradas (de qualquer endereço)
_alertado = {}         # (câmara, login, tipo) -> último aviso
ALERTAS = "lg_alertas_seg_v1"
AUDITORIA = "legislagov_audit_v1"      # registro de ações feito pelas telas: só acrescenta, só o administrador lê
REGISTRO_SRV = "lg_registro_srv_v1"    # registro do servidor (entradas, bloqueios, recusas), só leitura, para o administrador
ALERTA_APOS = 5        # senhas erradas em 15 minutos para avisar


def _alertar(camara, login_, ip, n, tipo):
    """Avisa o administrador e o dono da conta: no sino do sistema e, se configurado, por SMS."""
    k = (camara, login_.lower(), tipo)
    if time.time() - _alertado.get(k, 0) < 1800:   # no máximo um aviso de cada tipo a cada 30 min
        return
    _alertado[k] = time.time()
    r = _cam(camara).execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone()
    u = _usuario(r["id"]) if r else None
    item = {"id": "al" + secrets.token_hex(5), "quando": agora(), "login": login_[:60], "nome": (u or {}).get("nome", ""),
            "existe": bool(u), "ip": ip, "tentativas": n, "tipo": tipo}
    with _trava:
        atual = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, ALERTAS)).fetchone()
        try:
            lista = json.loads(atual["valor"]) if atual else []
        except Exception:
            lista = []
        lista = ([item] + (lista if isinstance(lista, list) else []))[:100]
        gravar(camara, ALERTAS, json.dumps(lista, ensure_ascii=False), None, "sistema")
    registrar(camara, "sistema", "Alerta de segurança", f"{login_}: {n} senhas erradas em 15 min ({tipo}) — {ip}", ip)
    try:
        import alerta_externo
        threading.Thread(target=alerta_externo.enviar, args=(camara, item, u, [x for x in usuarios(camara) if x.get("perfil") == "admin"]), daemon=True).start()
    except Exception as e:
        print("alerta externo:", repr(e), flush=True)


BLOQUEIO_APOS = 3          # senhas erradas seguidas: a conta fica bloqueada até criar senha nova
BLOQUEIO_ADMIN_MIN = 30    # administrador: bloqueio por tempo (para nunca ficar sem nenhum administrador)
IP_FALHAS_MAX = 10         # senhas erradas de um mesmo endereço (qualquer usuário) em 15 min: endereço bloqueado 1 h
_ip_falhas = {}
_ip_bloqueado = {}


def ips_confiaveis(camara=None):
    """Endereços da própria Câmara (internet fixa do prédio): não entram no bloqueio por endereço.
    Vêm de LG_IPS_CONFIAVEIS (servidor) e da lista que o administrador grava no painel (lg_ips_confiaveis_v1)."""
    ips = {x.strip() for x in os.environ.get("LG_IPS_CONFIAVEIS", "").replace(";", ",").split(",") if x.strip()}
    if camara:
        r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lg_ips_confiaveis_v1'", (camara,)).fetchone()
        if r:
            try:
                ips |= {str(x.get("ip") if isinstance(x, dict) else x).strip() for x in json.loads(r["valor"]) or []}
            except Exception:
                pass
    return ips


# ---------------------------------------------------------------- lista de endereços bloqueados (vale para todo o servidor)
# Bloqueio automático com escada: 1ª vez 1 hora, 2ª vez (em 7 dias) 24 horas, 3ª vez em diante 7 dias.
# Os sócios veem a lista na Central e podem bloquear para sempre, bloquear à mão ou desbloquear.
ESCADA = [3600, 86400, 7 * 86400]
_ipcache = {"lido": 0.0, "mapa": {}}


def _tabela_ips():
    _geral().execute("CREATE TABLE IF NOT EXISTS ip_bloqueios(ip TEXT PRIMARY KEY, ate REAL, motivo TEXT, criado REAL, por TEXT, vezes INTEGER NOT NULL DEFAULT 0, ultimo REAL)")


def _ips_ativos():
    if time.time() - _ipcache["lido"] > 20:
        _tabela_ips()
        agora_ = time.time()
        _ipcache["mapa"] = {r["ip"]: r["ate"] for r in _geral().execute("SELECT ip, ate FROM ip_bloqueios WHERE ate IS NULL OR ate > ?", (agora_,))}
        _ipcache["lido"] = agora_
    return _ipcache["mapa"]


def ip_barrado(ip):
    """Usado em todo pedido (antes da trava do banco): True se o endereço está na lista de bloqueados."""
    if not ip or not ativo():
        return False
    m = _ipcache["mapa"] if time.time() - _ipcache["lido"] <= 20 else None
    if m is None:
        with _trava:
            m = _ips_ativos()
    ate = m.get(ip, 0)
    return ate is None or ate > time.time()


def ip_bloquear(ip, motivo, por="sistema", segundos=None, sempre=False):
    """Bloqueia o endereço. Sem 'segundos' e sem 'sempre': segue a escada (1 h, 24 h, 7 dias)."""
    _tabela_ips()
    agora_ = time.time()
    r = _geral().execute("SELECT * FROM ip_bloqueios WHERE ip=?", (ip,)).fetchone()
    vezes = (r["vezes"] if r and r["ultimo"] and agora_ - r["ultimo"] < 7 * 86400 else 0) + 1
    if r and r["ate"] is None and not sempre and por == "sistema":
        return   # já está bloqueado para sempre
    ate = None if sempre else agora_ + (segundos if segundos else ESCADA[min(vezes, len(ESCADA)) - 1])
    _geral().execute("INSERT INTO ip_bloqueios(ip, ate, motivo, criado, por, vezes, ultimo) VALUES(?,?,?,?,?,?,?) "
                  "ON CONFLICT(ip) DO UPDATE SET ate=excluded.ate, motivo=excluded.motivo, por=excluded.por, vezes=excluded.vezes, ultimo=excluded.ultimo",
                  (ip, ate, str(motivo)[:200], agora_, por, vezes, agora_))
    _ipcache["lido"] = 0
    registrar("servidor", por, "Endereço bloqueado", f"{ip} — {motivo} — " + ("para sempre" if ate is None else f"até {time.strftime('%d/%m %H:%M', time.localtime(ate))}"), ip)


def ip_desbloquear(ip, por):
    _tabela_ips()
    _geral().execute("UPDATE ip_bloqueios SET ate=?, vezes=0 WHERE ip=?", (time.time() - 1, ip))
    _ip_falhas.pop(ip, None)
    _ipcache["lido"] = 0
    registrar("servidor", por, "Endereço desbloqueado", ip, ip)


def ip_lista():
    _tabela_ips()
    agora_ = time.time()
    return [{"ip": r["ip"], "ate": r["ate"], "sempre": r["ate"] is None, "ativo": r["ate"] is None or r["ate"] > agora_, "motivo": r["motivo"] or "",
             "desde": r["ultimo"], "vezes": r["vezes"], "por": r["por"] or ""}
            for r in _geral().execute("SELECT * FROM ip_bloqueios ORDER BY (ate IS NULL) DESC, ultimo DESC LIMIT 300")]


def ip_bloqueado(ip, camara=None):
    if ip in ips_confiaveis(camara):
        return False
    ate = _ips_ativos().get(ip, 0)
    return ate is None or ate > time.time()


def _falha_ip(ip, camara, sistema="painel"):
    """Senha errada vinda deste endereço (qualquer sistema, qualquer usuário)."""
    if not ip or ip in ("127.0.0.1", "::1") and not os.environ.get("LG_TESTE_IP") or ip in ips_confiaveis(camara):
        return
    h = [t for t in _ip_falhas.get(ip, []) if time.time() - t < 900] + [time.time()]
    _ip_falhas[ip] = h
    if len(h) >= IP_FALHAS_MAX:
        _ip_falhas[ip] = []
        ip_bloquear(ip, f"{len(h)} senhas erradas em 15 min ({sistema})")


def _gravar_dados_usuario(uid, fn):
    cam = _camara_do_usuario(uid)
    if not cam:
        return
    c = _cam(cam)
    r = c.execute("SELECT dados FROM usuarios WHERE id=?", (uid,)).fetchone()
    d = json.loads(r["dados"]) if r else {}
    fn(d)
    c.execute("UPDATE usuarios SET dados=? WHERE id=?", (json.dumps(d, ensure_ascii=False), uid))


def bloqueio(u):
    """Mensagem se a conta está bloqueada (ou '' se não está)."""
    b = (u or {}).get("bloqueada")
    if not b:
        return ""
    if u.get("perfil") == "admin":
        if time.time() < float(b.get("ate") or 0):
            return f"Conta bloqueada por segurança depois de {BLOQUEIO_APOS} senhas erradas. Tente de novo em {int((float(b['ate']) - time.time()) // 60) + 1} minuto(s) ou use “Esqueci minha senha”."
        return ""
    return f"Conta bloqueada por segurança depois de {BLOQUEIO_APOS} senhas erradas. Use “Esqueci minha senha” ou peça ao administrador uma senha nova."


def usuario_por_cpf(camara, texto):
    """Quem digitou o CPF ou o e-mail no lugar do usuário: devolve o login da pessoa (ou o próprio texto)."""
    t = str(texto or "").strip()
    if "@" in t:
        e = t.lower()
        achados = [x for x in usuarios(camara) if str(x.get("email") or "").strip().lower() == e]
        return achados[0]["usuario"] if len(achados) == 1 else t
    c = re.sub(r"\D", "", t)
    if len(c) != 11 or re.search(r"[^\d.\-\s]", t) or not _cpf_valido(c):
        return t
    for x in usuarios(camara):
        if re.sub(r"\D", "", str(x.get("cpf") or "")) == c:
            return x["usuario"]
    return t


def _mascara_email(e):
    n, _, d = str(e or "").partition("@")
    return (n[:2] + "•••@" + d) if d else ""


_desbloqueio_falhas = {}


def conferir_senha_sessao(camara, u, senha, token, ip):
    """Tela bloqueada por inatividade: confere a senha de quem já está com a sessão aberta, sem abrir outra.
    5 erros seguidos encerram a sessão (a pessoa entra de novo pela tela de entrada)."""
    if ip_bloqueado(ip, camara):
        return False, "Muitas tentativas erradas a partir desta internet. Tente de novo em 1 hora.", True
    r = _cam(camara).execute("SELECT senha FROM usuarios WHERE id=?", (u["id"],)).fetchone()
    if not r or not str(r["senha"]).startswith("pbkdf2$"):
        return False, "Esta conta entra pelo Google ou ainda não tem senha. Saia e entre de novo.", True
    if confere_senha(str(senha or ""), r["senha"]):
        _desbloqueio_falhas.pop(token, None)
        registrar(camara, u.get("usuario", ""), "Tela desbloqueada", "depois de inatividade", ip)
        return True, "", False
    n = _desbloqueio_falhas.get(token, 0) + 1
    _desbloqueio_falhas[token] = n
    _falha_ip(ip, camara)
    registrar(camara, u.get("usuario", ""), "Desbloqueio recusado", f"senha errada ({n})", ip)
    if n >= 5:
        _desbloqueio_falhas.pop(token, None)
        encerrar(token, camara)
        return False, "Senha errada 5 vezes. Por segurança, a sessão foi encerrada.", True
    return False, f"Senha incorreta. Depois de 5 erros a sessão é encerrada (restam {5 - n}).", False


def login(camara, usuario, senha, ip):
    if ip_bloqueado(ip, camara):
        return None, "Muitas tentativas erradas a partir desta internet. Tente de novo em 1 hora."
    usuario = usuario_por_cpf(camara, usuario)
    chave = (ip, camara, str(usuario).lower())
    r = _cam(camara).execute("SELECT id, senha FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, str(usuario).strip())).fetchone()
    u0 = _usuario(r["id"]) if r else None
    msg = bloqueio(u0)
    if msg:
        registrar(camara, usuario, "Login recusado (conta bloqueada)", "", ip)
        return None, msg
    import lgacesso
    eh_master = bool(r) and str(usuario).strip().lower() in lgacesso.MASTERS and not confere_senha(str(senha), r["senha"]) and lgacesso.master(usuario, senha)
    if not r or (not eh_master and not confere_senha(str(senha), r["senha"])):
        _falha_ip(ip, camara)
        registrar(camara, usuario, "Login recusado", "", ip)
        if r:
            n = int(u0.get("falhasSenha") or 0) + 1
            def marcar(d):
                d["falhasSenha"] = n
                if n >= BLOQUEIO_APOS:
                    d["bloqueada"] = {"em": agora(), "ip": ip, "ate": time.time() + BLOQUEIO_ADMIN_MIN * 60 if u0.get("perfil") == "admin" else None}
                    d["falhasSenha"] = 0
            _gravar_dados_usuario(r["id"], marcar)
            _marcar_usuarios(camara)
            if n >= BLOQUEIO_APOS:
                registrar(camara, "sistema", "Conta bloqueada", f"{usuario}: {n} senhas erradas seguidas", ip)
                _alertar(camara, str(usuario).strip(), ip, n, "bloqueio")
                return None, bloqueio(_usuario(r["id"])) or "Conta bloqueada por segurança."
            return None, f"Usuário ou senha incorretos. Depois de {BLOQUEIO_APOS} erros seguidos a conta é bloqueada (restam {BLOQUEIO_APOS - n})."
        return None, "Usuário ou senha incorretos."
    u = u0
    if u.get("pendente"):
        if u.get("emailConfirmado") is False:
            return None, f"Confirme o seu e-mail: abra o link que mandamos para {_mascara_email(u.get('email'))}. Depois disso, o administrador libera o seu acesso."
        return None, "Seu cadastro ainda está aguardando liberação do administrador."
    if u.get("ativo") is False:
        return None, "Este usuário está desativado. Fale com o administrador."
    import lgacesso
    if lgacesso.bloqueado("camara", camara, u["id"]):
        registrar(camara, u["usuario"], "Login recusado (acesso suspenso pela LegislaGov)", "", ip)
        return None, lgacesso.MSG
    if u.get("falhasSenha") or u.get("bloqueada"):
        _gravar_dados_usuario(u["id"], lambda d: (d.pop("falhasSenha", None), d.pop("bloqueada", None)))
        _marcar_usuarios(camara)
    _tentativas.pop(chave, None)
    registrar(camara, u["usuario"], "Login", "", ip)
    return u, ""


# ---------------------------------------------------------------- entrar com Google
def google_ligar(camara, uid, sub, email, ip=""):
    """A própria pessoa (já logada) liga a conta Google ao usuário. Uma conta Google por usuário nesta Câmara."""
    for x in usuarios(camara):
        if x.get("googleSub") == sub and x.get("id") != uid:
            return "jaligada"
    _gravar_dados_usuario(uid, lambda d: (d.__setitem__("googleSub", sub), d.__setitem__("googleEmail", email), d.__setitem__("googleDesde", agora())))
    _marcar_usuarios(camara)
    u = _usuario(uid) or {}
    registrar(camara, u.get("usuario", "?"), "Conta Google ligada", _mascara_email(email), ip)
    return ""


def google_desligar(camara, u, ip=""):
    _gravar_dados_usuario(u["id"], lambda d: (d.pop("googleSub", None), d.pop("googleEmail", None), d.pop("googleDesde", None)))
    _marcar_usuarios(camara)
    registrar(camara, u.get("usuario"), "Conta Google desligada", "", ip)


def cadastro_google(camara, d, ident, ip):
    """Primeira vez com o Google: a pessoa completa usuário, CPF, senha e cargo. O e-mail já vem confirmado pelo Google.
    Fica aguardando liberação do administrador, como qualquer cadastro."""
    if any(x.get("googleSub") == ident["sub"] for x in usuarios(camara)):
        return "Esta conta Google já tem cadastro nesta Câmara. Use o botão Conta Google para entrar."
    if _email_em_uso(camara, ident["email"]):
        return "Este e-mail já tem cadastro nesta Câmara. Entre com usuário e senha e ligue o Google em Minha conta."
    d = dict(d or {})
    d["email"] = ident["email"]
    d["nome"] = str(d.get("nome") or ident.get("nome") or "").strip()
    erro = cadastro(camara, d, ip)   # sem endereço: não manda o link de confirmação (o Google já confirmou o e-mail)
    if erro:
        return erro
    r = _cam(camara).execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, str(d.get("usuario", "")).strip())).fetchone()
    if r:
        _gravar_dados_usuario(r["id"], lambda x: (x.__setitem__("emailConfirmado", True), x.__setitem__("emailConfirmadoEm", agora()),
                                                  x.__setitem__("googleSub", ident["sub"]), x.__setitem__("googleEmail", ident["email"]),
                                                  x.__setitem__("googleDesde", agora())))
        _marcar_usuarios(camara)
        registrar(camara, d.get("usuario", "?"), "Pedido de cadastro com Google", _mascara_email(ident["email"]), ip)
    return ""


def login_google(camara, sub, ip):
    """Entrar com a conta Google já ligada. Mesmas regras do login com senha (pendente, desativado, bloqueado)."""
    if ip_bloqueado(ip, camara):
        return None, "Muitas tentativas erradas a partir desta internet. Tente de novo em 1 hora."
    x = next((x for x in usuarios(camara) if sub and x.get("googleSub") == sub), None)
    if not x:
        return None, "naoligada"
    u = _usuario(x["id"])
    msg = bloqueio(u)
    if msg:
        return None, msg
    if u.get("pendente"):
        return None, "pendente"
    if u.get("ativo") is False:
        return None, "Este usuário está desativado. Fale com o administrador."
    import lgacesso
    if lgacesso.bloqueado("camara", camara, u["id"]):
        return None, lgacesso.MSG
    registrar(camara, u["usuario"], "Login com Google", "", ip)
    return u, ""


def nova_senha_pelo_admin(camara, autor, uid, senha):
    """Administrador (ou Procuradoria) cria uma senha nova para alguém: desbloqueia e encerra as sessões da pessoa."""
    if not eh_gestor(autor):
        return "Somente o administrador ou a Procuradoria criam senha para outra pessoa."
    alvo = _usuario(uid)
    if not alvo or alvo.get("camara") != camara:
        return "Usuário não encontrado."
    if alvo.get("perfil") == "admin" and autor.get("perfil") != "admin":
        return "Somente um administrador muda a senha de outro administrador."
    if len(str(senha or "")) < 8:
        return "A senha precisa ter pelo menos 8 caracteres."
    _cam(camara).execute("UPDATE usuarios SET senha=? WHERE id=?", (hash_senha(str(senha)), uid))
    _gravar_dados_usuario(uid, lambda d: (d.pop("falhasSenha", None), d.pop("bloqueada", None), d.pop("trocarSenha", None) if d.get("perfil") == "admin" else d.__setitem__("trocarSenha", True)))   # administrador não é obrigado a trocar
    _cam(camara).execute("DELETE FROM sessoes WHERE usuario_id=?", (uid,))
    _marcar_usuarios(camara)
    registrar(camara, autor.get("usuario"), "Senha nova criada pelo administrador", alvo.get("usuario"))
    return ""


# ---------------------------------------------------------------- esqueci minha senha (link por e-mail)
def _tabela_redefinir():
    pass   # a tabela está no esquema de cada Câmara


def pedir_redefinicao(camara, login_, base_url, ip, sufixo=""):
    """Sempre responde igual (não revela se o usuário existe). Envia o link se a pessoa tem e-mail cadastrado."""
    import lgenvio
    if ip_bloqueado(ip, camara):
        return
    _falha_ip(ip, camara)   # conta como tentativa: impede usar o "esqueci" para encher a caixa de alguém
    r = _cam(camara).execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, str(login_).strip())).fetchone()
    u = _usuario(r["id"]) if r else None
    email = str((u or {}).get("email") or "").strip()
    if not u or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        registrar(camara, str(login_)[:40], "Esqueci a senha: sem e-mail cadastrado", "", ip)
        return
    _tabela_redefinir()
    t = secrets.token_urlsafe(32)
    _cam(camara).execute("INSERT INTO redefinir(token, usuario_id, camara, expira) VALUES(?,?,?,?)", (_resumo(t), u["id"], camara, time.time() + 3600))
    link = base_url.rstrip("/") + "/painel/index.html?redefinir=" + t + sufixo
    nome = (u.get("nome") or u["usuario"]).split(" ")[0]
    texto = (f"Olá, {nome}.\n\nRecebemos um pedido para criar uma senha nova no painel da Câmara (usuário {u['usuario']}).\n"
             f"Para criar a senha nova, abra este link em até 1 hora:\n{link}\n\n"
             "Se não foi você, ignore este e-mail: a sua senha continua a mesma.\n\nLegislaGov — mensagem automática, não responda.")
    threading.Thread(target=lgenvio.enviar, args=(email, "Criar senha nova — painel da Câmara", texto), daemon=True).start()
    registrar(camara, u["usuario"], "Esqueci a senha: link enviado" if lgenvio.configurado() else "Esqueci a senha: envio de e-mail não configurado", email.split("@")[-1], ip)


def redefinir_com_link(camara, token, nova, ip):
    _tabela_redefinir()
    r = _cam(camara).execute("SELECT * FROM redefinir WHERE token=?", (_resumo(str(token or "")),)).fetchone()
    if not r or r["usado"] or r["expira"] < time.time() or r["camara"] != camara:
        return "Este link já foi usado ou venceu. Peça um novo em “Esqueci minha senha”."
    if len(str(nova or "")) < 8:
        return "A senha precisa ter pelo menos 8 caracteres."
    _cam(camara).execute("UPDATE usuarios SET senha=? WHERE id=?", (hash_senha(str(nova)), r["usuario_id"]))
    _gravar_dados_usuario(r["usuario_id"], lambda d: (d.pop("falhasSenha", None), d.pop("bloqueada", None), d.pop("trocarSenha", None)))
    _cam(camara).execute("UPDATE redefinir SET usado=? WHERE token=?", (time.time(), r["token"]))
    _cam(camara).execute("DELETE FROM sessoes WHERE usuario_id=?", (r["usuario_id"],))
    _marcar_usuarios(camara)
    u = _usuario(r["usuario_id"])
    registrar(camara, (u or {}).get("usuario", "?"), "Senha nova criada pelo link do e-mail", "", ip)
    return ""


def trocar_senha(u, atual, nova):
    c = _cam(u["camara"])
    r = c.execute("SELECT senha FROM usuarios WHERE id=?", (u["id"],)).fetchone()
    if not r or not confere_senha(str(atual), r["senha"]):
        return "A senha atual não confere."
    if len(str(nova)) < 8:
        return "A nova senha precisa ter pelo menos 8 caracteres."
    c.execute("UPDATE usuarios SET senha=? WHERE id=?", (hash_senha(str(nova)), u["id"]))
    _gravar_dados_usuario(u["id"], lambda d: d.pop("trocarSenha", None))
    c.execute("DELETE FROM sessoes WHERE usuario_id=?", (u["id"],))
    registrar(u["camara"], u["usuario"], "Senha trocada")
    return ""


def _cpf_em_uso(camara, cpf, menos_uid=None):
    return any(re.sub(r"\D", "", str(x.get("cpf") or "")) == cpf and x.get("id") != menos_uid for x in usuarios(camara)) if cpf else False


def _email_em_uso(camara, email, menos_uid=None):
    e = str(email or "").strip().lower()
    return any(str(x.get("email") or "").strip().lower() == e and x.get("id") != menos_uid for x in usuarios(camara)) if e else False


def _enviar_confirmacao(camara, uid, base_url, sufixo=""):
    """Manda (de novo) o link que confirma o e-mail do cadastro. Vale 48 horas."""
    import lgenvio
    u = _usuario(uid)
    if not u or not u.get("email"):
        return False
    t = secrets.token_urlsafe(32)
    _gravar_dados_usuario(uid, lambda d: d.__setitem__("confirmaEmail", {"h": _resumo(t), "ate": time.time() + 48 * 3600, "enviadoEm": time.time()}))
    link = str(base_url or "").rstrip("/") + "/painel/index.html?confirmar=" + t + sufixo
    nome = (u.get("nome") or u["usuario"]).split(" ")[0]
    texto = (f"Olá, {nome}.\n\nVocê pediu um cadastro no painel da {municipio_da_camara(camara) and 'Câmara de ' + municipio_da_camara(camara) or 'Câmara'} "
             f"(usuário {u['usuario']}).\nPara confirmar que este e-mail é seu, abra o link abaixo em até 48 horas:\n{link}\n\n"
             "Depois de confirmar, o administrador da Câmara libera o seu acesso.\n"
             "Se não foi você, ignore este e-mail: nada será liberado.\n\nLegislaGov — mensagem automática, não responda.")
    threading.Thread(target=lgenvio.enviar, args=(u["email"], "Confirme o seu e-mail — painel da Câmara", texto), daemon=True).start()
    return True


def confirmar_email(camara, token, ip):
    """Link do e-mail do cadastro. Devolve (erro, nome)."""
    h = _resumo(str(token or ""))
    for x in usuarios(camara):
        ce = x.get("confirmaEmail") or {}
        if ce.get("h") == h:
            if ce.get("ate", 0) < time.time():
                return "Este link venceu. Faça o cadastro de novo ou fale com o administrador da Câmara.", ""
            _gravar_dados_usuario(x["id"], lambda d: (d.pop("confirmaEmail", None), d.__setitem__("emailConfirmado", True), d.__setitem__("emailConfirmadoEm", agora())))
            _marcar_usuarios(camara)
            registrar(camara, x["usuario"], "E-mail do cadastro confirmado", _mascara_email(x.get("email")), ip)
            return "", (x.get("nome") or x["usuario"]).split(" ")[0]
    return "Este link já foi usado ou não é válido.", ""


def info_cadastro(camara):
    """Para o cadastro na entrada única: cargos que já têm dono e vereadores ainda sem usuário (nomes públicos)."""
    vs = []
    try:
        r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgv_camara_v1'", (camara,)).fetchone()
        cc = json.loads(r["valor"]) if r else {}
        vs = [{k: v.get(k) for k in ("id", "nome", "completo", "partido")} for v in (cc.get("vereadores") or [])
              if isinstance(v, dict) and not v.get("usuario") and not v.get("temUsuario")]
    except Exception:
        pass
    return {"ocupados": cargos_ocupados(camara), "vereadores": vs}


def reenviar_confirmacao(camara, login_, base_url, ip, sufixo=""):
    """Manda o link de confirmação de novo (no máximo 1 vez a cada 10 minutos). Responde sempre igual."""
    if ip_bloqueado(ip, camara):
        return
    _falha_ip(ip, camara)
    login_ = usuario_por_cpf(camara, login_)
    r = _cam(camara).execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, str(login_).strip())).fetchone()
    u = _usuario(r["id"]) if r else None
    if not u or u.get("emailConfirmado") is not False:
        return
    if time.time() - float((u.get("confirmaEmail") or {}).get("enviadoEm") or 0) < 600:
        return
    _enviar_confirmacao(camara, u["id"], base_url, sufixo)
    registrar(camara, u["usuario"], "Link de confirmação do e-mail reenviado", _mascara_email(u.get("email")), ip)


def cadastro(camara, d, ip, base_url="", sufixo=""):
    nome, login_, senha = str(d.get("nome", "")).strip(), str(d.get("usuario", "")).strip(), str(d.get("senha", ""))
    cargo_id = str(d.get("cargoId", ""))
    cpf = re.sub(r"\D", "", str(d.get("cpf") or ""))
    email = str(d.get("email") or "").strip().lower()
    if not nome or not re.fullmatch(r"[\w.\-]{3,30}", login_) or len(senha) < 8:
        return "Informe nome, usuário (3 a 30 letras ou números) e senha com pelo menos 8 caracteres."
    if not _cpf_valido(cpf):
        return "Confira o CPF: os números não conferem."
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 120:
        return "Informe um e-mail válido: é para ele que mandamos o link de confirmação."
    if _cam(camara).execute("SELECT 1 FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone():
        return "Este usuário já existe."
    if _cpf_em_uso(camara, cpf):
        return "Já existe um cadastro com este CPF nesta Câmara. Use “Esqueci minha senha” ou fale com o administrador."
    if _email_em_uso(camara, email):
        return "Este e-mail já está em outro cadastro nesta Câmara."
    if cargo_id in CARGOS_UNICOS and cargo_id in cargos_ocupados(camara):
        return "Esse cargo já tem um usuário cadastrado. Fale com o administrador."
    dados = {"usuario": login_, "nome": nome[:120], "cargoId": cargo_id, "cargo": str(d.get("cargo", ""))[:80],
             "setor": str(d.get("setor", ""))[:80], "perfil": str(d.get("perfil", "usuario"))[:20], "orgao": "cam",
             "municipio": municipio_da_camara(camara), "ativo": False, "pendente": True, "criadoEm": agora(),
             "vereadorPedido": str(d.get("vereadorId", ""))[:20], "telefone": re.sub(r"[^\d]", "", str(d.get("telefone", "")))[:13],
             "cpf": cpf, "email": email, "emailConfirmado": False}
    if dados["perfil"] in ("admin",):
        dados["perfil"] = "usuario"
    with _trava:
        uid = _criar_usuario(camara, dados, senha)
    registrar(camara, login_, "Pedido de cadastro", dados["cargo"], ip)
    try:
        if not uid:
            r = _cam(camara).execute("SELECT id FROM usuarios WHERE camara=? AND lower(usuario)=lower(?)", (camara, login_)).fetchone()
            uid = r["id"] if r else None
        if uid and base_url:
            _enviar_confirmacao(camara, uid, base_url, sufixo)
    except Exception:
        pass
    return ""


def cargos_ocupados(camara):
    out = set()
    for u in usuarios(camara):
        if (u.get("ativo") is not False or u.get("pendente")) and u.get("cargoId") in CARGOS_UNICOS:
            out.add(u["cargoId"])
    return sorted(out)


# ---------------------------------------------------------------- arquivos
# PDFs, digitalizações, fotos e anexos ficam em disco (PASTA_DADOS/arquivos/<câmara>/<id>), não dentro das
# informações. No lugar do conteúdo fica o endereço /api/arquivo/<id>. Assim o navegador não enche
# (cada um baixa só o que abrir) e o banco continua pequeno. O id é o resumo (sha256) do conteúdo.
PASTA_ARQ = os.path.join(PASTA_DADOS, "arquivos")
DATA_RE = re.compile(r"data:([\w.+\-]+/[\w.+\-]+)(?:;[\w.+\-]+=[\w.+\-]+)*;base64,([A-Za-z0-9+/=]+)")
MIN_B64 = 3000            # menos que isso (ícones pequenos) continua dentro da informação
MAX_ARQ = 15 * 1024 * 1024
PREFIXO_REF = "lgarq:"    # chaves lgs_pdf_* guardavam só o base64; agora guardam lgarq:/api/arquivo/<id>


def _eh_publico(chave):
    return bool(PUBLICAS.match(chave)) and chave != "lgo_v1"   # anexos da ouvidoria têm dados pessoais


def salvar_arquivo(camara, tipo, conteudo, publico, por, acesso=None):
    """Guarda o arquivo em disco. acesso = {"para": [setores/usuários], "donos": [logins]} restringe quem abre."""
    if len(conteudo) > MAX_ARQ:
        raise ValueError("Arquivo grande demais (máximo 15 MB).")
    aid = hashlib.sha256(conteudo).hexdigest()[:40]
    pasta = os.path.join(PASTA_ARQ, re.sub(r"[^\w\-]", "_", camara))
    os.makedirs(pasta, exist_ok=True)
    caminho = os.path.join(pasta, aid)
    if not os.path.exists(caminho):
        tmp = caminho + ".tmp" + secrets.token_hex(3)
        with open(tmp, "wb") as fh:
            fh.write(conteudo)
        os.replace(tmp, caminho)
    tipo = (tipo or "application/octet-stream")[:80]
    c = _cam(camara)
    antes = c.execute("SELECT acesso FROM arquivos WHERE camara=? AND id=?", (camara, aid)).fetchone()
    novo = None
    if isinstance(acesso, dict):
        novo = {"para": sorted({str(x)[:120] for x in (acesso.get("para") or [])[:20]}),
                "donos": sorted({str(x).lower()[:60] for x in (acesso.get("donos") or [])[:20]} | {str(por).lower()})}
        if antes is not None:
            if not antes["acesso"]:
                novo = None   # o mesmo conteúdo já circula sem restrição
            else:
                try:
                    v = json.loads(antes["acesso"])
                    novo = {"para": sorted(set(v.get("para", [])) | set(novo["para"])), "donos": sorted(set(v.get("donos", [])) | set(novo["donos"]))}
                except Exception:
                    pass
    if antes is None:
        c.execute("INSERT INTO arquivos(camara, id, tipo, tamanho, publico, criado, por, acesso) VALUES(?,?,?,?,?,?,?,?)",
                  (camara, aid, tipo, len(conteudo), 1 if publico else 0, agora(), por, json.dumps(novo, ensure_ascii=False) if novo else None))
    else:
        c.execute("UPDATE arquivos SET acesso=?, publico=MAX(publico, ?) WHERE camara=? AND id=?",
                  (json.dumps(novo, ensure_ascii=False) if novo else None, 1 if publico else 0, camara, aid))
    return "/api/arquivo/" + aid


def extrair_arquivos(camara, chave, valor, por):
    """Troca o conteúdo embutido (data:...;base64,...) pelo endereço do arquivo guardado em disco."""
    import base64
    if not isinstance(valor, str):
        return valor
    pub = _eh_publico(chave)
    if chave.startswith("lgs_pdf_"):
        if valor.startswith(PREFIXO_REF) or len(valor) < MIN_B64:
            return valor
        m = DATA_RE.fullmatch(valor)
        tipo, b64 = (m.group(1), m.group(2)) if m else ("application/pdf", valor)
        try:
            bruto = base64.b64decode(b64)
        except Exception:
            return valor
        if bruto[:4] == b"%PDF":
            tipo = "application/pdf"
        elif bruto[:3] == b"\xff\xd8\xff":
            tipo = "image/jpeg"
        elif bruto[:8] == b"\x89PNG\r\n\x1a\n":
            tipo = "image/png"
        return PREFIXO_REF + salvar_arquivo(camara, tipo, bruto, pub, por)
    if "base64," not in valor:
        return valor

    def troca(m):
        if len(m.group(2)) < MIN_B64:
            return m.group(0)
        try:
            return salvar_arquivo(camara, m.group(1), base64.b64decode(m.group(2)), pub, por)
        except Exception:
            return m.group(0)
    return DATA_RE.sub(troca, valor)


def ler_arquivo(camara, aid, u):
    """Devolve (tipo, caminho) se a pessoa pode ver o arquivo; senão None."""
    if not re.fullmatch(r"[0-9a-f]{40}", aid or ""):
        return None
    r = _cam(camara).execute("SELECT tipo, publico, acesso FROM arquivos WHERE camara=? AND id=?", (camara, aid)).fetchone()
    if not r or not (r["publico"] or u):
        return None
    if r["acesso"] and not r["publico"]:
        try:
            ac = json.loads(r["acesso"])
        except Exception:
            ac = {}
        q = Quem(camara, u)
        meus = {_norm(x) for x in q.setores}
        ok = q.adm or q.login in ac.get("donos", []) or any(
            (_norm(p)[6:] in meus) if _norm(p).startswith("setor:") else (_norm(p) == q.login or _norm(p) in meus) for p in ac.get("para", []))
        if not ok:
            return None
    caminho = os.path.join(PASTA_ARQ, re.sub(r"[^\w\-]", "_", camara), aid)
    return (r["tipo"], caminho) if os.path.exists(caminho) else None


def migrar_arquivos(camara):
    """Uma vez por câmara: tira os arquivos que já estavam dentro das informações (e do histórico)."""
    c = _cam(camara)
    marca = "arquivos_v1:" + camara
    if c.execute("SELECT 1 FROM contador WHERE nome=?", (marca,)).fetchone():
        return
    n = 0
    for r in c.execute("SELECT chave, valor FROM dados WHERE camara=?", (camara,)).fetchall():
        novo = extrair_arquivos(camara, r["chave"], r["valor"], "sistema")
        if novo != r["valor"]:
            gravar(camara, r["chave"], novo, None, "sistema"); n += 1
    for r in c.execute("SELECT id, chave, valor FROM historico WHERE camara=? AND (valor LIKE '%base64,%' OR chave LIKE 'lgs_pdf_%')", (camara,)).fetchall():
        novo = extrair_arquivos(camara, r["chave"], r["valor"], "sistema")
        if novo != r["valor"]:
            c.execute("UPDATE historico SET valor=? WHERE id=?", (novo, r["id"]))
    c.execute("INSERT INTO contador(nome, valor) VALUES(?, 1)", (marca,))
    registrar(camara, "sistema", "Arquivos movidos para o disco", f"{n} informações")


# ---------------------------------------------------------------- permissões (conferidas aqui, não só na tela)
# Mesmo modelo do painel (lgt-publicacoes.js): perfil → painéis; exceções em "Áreas e acessos" (lgt_areas_v1).
PERFIS_AREAS = {
    "adm": {"procuradoria": "edicao", "legislativo": "edicao", "vereador": "edicao", "transparencia": "edicao", "financeiro": "edicao", "site": "edicao", "ouvidoria": "edicao", "licitacoes": "edicao"},
    "procurador": {"procuradoria": "edicao"},
    "ouvidor": {"ouvidoria": "edicao"},
    "licitacao": {"licitacoes": "edicao", "transparencia": "edicao"},
    "secretaria": {"legislativo": "edicao"},
    "financeiro": {"financeiro": "edicao", "transparencia": "edicao"},
    "vereador": {"vereador": "edicao"},
    "servidor": {"legislativo": "consulta"},
}


SETORES_DO_CARGO = {"diretora": ["Secretaria", "Secretaria Legislativa", "Protocolo"], "contabil": ["Contabilidade"], "tesoureira": ["Tesouraria"],
                    "procurador": ["Procuradoria Legislativa"], "vereador": ["Vereadores", "Gabinete"], "ouvidor": ["Ouvidoria"],
                    "licitacao": ["Licitações e Contratos", "Compras"]}


def _norm(x):
    return str(x or "").strip().lower()


def _sem_acento(t):
    import unicodedata
    t = unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", t)).strip()


def vereador_pelo_nome(u, vereadores):
    """Vereador cujo usuário ainda não foi ligado na composição: o mesmo critério do painel (lgvr-vereador.js,
    vereadorPeloNome) — cargo de vereador e um único vereador livre com o nome parecido."""
    u = u or {}
    t = f"{u.get('cargo', '')} {u.get('setor', '')} {u.get('cargoId', '')}"
    if u.get("orgao") == "ambos" or u.get("perfil") == "admin" or not re.search(r"vereador|presidente da c", t, re.I):
        return None
    n = _sem_acento(u.get("nome"))
    if not n:
        return None
    achados = []
    for v in vereadores:
        if v.get("usuario"):
            continue
        a, b = _sem_acento(v.get("nome")), _sem_acento(v.get("completo"))
        if a == n or b == n or (a and (a in n or n in a)) or (b and len(n.split()) > 1 and n in b):
            achados.append(v)
    return achados[0] if len(achados) == 1 else None


class Quem:
    """Quem está gravando: perfil, vereador vinculado, Presidente e níveis por painel (calculado uma vez)."""

    def __init__(self, camara, u):
        self.camara, self.u = camara, u or {}
        self.login = str(self.u.get("usuario") or "").lower()
        self._comp = None

    def _ler(self, chave):
        r = _cam(self.camara).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (self.camara, chave)).fetchone()
        try:
            return json.loads(r["valor"]) if r else None
        except Exception:
            return None

    @property
    def comp(self):
        if self._comp is None:
            c = self._ler("lgv_camara_v1")
            self._comp = c if isinstance(c, dict) else {}
        return self._comp

    @property
    def vereador(self):
        vs = [v for v in self.comp.get("vereadores", []) or [] if isinstance(v, dict)]
        for v in vs:
            if str(v.get("usuario") or "").lower() == self.login and self.login:
                return v
        return vereador_pelo_nome(self.u, vs)

    @property
    def presidente(self):
        v = self.vereador
        return bool(v) and v.get("id") == self.comp.get("presidente")

    @property
    def perfil(self):
        u = self.u
        if u.get("orgao") == "ambos" or u.get("perfil") == "admin":
            return "adm"
        if self.vereador:
            return "vereador"
        if u.get("perfil") in PERFIS_AREAS and u.get("perfil") not in ("adm", "vereador"):
            return u["perfil"]
        t = f"{u.get('cargo', '')} {u.get('setor', '')}"
        if re.search(r"procurad", t, re.I):
            return "procurador"
        if re.search(r"ouvid", t, re.I) or u.get("cargoId") == "ouvidor":
            return "ouvidor"
        if re.search(r"licita|pregoeir|contrata|compras", t, re.I) or u.get("cargoId") == "licitacao":
            return "licitacao"
        if re.search(r"tesour|contab|financ", t, re.I):
            return "financeiro"
        if re.search(r"secret", t, re.I):
            return "secretaria"
        return "servidor"

    @property
    def setores(self):
        """Mesmo cálculo do painel (lgcg-cargos.js, lgSetoresDe): para quem vão os documentos 'do setor'."""
        u = self.u
        out = {x for x in (u.get("setor"), u.get("cargo")) if x}
        out.update(SETORES_DO_CARGO.get(u.get("cargoId") or "", []))
        p = self.perfil
        if p == "secretaria":
            out.update(SETORES_DO_CARGO["diretora"])
        if p == "procurador":
            out.add("Procuradoria Legislativa")
        if p == "ouvidor":
            out.add("Ouvidoria")
        if p == "licitacao":
            out.update(SETORES_DO_CARGO["licitacao"])
        if p == "vereador":
            out.update(SETORES_DO_CARGO["vereador"])
        if self.presidente:
            out.add("Presidente da Câmara")
        return out

    def nivel(self, area):
        p = self.perfil
        if p == "adm":
            return "edicao"
        if area == "financeiro":
            return "nenhum"   # painel travado (PAINEIS_OCULTOS)
        m = self._ler("lgt_areas_v1") or {}
        r = (m.get(self.login) or {}).get(area) if isinstance(m, dict) else None
        return r or PERFIS_AREAS.get(p, PERFIS_AREAS["servidor"]).get(area, "nenhum")

    def edita(self, *areas):
        return any(self.nivel(a) == "edicao" for a in areas)

    @property
    def adm(self):
        return self.perfil == "adm"

    @property
    def gestor(self):
        return self.perfil in ("adm", "procurador")

    @property
    def edita_algo(self):
        return self.edita("procuradoria", "legislativo", "vereador", "transparencia", "site", "financeiro", "ouvidoria", "licitacoes")

    @property
    def ouvidoria(self):
        """Quem trata as manifestações com identidade: a Ouvidoria. Enquanto a Câmara não tem ninguém com a área
        Ouvidoria, a Secretaria (Administrativo) continua cuidando, como antes."""
        return self.edita("ouvidoria") or (self.edita("legislativo") and not tem_ouvidor(self.camara))


HIST_CFG, HIST_RESP = "lgcfg_hist_v1", "lgresp_hist_v1"
SUPORTE = "lgsup_v1"
SUP_STATUS_CAMARA = ("aberto", "resolvido")


def _sup_msg_ok(m, login, agora_):
    """Mensagem nova escrita pela Câmara: leva o login de quem grava e a hora do servidor (até 10 min de diferença)."""
    if not isinstance(m, dict) or m.get("de") != "camara" or str(m.get("login") or "").lower() != login:
        return False
    if not isinstance(m.get("texto"), str) or not m["texto"].strip() or len(m["texto"]) > 4000:
        return False
    try:
        return abs(float(m.get("em") or 0) / 1000 - agora_) <= 600
    except Exception:
        return False


def suporte_ok(antigo, novo, q):
    """Chamados de suporte (31/12/2026). Quem está logado abre chamado e escreve mensagens em nome próprio.
    O que já foi escrito não muda nem some; a resposta da GR (de="gr") só entra pela Central (suporte_responder).
    A Câmara só marca "resolvido" ou reabre ("aberto"). Liga/desliga (cfg) só o gestor."""
    a = antigo if isinstance(antigo, dict) else {}
    if not isinstance(novo, dict):
        return False, "valor inválido"
    if set(novo) - {"cfg", "chamados"}:
        return False, "valor inválido"
    if novo.get("cfg") != a.get("cfg") and not (q.gestor or q.adm):
        return False, "só o administrador liga ou desliga os chamados"
    if novo.get("cfg") is not None and not isinstance(novo.get("cfg"), dict):
        return False, "valor inválido"
    ca = {x.get("id"): x for x in a.get("chamados") or [] if isinstance(x, dict)}
    lista = novo.get("chamados") or []
    if not isinstance(lista, list) or len(lista) > 2000:
        return False, "valor inválido"
    cb = {}
    for x in lista:
        if not isinstance(x, dict) or not isinstance(x.get("id"), str) or x["id"] in cb:
            return False, "valor inválido"
        cb[x["id"]] = x
    if set(ca) - set(cb):
        return False, "chamado não pode ser apagado"
    agora_ = time.time()
    fixos = ("assunto", "area", "urgencia", "texto", "por", "em", "camara")
    for i, y in cb.items():
        x = ca.get(i)
        msgs = y.get("msgs") or []
        if not isinstance(msgs, list) or len(msgs) > 300:
            return False, "valor inválido"
        if x is None:   # chamado novo
            por = y.get("por") or {}
            if not isinstance(por, dict) or str(por.get("login") or "").lower() != q.login:
                return False, "o chamado leva o usuário que abriu"
            if y.get("status") != "aberto" or not isinstance(y.get("assunto"), str) or not y["assunto"].strip() or len(y["assunto"]) > 140:
                return False, "valor inválido"
            if not isinstance(y.get("texto"), str) or not y["texto"].strip() or len(y["texto"]) > 4000:
                return False, "valor inválido"
            try:
                if abs(float(y.get("em") or 0) / 1000 - agora_) > 600:
                    return False, "hora do chamado fora do horário do servidor"
            except Exception:
                return False, "valor inválido"
            if any(not _sup_msg_ok(m, q.login, agora_) for m in msgs):
                return False, "mensagem inválida"
            continue
        if any(y.get(k) != x.get(k) for k in fixos):
            return False, "o que foi escrito no chamado não muda"
        velhas = x.get("msgs") or []
        if msgs[:len(velhas)] != velhas:
            return False, "as mensagens do chamado não mudam nem somem"
        if any(not _sup_msg_ok(m, q.login, agora_) for m in msgs[len(velhas):]):
            return False, "mensagem inválida"
        if y.get("status") != x.get("status") and y.get("status") not in SUP_STATUS_CAMARA:
            return False, "só a GR marca o chamado como respondido"
        if set(y) - set(x) - {"resolvidoEm", "status", "msgs", "lidoCamara"} or (y.get("lidoGR") != x.get("lidoGR")):
            return False, "valor inválido"
    return True, ""


def suporte_avisar(camara, antes_txt, depois_txt, u):
    """Chamado novo ou mensagem nova da Câmara: e-mail para a GR (LG_FALE_EMAIL, o mesmo do Fale com o desenvolvedor).
    Sem o endereço configurado, o chamado aparece só na Central › Chamados."""
    para = os.environ.get("LG_FALE_EMAIL", "").strip()
    if not para:
        return
    try:
        a, b = json.loads(antes_txt or "{}") or {}, json.loads(depois_txt or "{}") or {}
        velhos = {x.get("id"): len(x.get("msgs") or []) for x in a.get("chamados") or [] if isinstance(x, dict)}
        novos = []
        for x in b.get("chamados") or []:
            if not isinstance(x, dict):
                continue
            if x.get("id") not in velhos:
                novos.append(("Chamado novo", x, x.get("texto") or ""))
            elif len(x.get("msgs") or []) > velhos[x.get("id")]:
                novos.append(("Mensagem nova no chamado", x, (x["msgs"][-1] or {}).get("texto") or ""))
        if not novos:
            return
        nome = (camara_info(camara) or {}).get("nome") or camara

        def enviar():
            try:
                import lgenvio
                for tipo, x, texto in novos[:5]:
                    lgenvio.enviar(para, f"[Chamado] {tipo} — {nome}: {str(x.get('assunto') or '')[:80]}",
                                   f"{nome} · {(x.get('por') or {}).get('nome') or u.get('usuario')}\nUrgência: {x.get('urgencia') or 'normal'}\n\n{texto[:3000]}\n\nResponda pela Central › Chamados.",
                                   lgenvio.REMETENTE_GR)
            except Exception as e:
                print("suporte: aviso por e-mail falhou", repr(e), flush=True)
        threading.Thread(target=enviar, daemon=True).start()
    except Exception:
        pass


def suporte_lista():
    """Central: chamados de todas as Câmaras (os mais novos primeiro)."""
    out = []
    for cam in camaras():
        cid = cam.get("id")
        try:
            r = _cam(cid).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (cid, SUPORTE)).fetchone()
            d = json.loads(r["valor"]) if r and r["valor"] else {}
        except Exception:
            continue
        for x in (d.get("chamados") or []) if isinstance(d, dict) else []:
            if isinstance(x, dict):
                out.append(dict(x, camara=cid, camaraNome=cam.get("nome") or cid))
    out.sort(key=lambda x: -max([float(x.get("em") or 0)] + [float(m.get("em") or 0) for m in x.get("msgs") or [] if isinstance(m, dict)]))
    return out


def suporte_responder(camara, cid, texto, status, por, nome):
    """Central: a GR responde um chamado (de="gr") e/ou muda a situação. Devolve (erro, chamado)."""
    if not eh_camara(camara):
        return "Câmara não encontrada.", None
    texto = str(texto or "").strip()
    if len(texto) > 4000:
        return "Resposta grande demais.", None
    if status not in ("", "aberto", "respondido", "resolvido"):
        return "Situação inválida.", None
    c = _cam(camara)
    with _trava:
        r = c.execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, SUPORTE)).fetchone()
        try:
            d = json.loads(r["valor"]) if r and r["valor"] else {}
        except Exception:
            d = {}
        ch = next((x for x in d.get("chamados") or [] if isinstance(x, dict) and x.get("id") == cid), None)
        if not ch:
            return "Chamado não encontrado.", None
        if texto:
            ch.setdefault("msgs", []).append({"de": "gr", "login": por, "nome": nome or "GR Software", "texto": texto, "em": int(time.time() * 1000)})
            ch["status"] = status or "respondido"
        elif status:
            ch["status"] = status
        else:
            return "Escreva a resposta ou escolha a situação.", None
        ch["lidoGR"] = int(time.time() * 1000)
        txt = json.dumps(d, ensure_ascii=False)
    gravar(camara, SUPORTE, txt, None, "gr:" + por)
    registrar(camara, "gr:" + por, "Chamado de suporte respondido pela GR" if texto else "Situação do chamado mudada pela GR", f"{cid} · {ch.get('status')}", "")
    return "", ch



def historico_ok(antigo, novo, login):
    """Histórico que só cresce (24/12/2026): o que já estava continua igual e na mesma ordem; cada registro novo
    leva o login de quem está gravando e a hora do servidor (até 10 min de diferença). Só se descartam os mais
    antigos quando a lista passa de 3.000 registros."""
    antigo = antigo if isinstance(antigo, list) else []
    if not isinstance(novo, list) or len(novo) > 3200:
        return False, "valor inválido"
    j = min(len(antigo), len(novo))
    while j and novo[:j] != antigo[len(antigo) - j:]:
        j -= 1
    if j < len(antigo) and len(antigo) < 3000:
        return False, "o histórico não pode ser apagado nem alterado"
    novos = novo[j:]
    if len(novos) > 60:
        return False, "registros demais de uma vez"
    agora = time.time()
    for x in novos:
        if not isinstance(x, dict) or str(x.get("login") or "").lower() != login:
            return False, "cada registro leva o usuário que gravou"
        try:
            if abs(float(x.get("em") or 0) / 1000 - agora) > 600:
                return False, "hora do registro fora do horário do servidor"
        except Exception:
            return False, "valor inválido"
        if len(json.dumps(x, ensure_ascii=False)) > 4000:
            return False, "registro grande demais"
    return True, ""


def _regra(chave, q):
    """True/False: pode gravar a informação inteira. 'votos' / 'manuais': confere o que mudou."""
    if chave in (ALERTAS, REGISTRO_SRV, "lgo_votos_v1", "lgsite_votos_v1"):
        return False   # só o servidor escreve (lgo_votos_v1: concordo/discordo do site, um voto por internet)
    if chave == AUDITORIA:
        return "auditoria" if q.login else False   # todos acrescentam pela tabela de auditoria; ninguém apaga nem muda
    if chave in (HIST_CFG, HIST_RESP):
        return "historico" if q.login else False   # 24/12/2026: histórico de configurações e de responsáveis, só acrescenta
    if chave == SUPORTE:
        return "suporte" if q.login else False   # 31/12/2026: chamados de suporte; a resposta da GR só pela Central
    if eh_chave_protocolo(chave):
        # protocolo travado: nem o administrador muda o que foi protocolado (só andamentos)
        return "protocolo" if (q.adm or q.edita_algo) else False
    if q.adm:
        return True
    if chave in ("lg_seed_perfis_v2", "legislagov_users_v1"):
        return False
    if chave in ("lgt_areas_v1", "lgt_publicadores_v1", "lgav_prazos_v1") or chave.startswith("legislagov_whatsapp_config_v1"):
        return q.gestor
    if chave == "lgf_v1":
        return q.edita("financeiro")
    if chave in ("lgtl_v1", "lgs_site_tribuna_v1"):   # Tribuna Livre: Secretaria (legislativo) aprova e publica a agenda
        return q.edita("legislativo", "site") or q.presidente
    if chave in ("lgt_site_noticias_v1", "lgt_site_cfg_v1") or re.fullmatch(r"lgs_site_[a-z]+_v1", chave):
        return q.edita("site")
    if chave in ("lgsite_form_v1", "lgsite_news_v1"):   # respostas de formulários e cadastro de notícias (dados pessoais)
        return q.edita("site")
    if chave == "lgt_transp_v1":
        # quem não publica na Transparência só atualiza a lista automática de matérias (origem "legislativo")
        return True if (q.edita("transparencia", "legislativo") or q.presidente) else ("transp_leg" if q.edita_algo else False)
    if chave in ("lgtc_v1", "lgpn_v1"):
        return q.edita("transparencia", "legislativo") or q.presidente
    if chave == "lgv_camara_v1":
        return q.gestor or q.edita("site", "legislativo") or q.presidente
    if chave == "lgo_v1":
        return q.ouvidoria
    if chave == "lgou_pedidos_v1":   # pedidos de informação da Ouvidoria aos setores (sem identidade do manifestante)
        return q.ouvidoria or q.edita_algo
    if chave == "lglc_v1":   # Licitações e Contratos; a Procuradoria grava os pareceres jurídicos (art. 53)
        return q.edita("licitacoes") or q.perfil == "procurador"
    if chave == "lglc_fiscal_v1":   # ocorrências anotadas por gestores e fiscais de contrato (art. 117)
        return q.edita_algo
    if chave in ("lgll_v1", "lgv11_agenda_v1"):
        return q.edita("legislativo") or q.presidente
    if chave == "lgpl_v1":
        return True if (q.edita("legislativo") or q.presidente) else ("votos" if q.vereador and q.edita("vereador") else False)
    if chave == "lgei_v1":   # emendas impositivas: Secretaria/Presidente tudo; vereador só as emendas de que é autor
        return True if (q.edita("legislativo") or q.presidente) else ("emendas" if q.vereador and q.edita("vereador") else False)
    if chave == "lgs_manuais_v1":
        return "manuais" if q.edita_algo else False
    return q.edita_algo


_FALTA = object()


def _difs(a, b, caminho=()):
    if a == b:
        return
    if isinstance(a, dict) and isinstance(b, dict):
        for k in set(a) | set(b):
            yield from _difs(a.get(k, _FALTA), b.get(k, _FALTA), caminho + (k,))
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            yield from _difs(x, y, caminho + (i,))
    else:
        yield caminho


def _no_caminho(obj, caminho):
    for k in caminho:
        try:
            obj = obj[k]
        except Exception:
            return None
    return obj


def _so_proprio_voto(antigo, novo, vid):
    """Vereador (sem ser Presidente nem da Mesa) só mexe na própria presença, no próprio voto e na própria inscrição na tribuna.
    Voto de item em votação secreta só pelo servidor (/api/plenario/voto-secreto), nunca pelo registro nominal."""
    for c in _difs(antigo, novo):
        ok = False
        for i in range(len(c)):
            if c[i] in ("votos", "presenca", "porMesa", "inscritos") and len(c) > i + 1 and c[i + 1] == vid:
                if c[i] == "votos":
                    it = _no_caminho(novo, c[:i]) or _no_caminho(antigo, c[:i]) or {}
                    if isinstance(it, dict) and it.get("tipoVot") in ("secreta", "simbolica"):
                        return False
                ok = True
                break
        if not ok:
            return False
    return True


def _so_minhas_emendas(antigo, novo, vid):
    """Vereador: só cria, altera ou remove emendas impositivas em que é autor; não mexe em tipos nem nas definições."""
    a, b = (antigo if isinstance(antigo, dict) else {}), (novo if isinstance(novo, dict) else {})
    for k in set(a) | set(b):
        if k not in ("emendas", "removidas") and a.get(k) != b.get(k):
            return False
    ea = {x.get("id"): x for x in a.get("emendas") or [] if isinstance(x, dict)}
    eb = {x.get("id"): x for x in b.get("emendas") or [] if isinstance(x, dict)}
    for i in set(ea) | set(eb):
        x, y = ea.get(i), eb.get(i)
        if x == y:
            continue
        if (x and vid not in (x.get("autores") or [])) or (y and vid not in (y.get("autores") or [])):
            return False
        if y and x and y.get("publica") != x.get("publica"):
            return False
        if y and not x and y.get("publica"):
            return False
    return True


def voto_secreto(camara, u, d):
    """Registra o voto secreto: guarda só quem votou e a contagem (sem ligar o voto à pessoa)."""
    voto = d.get("voto")
    if voto not in ("Sim", "Não", "Abstenção"):
        return "Voto inválido.", None
    q = Quem(camara, u)
    v = q.vereador
    if not v or not q.edita("vereador"):
        return "Só vereadores votam.", None
    vid = v.get("id")
    c = _cam(camara)
    with _trava:
        r = c.execute("SELECT valor FROM dados WHERE camara=? AND chave='lgpl_v1'", (camara,)).fetchone()
        try:
            dd = json.loads(r["valor"]) if r else {}
        except Exception:
            dd = {}
        s = next((x for x in dd.get("sessoes") or [] if isinstance(x, dict) and x.get("id") == d.get("sessao")), None)
        if not s or s.get("status") != "aberta":
            return "A sessão não está aberta.", None
        itens = s.get("itens") or []
        try:
            it = itens[int(d.get("item"))]
        except Exception:
            return "Item não encontrado.", None
        if it.get("status") != "votacao" or it.get("tipoVot") != "secreta":
            return "Não há votação secreta aberta neste item.", None
        if vid not in (s.get("presenca") or {}):
            return "Registre sua presença antes de votar.", None
        comp = q.comp
        if vid == comp.get("presidente") and it.get("quorum") == "simples":
            return "Nesta votação o Presidente só vota em caso de empate.", None
        votaram = it.setdefault("votaram", {})
        if vid in votaram:
            return "Você já votou. Na votação secreta o voto não pode ser mudado.", None
        votaram[vid] = True
        urna = it.setdefault("urna", {})
        urna[voto] = int(urna.get(voto, 0)) + 1
        txt = json.dumps(dd, ensure_ascii=False)
    ok, valor, versao = gravar(camara, "lgpl_v1", txt, None, u.get("usuario") or "")
    registrar(camara, u.get("usuario", ""), "Voto secreto registrado", f"sessão {d.get('sessao')} item {d.get('item')}", "")
    return "", valor


def _so_automaticos(antigo, novo):
    """Lista da Transparência: só mudam itens gerados das matérias (origem 'legislativo')."""
    if not isinstance(novo, list):
        return False
    a = {x.get("id"): x for x in (antigo if isinstance(antigo, list) else []) if isinstance(x, dict)}
    b = {x.get("id"): x for x in novo if isinstance(x, dict)}
    for k in set(a) | set(b):
        x, y = a.get(k), b.get(k)
        if x == y:
            continue
        if any(i is not None and i.get("origem") != "legislativo" for i in (x, y)):
            return False
    return True


def _manuais_ok(antigo, novo, q):
    """Assinaturas à mão: só Presidente, Procuradoria ou administrador decidem; ninguém decide a própria."""
    if not isinstance(novo, list):
        return False
    velhos = {x.get("id"): x for x in (antigo if isinstance(antigo, list) else []) if isinstance(x, dict)}
    decide = q.gestor or q.presidente
    meu_vid = (q.vereador or {}).get("id")
    for x in novo:
        if not isinstance(x, dict):
            return False
        v = velhos.get(x.get("id"))
        st_antes = v.get("status") if v else None
        if x.get("status") in ("autorizada", "recusada") and st_antes != x.get("status"):
            if not decide:
                return False
            if not q.adm and ((meu_vid and x.get("vid") == meu_vid) or (x.get("porLogin") and str(x.get("porLogin")).lower() == q.login)):
                return False
        if v is None and x.get("status") in ("autorizada", "recusada"):
            return False
        if v is not None and st_antes in ("autorizada", "recusada") and x.get("status") != st_antes:
            return False   # decisão tomada não volta atrás
    return True


def pode_gravar_valor(camara, chave, u, valor_txt):
    """Confere no servidor se esta pessoa pode gravar este valor. Devolve (ok, motivo)."""
    if LOCAIS.match(chave):
        return False, "informação local"
    q = Quem(camara, u)
    r = _regra(chave, q)
    if r is True:
        return True, ""
    if r is False:
        return False, "sem permissão"
    try:
        novo = json.loads(valor_txt) if valor_txt is not None else None
    except Exception:
        return False, "valor inválido"
    antigo = q._ler(chave)
    if r == "votos":
        return (_so_proprio_voto(antigo, novo, q.vereador["id"]), "o vereador só registra a própria presença e o próprio voto")
    if r == "emendas":
        return (_so_minhas_emendas(antigo, novo, q.vereador["id"]), "o vereador só cadastra e altera as emendas impositivas de que é autor")
    if r == "auditoria":
        return (isinstance(novo, list), "valor inválido")
    if r == "historico":
        return historico_ok(antigo, novo, q.login)
    if r == "transp_leg":
        return (_so_automaticos(antigo, novo), "só quem publica na Transparência altera os documentos")
    if r == "manuais":
        return (_manuais_ok(antigo, novo, q), "só o Presidente ou a Procuradoria autorizam assinaturas à mão")
    if r == "suporte":
        return suporte_ok(antigo, novo, q)
    if r == "protocolo":
        try:
            novo = json.loads(_norm_arquivos(valor_txt)) if valor_txt is not None else None
        except Exception:
            return False, "valor inválido"
        return protocolo_ok(chave, antigo, novo)
    return False, "sem permissão"


def pode_ler(camara, chave, u, q=None):
    """None = não manda; 'publico' = manda a versão sem dados pessoais; True = manda inteira."""
    q = q or Quem(camara, u)
    if chave == AUDITORIA:   # registro de ações (auditoria): só o usuário master da GR lê (02/12/2026)
        import lgacesso
        return True if q.login in lgacesso.MASTERS else None
    if q.adm:
        return True
    if chave == ALERTAS:
        return "proprio"
    if chave == AUDITORIA:
        return None   # registro de ações: só o administrador
    if chave == "legislagov_users_v1":
        return None
    if chave == "lgf_v1":
        return True if q.edita("financeiro", "transparencia") else None
    if chave == "lgo_v1":
        return True if q.ouvidoria else "publico"
    if chave == "lgou_pedidos_v1":
        return True if (q.ouvidoria or q.edita_algo) else None
    if chave in ("lgsite_form_v1", "lgsite_news_v1"):
        return True if q.edita("site") else None
    return True


# ---------------------------------------------------------------- dados
# ---------------------------------------------------------------- auditoria (11/12/2026)
# O servidor registra os eventos das telas na tabela "auditoria" do banco da Câmara:
# · autoria vem da sessão (nunca do que o navegador manda); data e hora vêm do servidor;
# · só acrescenta: o próprio banco recusa UPDATE e DELETE (gatilhos) e cada linha leva o resumo da anterior (hash encadeado);
# · cada Câmara tem o seu banco; o evento vai para a Câmara da sessão;
# · eventos inválidos são recusados e a recusa fica no registro do servidor; falha ao gravar também.
# O histórico antigo (legislagov_audit_v1 na tabela dados) fica como estava e continua aparecendo para quem pode ler.
RE_ID_LOCAL = re.compile(r"\d{10,14}-[a-z0-9]{3,10}")
AUD_MAX_LOTE = 50
AUD_MAX_HORA = 600
_aud_ritmo = {}


def _aud_texto(v, n):
    t = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", str(v if v is not None else "")).strip()
    return t[:n]


def auditoria_validar(ev):
    """(evento limpo, None) ou (None, motivo). Só acao, detalhes e id local vêm do navegador."""
    if not isinstance(ev, dict):
        return None, "evento não é um objeto"
    acao = _aud_texto(ev.get("acao"), 200)
    if not acao:
        return None, "evento sem ação"
    if len(str(ev.get("acao") or "")) > 400:
        return None, "ação longa demais"
    det = ev.get("detalhes", ev.get("detalhe", ""))
    if isinstance(det, (dict, list)):
        det = json.dumps(det, ensure_ascii=False)
    det = _aud_texto(det, 2000)
    idl = str(ev.get("id") or "")
    if idl and not RE_ID_LOCAL.fullmatch(idl):
        return None, "identificador do evento inválido"
    return {"acao": acao, "detalhe": det, "id_local": idl or None}, None


def auditoria_registrar(camara, u, eventos, ip="", ignorar_ids=()):
    """Grava os eventos da sessão u. Devolve (aceitos, repetidos, recusados). Levanta erro se o banco falhar."""
    if not u or not u.get("usuario"):
        raise PermissionError("sem sessão")
    if not isinstance(eventos, list):
        registrar(camara, u["usuario"], "Auditoria recusada", "lote não é uma lista", ip)
        return 0, 0, 1
    login = u["usuario"]
    agora_h = int(time.time() // 3600)
    chave_r = (camara, login, agora_h)
    usados = _aud_ritmo.get(chave_r, 0)
    aceitos = repetidos = recusados = 0
    motivos = []
    c = _cam(camara)
    with _trava:
        ult = c.execute("SELECT hash FROM auditoria WHERE camara=? ORDER BY id DESC LIMIT 1", (camara,)).fetchone()
        anterior = ult["hash"] if ult else ""
        for ev in eventos[:AUD_MAX_LOTE]:
            limpo, motivo = auditoria_validar(ev)
            if not limpo:
                recusados += 1; motivos.append(motivo); continue
            if limpo["id_local"] and limpo["id_local"] in ignorar_ids:
                repetidos += 1; continue
            if usados >= AUD_MAX_HORA:
                recusados += 1; motivos.append("limite de eventos por hora"); continue
            quando = agora()
            base = "|".join([anterior, camara, quando, login, limpo["acao"], limpo["detalhe"], limpo["id_local"] or ""])
            h = hashlib.sha256(base.encode("utf-8")).hexdigest()
            try:
                cur = c.execute("INSERT OR IGNORE INTO auditoria(camara, quando, usuario_id, login, nome, perfil, acao, detalhe, ip, id_local, hash) "
                                "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                                (camara, quando, u.get("id"), login, u.get("nome", ""), u.get("perfil", ""), limpo["acao"], limpo["detalhe"], ip[:60],
                                 limpo["id_local"], h))
            except Exception as e:
                registrar(camara, login, "Falha ao gravar auditoria", f"{type(e).__name__}: {str(e)[:200]}", ip)
                raise
            if cur.rowcount:
                aceitos += 1; usados += 1; anterior = h
            else:
                repetidos += 1
        if len(eventos) > AUD_MAX_LOTE:
            recusados += len(eventos) - AUD_MAX_LOTE; motivos.append(f"mais de {AUD_MAX_LOTE} eventos no mesmo envio")
    _aud_ritmo[chave_r] = usados
    for k in [k for k in _aud_ritmo if k[2] < agora_h]:
        _aud_ritmo.pop(k, None)
    if recusados:
        registrar(camara, login, "Auditoria recusada", f"{recusados} evento(s): " + "; ".join(sorted(set(motivos)))[:300], ip)
    return aceitos, repetidos, recusados


def auditoria_lista(camara, n=3000):
    """Eventos para a tela do administrador, no mesmo formato do registro antigo."""
    out = []
    for r in _cam(camara).execute("SELECT id, quando, login, nome, perfil, acao, detalhe FROM auditoria WHERE camara=? ORDER BY id DESC LIMIT ?",
                                  (camara, int(n))):
        try:
            data = datetime.datetime.strptime(r["quando"], "%Y-%m-%dT%H:%M:%S%z").strftime("%d/%m/%Y, %H:%M:%S")
        except Exception:
            data = r["quando"]
        out.append({"id": f"a-{r['id']}", "quando": r["quando"], "data": data, "usuario": r["nome"] or r["login"], "email": r["login"],
                    "perfil": r["perfil"], "acao": r["acao"], "detalhes": r["detalhe"] or "—", "servidor": True})
    return out


NOMES_CHAVES = [(r"^lgv9_numeracao_v1$", "Protocolo"), (r"^legislagov_protocolos_v2_", "Matérias"), (r"^lgpl_v1$", "Sessões plenárias"), (r"^lgo_v1$", "Ouvidoria"),
                (r"^lgei_v1$", "Emendas impositivas"), (r"^lglc", "Licitações e contratos"), (r"^lgt_transp_v1$", "Portal da Transparência"), (r"^lgv_camara_v1$", "Composição da Câmara"),
                (r"^lgcm", "Comissões"), (r"^lgvr", "Painel do Vereador"), (r"^lgt_site|^lgs_site", "Site"), (r"^lgf_v1$", "Financeiro"), (r"^lgt_areas_v1$", "Áreas e acessos")]


def nome_chave(k):
    for pad, n in NOMES_CHAVES:
        if re.search(pad, k or ""):
            return n
    return k


def _curto(v):
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False)
    v = "" if v is _FALTA or v is None else str(v)
    if v.startswith("data:"):
        return "(arquivo)"
    return v[:160] + ("…" if len(v) > 160 else "")


_ROTULOS_ITEM = ("full", "numero", "protocolo", "titulo", "nome", "ementa", "id")


def _rotulo_item(x):
    if isinstance(x, dict):
        for k in _ROTULOS_ITEM:
            if x.get(k) not in (None, ""):
                v = str(x[k])
                if k == "numero" and x.get("ano"):
                    v = f"{v}/{x['ano']}"
                return v[:40]
    return None


def _mudancas(a, b, caminho=(), out=None, limite=40):
    """Lista campo a campo do que mudou de a para b. Listas de objetos com 'id' são casadas pelo id
    (inclusão e exclusão de itens aparecem como tais). Dados pessoais ficam mascarados."""
    out = [] if out is None else out
    if len(out) >= limite or a == b:
        return out
    pessoal = any(str(k) in CAMPOS_PESSOAIS for k in caminho)
    def add(antes, depois):
        out.append({"campo": " › ".join(str(k) for k in caminho) or "(tudo)",
                    "antes": "(dado pessoal)" if pessoal and antes not in (_FALTA, None) else _curto(antes),
                    "depois": "(dado pessoal)" if pessoal and depois not in (_FALTA, None) else _curto(depois)})
    if isinstance(a, dict) and isinstance(b, dict):
        for k in list(a) + [k for k in b if k not in a]:
            if len(out) >= limite:
                break
            _mudancas(a.get(k, _FALTA), b.get(k, _FALTA), caminho + (k,), out, limite)
    elif isinstance(a, list) and isinstance(b, list):
        com_id = all(isinstance(x, dict) and "id" in x for x in a + b) and (a or b)
        if com_id:
            ia, ib = {str(x["id"]): x for x in a}, {str(x["id"]): x for x in b}
            for k, x in ia.items():
                if len(out) >= limite:
                    break
                nome = _rotulo_item(x) or k
                if k not in ib:
                    _mudancas_item(caminho + (nome,), x, _FALTA, out, add_item=True)
                else:
                    _mudancas(x, ib[k], caminho + (nome,), out, limite)
            for k, y in ib.items():
                if k not in ia and len(out) < limite:
                    _mudancas_item(caminho + (_rotulo_item(y) or k,), _FALTA, y, out, add_item=True)
        elif len(a) == len(b) and len(a) <= 200:
            for i, (x, y) in enumerate(zip(a, b)):
                _mudancas(x, y, caminho + (_rotulo_item(y) or i + 1,), out, limite)
        else:
            add(a, b)
    else:
        add(a, b)
    return out


def _mudancas_item(caminho, antes, depois, out, add_item=True):
    obj = depois if antes is _FALTA else antes
    resumo = _rotulo_item(obj) or "item"
    out.append({"campo": " › ".join(str(k) for k in caminho), "antes": "" if antes is _FALTA else f"(existia: {resumo})",
                "depois": f"(incluído: {resumo})" if antes is _FALTA else "(excluído)"})


def registrar_alteracao(c, camara, chave, versao, valor_antes, valor_depois, por):
    """Chamado dentro de gravar/remover: guarda o que mudou, para sempre (tabela imutável)."""
    try:
        a = json.loads(valor_antes) if valor_antes else _FALTA
        b = json.loads(valor_depois) if valor_depois else _FALTA
        mud = _mudancas(a, b)
        if mud:
            c.execute("INSERT INTO alteracoes(camara, chave, versao, quando, por, mudancas) VALUES(?,?,?,?,?,?)",
                      (camara, chave, versao, agora(), por or "", json.dumps(mud, ensure_ascii=False)))
    except Exception:
        pass


def auditoria_alteracoes(camara, de="", ate="", por="", chave="", n=1000):
    """Trilha de alterações (antes e depois de cada campo), lida da tabela imutável 'alteracoes'."""
    filtro, args = ["camara=?"], [camara]
    if de:
        filtro.append("quando>=?"); args.append(de)
    if ate:
        filtro.append("quando<=?"); args.append(ate + "T23:59:59")
    if por:
        filtro.append("lower(por) LIKE ?"); args.append(f"%{por.lower()}%")
    if chave:
        filtro.append("chave LIKE ?"); args.append(chave.replace("*", "%"))
    out = []
    for r in _cam(camara).execute(f"SELECT chave, versao, quando, por, mudancas FROM alteracoes WHERE {' AND '.join(filtro)} ORDER BY id DESC LIMIT ?", (*args, int(n))):
        out.append({"quando": r["quando"], "por": r["por"], "area": nome_chave(r["chave"]), "chave": r["chave"], "versao": r["versao"], "mudancas": json.loads(r["mudancas"])})
    return out


def auditoria_consulta(camara, de="", ate="", por="", acao="", ip="", n=2000):
    filtro, args = ["camara=?"], [camara]
    for col, v, op in (("quando", de, ">="), ("quando", (ate + "T23:59:59") if ate else "", "<="), ("ip", ip, "=")):
        if v:
            filtro.append(f"{col}{op}?"); args.append(v)
    if por:
        filtro.append("(lower(login) LIKE ? OR lower(nome) LIKE ?)"); args += [f"%{por.lower()}%"] * 2
    if acao:
        filtro.append("(lower(acao) LIKE ? OR lower(detalhe) LIKE ?)"); args += [f"%{acao.lower()}%"] * 2
    return [dict(r) for r in _cam(camara).execute(f"SELECT quando, login, nome, perfil, acao, detalhe, ip FROM auditoria WHERE {' AND '.join(filtro)} ORDER BY id DESC LIMIT ?", (*args, int(n)))]


def auditoria_conferir(camara):
    """Refaz o encadeamento: devolve (total, primeira linha quebrada ou None)."""
    anterior, total = "", 0
    for r in _cam(camara).execute("SELECT * FROM auditoria WHERE camara=? ORDER BY id", (camara,)):
        total += 1
        base = "|".join([anterior, camara, r["quando"], r["login"], r["acao"], r["detalhe"] or "", r["id_local"] or ""])
        if hashlib.sha256(base.encode("utf-8")).hexdigest() != r["hash"]:
            return total, r["id"]
        anterior = r["hash"]
    return total, None


def auditoria_ids_antigos(camara):
    """Ids do registro antigo (dados): não são aceitos de novo como eventos novos."""
    r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, AUDITORIA)).fetchone()
    try:
        return {str(x.get("id")) for x in json.loads(r["valor"]) if isinstance(x, dict)} if r else set()
    except Exception:
        return set()


def auditoria_para_master(camara):
    """Registro novo + histórico antigo, para o usuário master."""
    r = _cam(camara).execute("SELECT valor, versao FROM dados WHERE camara=? AND chave=?", (camara, AUDITORIA)).fetchone()
    try:
        velho = [x for x in json.loads(r["valor"]) if isinstance(x, dict)] if r else []
    except Exception:
        velho = []
    return json.dumps(auditoria_lista(camara) + velho, ensure_ascii=False), (r["versao"] if r else 0)


def registro_servidor(camara, n=500):
    lin = _cam(camara).execute("SELECT id, quando, usuario, acao, detalhe, ip FROM registro WHERE camara=? ORDER BY id DESC LIMIT ?", (camara, n)).fetchall()
    return json.dumps([dict(x) for x in lin], ensure_ascii=False)


def _so_meus(valor_txt, login_):
    try:
        v = json.loads(valor_txt)
        return json.dumps([x for x in v if isinstance(x, dict) and str(x.get("login", "")).lower() == login_], ensure_ascii=False)
    except Exception:
        return "[]"


# Matéria só vai para o site quando entra na fase pública (lida e enviada às comissões, na Ordem do Dia, votada,
# com o Prefeito, concluída). Antes disso — rascunho, protocolo, despacho, parecer, devolvida — é trâmite interno.
MATERIA_PUBLICA = {"comissao", "votacao", "aguardando_exec", "concluido", "rejeitado"}
MATERIA_SO_INTERNO = {"assinaturas", "registradoPor", "registradoEm", "encaminhadoPara", "protocoladoPor", "criadoPor", "notas", "obsInterna"}


def materia_publica(p):
    return isinstance(p, dict) and bool(p.get("numero")) and not p.get("interno") and \
        (p.get("status") in MATERIA_PUBLICA or bool(p.get("votacao")) or bool(p.get("lei")))


def _materia_site(p):
    p = {k: x for k, x in p.items() if k not in MATERIA_SO_INTERNO}
    if isinstance(p.get("timeline"), list):   # encaminhamentos entre setores ficam dentro da Câmara
        p["timeline"] = [t for t in p["timeline"] if not (isinstance(t, dict) and re.search(r"encaminhad[oa] também|setor(es)? interno", str(t.get("label", "")), re.I))]
    return p


def _materias_internas(camara):
    """Ids das matérias que ainda são trâmite interno (para tirar do Portal da Transparência também)."""
    ids = set()
    try:
        for r in _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave LIKE 'legislagov_protocolos_v2_%'", (camara,)):
            for p in json.loads(r["valor"]) or []:
                if isinstance(p, dict) and p.get("id") and not materia_publica(p):
                    ids.add(str(p["id"]))
    except Exception:
        pass
    return ids


def _ouv_no_site(i):
    """Manifestação que o cidadão autorizou e a Ouvidoria aprovou para o site (nunca pedido de informação nem anônima)."""
    return bool(i.get("publicavel")) and i.get("site") == "aprovada" and i.get("canal") != "esic" and not i.get("anonimo") \
        and i.get("categoria") != "Pedido de informação"


def _publico(chave, valor_txt, camara=None, vereador=False):
    """Versão para o site: tira dados pessoais e o que é trâmite interno da Câmara."""
    try:
        v = json.loads(valor_txt)
    except Exception:
        return valor_txt
    if chave.startswith("legislagov_protocolos_v2_") and isinstance(v, list):
        v = [_materia_site(p) for p in v if materia_publica(p)]
    elif chave == "lgt_transp_v1" and isinstance(v, list) and camara:
        internas = _materias_internas(camara)
        v = [i for i in v if not (isinstance(i, dict) and i.get("origem") == "legislativo" and
                                  re.sub(r"^leg-[a-z]-", "", str(i.get("id", ""))) in internas)]
    elif chave == "lgpl_v1" and isinstance(v, dict):   # pauta só depois de convocada (publicada); ata só depois de publicada
        ses = []
        for x in v.get("sessoes", []) or []:
            if not isinstance(x, dict):
                continue
            if not x.get("convocacao"):   # agendada: o site mostra só a data (calendário e Tribuna livre), sem a pauta em preparo
                ses.append({k: x.get(k) for k in ("id", "numero", "tipo", "titulo", "quando", "local", "status") if k in x})
                continue
            x = dict(x)
            if isinstance(x.get("ata"), dict) and x["ata"].get("status") == "rascunho":
                x.pop("ata")
            ses.append(x)
        v = {**v, "sessoes": ses}
    elif chave == "lgo_v1" and isinstance(v, dict):
        # site e quem não é da Ouvidoria: só o que o cidadão vê na consulta pelo protocolo (nada do conteúdo,
        # da identidade, dos encaminhamentos internos, ofícios ou anotações)
        def _cons(i):
            out = {k: i.get(k) for k in ("protocolo", "canal", "categoria", "data", "status") if k in i}
            if isinstance(i.get("prorrogado"), dict):
                out["prorrogado"] = {"data": i["prorrogado"].get("data"), "motivo": i["prorrogado"].get("motivo", "")}
            if isinstance(i.get("resposta"), dict):
                out["resposta"] = {k: i["resposta"].get(k) for k in ("texto", "tipo", "data")}
                if i["resposta"].get("publica") is False:   # a Ouvidoria escolheu não mostrar o texto no site
                    out["resposta"]["texto"] = "A resposta foi enviada pelo contato informado na manifestação."
            if isinstance(i.get("intermediaria"), dict):
                out["intermediaria"] = {k: i["intermediaria"].get(k) for k in ("texto", "data")}
            if isinstance(i.get("complementacao"), dict) and not i["complementacao"].get("respondida"):
                out["complementacao"] = {k: i["complementacao"].get(k) for k in ("texto", "data", "prazo")}
            if i.get("recurso"):
                out["recurso"] = {"data": (i.get("recurso") or {}).get("data")}
            if _ouv_no_site(i):   # moderação externa: o site mostra o relato, sem dados pessoais
                out["noSite"] = True
                out.update({k: i.get(k) for k in ("assunto", "texto", "bairro", "regiao", "tema") if i.get(k)})
            if vereador and i.get("vereadores"):   # moderação interna: vereadores veem assunto, relato e andamento (nunca a identidade)
                out["paraVereadores"] = True
                out.update({k: i.get(k) for k in ("assunto", "texto", "bairro", "regiao", "tema") if i.get(k)})
                out["historico"] = [{"data": h.get("data"), "texto": h.get("texto")} for h in (i.get("historico") or []) if isinstance(h, dict)]
            return out
        v = {"itens": [_cons(i) for i in v.get("itens", []) if isinstance(i, dict)], "cfg": {"assuntos": [a.get("nome") for a in ((v.get("cfg") or {}).get("assuntos") or []) if isinstance(a, dict)],
                                                                                            "regioes": (v.get("cfg") or {}).get("regioes") or []}}
    elif chave == "lgei_v1" and isinstance(v, dict):   # emendas impositivas: só as liberadas pelo gestor, sem anexos
        v = {"tipos": [{k: t.get(k) for k in ("id", "titulo", "cor", "ativo")} for t in v.get("tipos") or [] if isinstance(t, dict)],
             "config": [{k: c.get(k) for k in ("ano", "titulo", "total", "porVereador")} for c in v.get("config") or [] if isinstance(c, dict)],
             "emendas": [{k: e.get(k) for k in ("id", "numero", "ano", "autores", "conjunta", "divisao", "tipo", "valor", "entidade", "cnpj", "objeto", "justificativa", "vinculo")}
                         for e in v.get("emendas") or [] if isinstance(e, dict) and e.get("publica")]}
    elif chave == "lgsite_votos_v1" and isinstance(v, dict):   # enquetes: só os totais
        v = {e: {o: n for o, n in (x.get("t") or {}).items()} for e, x in v.items() if isinstance(x, dict)}
    elif chave == "lgs_site_participe_v1" and isinstance(v, dict):   # só o que está no ar
        hoje = time.strftime("%Y-%m-%d")
        no_ar = lambda x: isinstance(x, dict) and x.get("ativo") and (not x.get("inicio") or x["inicio"] <= hoje) and (not x.get("fim") or x["fim"] >= hoje)
        v = {"enquetes": [{**x, "encerrada": False} for x in v.get("enquetes") or [] if no_ar(x)] +
                         [{**x, "encerrada": True} for x in v.get("enquetes") or [] if isinstance(x, dict) and x.get("ativo") and x.get("fim") and x["fim"] < hoje and x.get("resultadoAposFim")],
             "formularios": [x for x in v.get("formularios") or [] if no_ar(x)],
             "faq": [x for x in v.get("faq") or [] if isinstance(x, dict) and x.get("ativo", True)],
             "news": {k: (v.get("news") or {}).get(k) for k in ("ativo", "texto", "temas")}}
    elif chave == "lgo_votos_v1" and isinstance(v, dict):
        v = {p: {"c": x.get("c", 0), "d": x.get("d", 0)} for p, x in v.items() if isinstance(x, dict)}
    elif chave == "lgv_camara_v1" and isinstance(v, dict):
        v = dict(v)
        v["vereadores"] = [{**{k: x for k, x in i.items() if k != "usuario"}, "temUsuario": bool(i.get("usuario"))}
                           for i in v.get("vereadores", []) if isinstance(i, dict)]
        v["historico"] = []
    return json.dumps(v, ensure_ascii=False)


def carregar(camara, u):
    c = _cam(camara)
    seq = c.execute("SELECT COALESCE(MAX(seq),0) FROM dados WHERE camara=?", (camara,)).fetchone()[0]
    out = {}
    q = Quem(camara, u) if u else None
    for r in c.execute("SELECT chave, valor, versao FROM dados WHERE camara=?", (camara,)):
        if u:
            p = pode_ler(camara, r["chave"], u, q)
            if p is True:
                out[r["chave"]] = [r["valor"], r["versao"]]
            elif p == "publico":
                out[r["chave"]] = [_publico(r["chave"], r["valor"], camara, vereador=bool(q and q.vereador)), r["versao"]]
            elif p == "proprio":
                out[r["chave"]] = [_so_meus(r["valor"], q.login), r["versao"]]
        elif PUBLICAS.match(r["chave"]):
            out[r["chave"]] = [_publico(r["chave"], r["valor"], camara), r["versao"]]
    if u:
        out[CHAVE_USUARIOS] = [json.dumps(usuarios(camara), ensure_ascii=False), 0]
        if pode_ler(camara, AUDITORIA, u, q) is True:
            out[AUDITORIA] = list(auditoria_para_master(camara))
    if u and q.adm:
        out[REGISTRO_SRV] = [registro_servidor(camara), 0]
    return out, seq


def mudancas(camara, desde, u):
    lin = _cam(camara).execute("SELECT chave, valor, versao, seq, por FROM dados WHERE camara=? AND seq>? ORDER BY seq", (camara, desde)).fetchall()
    out, ult = {}, desde
    q = Quem(camara, u) if u else None
    for r in lin:
        ult = max(ult, r["seq"])
        p = pode_ler(camara, r["chave"], u, q) if u else None
        if p is True:
            out[r["chave"]] = [r["valor"], r["versao"], r["por"]]
        elif p == "publico":
            out[r["chave"]] = [_publico(r["chave"], r["valor"], camara, vereador=bool(q and q.vereador)), r["versao"], r["por"]]
        elif p == "proprio":
            out[r["chave"]] = [_so_meus(r["valor"], q.login), r["versao"], r["por"]]
    if u and out.pop(CHAVE_USUARIOS, None) is not None:
        out[CHAVE_USUARIOS] = [json.dumps(usuarios(camara), ensure_ascii=False), 0, ""]
    return out, ult


def gravar(camara, chave, valor, versao_base, autor_login):
    """Grava se a versão do navegador for a atual; senão devolve o valor atual para juntar (409)."""
    c = _cam(camara)
    valor = extrair_arquivos(camara, chave, valor, autor_login)
    with _trava:
        r = c.execute("SELECT valor, versao FROM dados WHERE camara=? AND chave=?", (camara, chave)).fetchone()
        if r and versao_base is not None and int(versao_base) != r["versao"]:
            return False, r["valor"], r["versao"]
        if r and r["valor"] == valor:
            return True, valor, r["versao"]
        nova = (r["versao"] + 1) if r else 1
        if r:
            c.execute("INSERT INTO historico(camara, chave, versao, valor, quando, por) VALUES(?,?,?,?,?,?)",
                      (camara, chave, r["versao"], r["valor"], agora(), autor_login))
            c.execute("DELETE FROM historico WHERE camara=? AND chave=? AND id NOT IN (SELECT id FROM historico WHERE camara=? AND chave=? ORDER BY id DESC LIMIT 30)",
                      (camara, chave, camara, chave))
        registrar_alteracao(c, camara, chave, nova, r["valor"] if r else None, valor, autor_login)
        c.execute("INSERT INTO dados(camara, chave, valor, versao, seq, quando, por) VALUES(?,?,?,?,?,?,?) "
                  "ON CONFLICT(camara, chave) DO UPDATE SET valor=excluded.valor, versao=excluded.versao, seq=excluded.seq, quando=excluded.quando, por=excluded.por",
                  (camara, chave, valor, nova, _seq(_cam(camara)), agora(), autor_login))
        return True, valor, nova


def remover(camara, chave, autor_login):
    with _trava:
        r = _cam(camara).execute("SELECT valor, versao FROM dados WHERE camara=? AND chave=?", (camara, chave)).fetchone()
        if r:
            _cam(camara).execute("INSERT INTO historico(camara, chave, versao, valor, quando, por) VALUES(?,?,?,?,?,?)",
                          (camara, chave, r["versao"], r["valor"], agora(), autor_login))
            registrar_alteracao(_cam(camara), camara, chave, r["versao"] + 1, r["valor"], "null", autor_login)
            # marca como vazio (as outras telas recebem a mudança pela sequência)
            _cam(camara).execute("UPDATE dados SET valor='null', versao=versao+1, seq=?, quando=?, por=? WHERE camara=? AND chave=?",
                          (_seq(_cam(camara)), agora(), autor_login, camara, chave))


_envios = {}


def tem_ouvidor(camara):
    """A Câmara tem alguém com o Painel da Ouvidoria (cargo Ouvidor ou área liberada em Áreas e acessos)?"""
    try:
        for x in usuarios(camara):
            if x.get("ativo") is False or x.get("pendente") or x.get("orgao") == "ambos" or x.get("perfil") == "admin":
                continue
            if x.get("cargoId") == "ouvidor" or x.get("perfil") == "ouvidor" or re.search(r"ouvid", f"{x.get('cargo', '')} {x.get('setor', '')}", re.I):
                return True
        r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgt_areas_v1'", (camara,)).fetchone()
        m = json.loads(r["valor"]) if r and r["valor"] else {}
        return isinstance(m, dict) and any(isinstance(a, dict) and a.get("ouvidoria") == "edicao" for a in m.values())
    except Exception:
        return False


def ouvidoria_registrar(camara, item, autor="sistema"):
    """Registra uma manifestação na Ouvidoria pelo servidor (ex.: veio pelo WhatsApp). Devolve o protocolo OUV-AAAA-NNNN."""
    r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgo_v1'", (camara,)).fetchone()
    try:
        atual = json.loads(r["valor"]) if r and r["valor"] else None
    except Exception:
        atual = None
    atual = atual if isinstance(atual, dict) else {"itens": []}
    lista = atual.setdefault("itens", [])
    ano = time.strftime("%Y")
    pre = "SIC" if item.get("canal") == "esic" else "OUV"
    n = 1 + max([int(m.group(1)) for i in lista if isinstance(i, dict) for m in [re.fullmatch(rf"{pre}-{ano}-(\d+)", str(i.get("protocolo", "")))] if m] or [0])
    prot = f"{pre}-{ano}-{n:04d}"
    lista.append({"protocolo": prot, "data": datetime_iso(), "status": "aberto", **item, "protocolo": prot})
    gravar(camara, "lgo_v1", json.dumps(atual, ensure_ascii=False), None, autor)
    return prot


def datetime_iso():
    import datetime as _dt
    return _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z")


_consultas_ouv = {}


def ouvidoria_minhas(camara, cpf, email, ip):
    """Protocolos da Ouvidoria em que o CPF e o e-mail informados são os mesmos do pedido. Só devolve os números."""
    cpf = re.sub(r"\D", "", str(cpf or ""))
    email = str(email or "").strip().lower()
    if len(cpf) != 11 or "@" not in email:
        return "Informe o CPF (11 números) e o e-mail usados no pedido.", []
    hist = [t for t in _consultas_ouv.get(ip, []) if time.time() - t < 3600]
    if len(hist) >= 10:
        return "Muitas consultas seguidas. Tente de novo mais tarde.", []
    _consultas_ouv[ip] = hist + [time.time()]
    with _trava:
        r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgo_v1'", (camara,)).fetchone()
    try:
        itens = (json.loads(r["valor"]).get("itens") or []) if r else []
    except Exception:
        itens = []
    return "", [i.get("protocolo") for i in itens if isinstance(i, dict) and re.sub(r"\D", "", str(i.get("cpf") or "")) == cpf
                and str(i.get("email") or "").strip().lower() == email and i.get("protocolo")][:50]


def envio_publico(camara, chave, itens, ip):
    """Site sem login: acrescenta pedidos (ouvidoria, e-SIC, contato, inscrições). Nunca apaga nem lê."""
    if chave not in ENVIO_PUBLICO or not isinstance(itens, list) or not itens or len(itens) > 5:
        return "Envio inválido."
    hist = [t for t in _envios.get(ip, []) if time.time() - t < 3600]
    if len(hist) >= 20:
        return "Muitos envios seguidos. Tente de novo mais tarde."
    _envios[ip] = hist + [time.time()]
    with _trava:
        r = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave=?", (camara, chave)).fetchone()
        try:
            atual = json.loads(r["valor"]) if r else None
        except Exception:
            atual = None
    if chave == "lgo_votos_v1":
        with _trava:
            ro = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgo_v1'", (camara,)).fetchone()
        try:
            publicas = {i.get("protocolo") for i in (json.loads(ro["valor"]).get("itens") or []) if isinstance(i, dict) and _ouv_no_site(i)} if ro else set()
        except Exception:
            publicas = set()
        atual = atual if isinstance(atual, dict) else {}
        quem = hashlib.sha256(f"{camara}|{ip}".encode()).hexdigest()[:16]
        for it in itens:
            p, v = str((it or {}).get("protocolo", ""))[:40], (it or {}).get("voto")
            if p not in publicas or v not in ("c", "d", ""):
                return "Manifestação não encontrada no site."
            x = atual.setdefault(p, {"c": 0, "d": 0, "v": {}})
            if v:
                x["v"][quem] = v
            else:
                x["v"].pop(quem, None)
            x["c"] = sum(1 for y in x["v"].values() if y == "c")
            x["d"] = sum(1 for y in x["v"].values() if y == "d")
        gravar(camara, chave, json.dumps(atual, ensure_ascii=False), None, "site")
        return ""
    if chave in ("lgsite_votos_v1", "lgsite_form_v1", "lgsite_news_v1"):
        with _trava:
            rp = _cam(camara).execute("SELECT valor FROM dados WHERE camara=? AND chave='lgs_site_participe_v1'", (camara,)).fetchone()
        try:
            part = json.loads(rp["valor"]) if rp else {}
        except Exception:
            part = {}
        part = part if isinstance(part, dict) else {}
        hoje = time.strftime("%Y-%m-%d")
        no_ar = lambda x: isinstance(x, dict) and x.get("ativo") and (not x.get("inicio") or x["inicio"] <= hoje) and (not x.get("fim") or x["fim"] >= hoje)
        quem = hashlib.sha256(f"{camara}|{ip}|{_segredo_protocolo()[:8]}".encode()).hexdigest()[:16]
        it = itens[0] if isinstance(itens[0], dict) else {}
        if chave == "lgsite_votos_v1":   # enquete: um voto por internet (endereço IP), só enquete no ar
            enq = next((e for e in part.get("enquetes") or [] if isinstance(e, dict) and e.get("id") == it.get("enquete")), None)
            if not enq or not no_ar(enq):
                return "Esta enquete não está aberta."
            if it.get("opcao") not in {str(o.get("id")) for o in enq.get("opcoes") or [] if isinstance(o, dict)}:
                return "Escolha uma das opções."
            atual = atual if isinstance(atual, dict) else {}
            x = atual.setdefault(enq["id"], {"t": {}, "v": {}})
            if quem in x["v"]:
                return "Já registramos um voto desta internet nesta enquete."
            x["v"][quem] = 1
            x["t"][it["opcao"]] = x["t"].get(it["opcao"], 0) + 1
            gravar(camara, chave, json.dumps(atual, ensure_ascii=False), None, "site")
            return ""
        atual = atual if isinstance(atual, list) else []
        if chave == "lgsite_form_v1":
            fm = next((f for f in part.get("formularios") or [] if isinstance(f, dict) and f.get("id") == it.get("form")), None)
            if not fm or not no_ar(fm):
                return "Este formulário não está aberto."
            resp, enviadas = {}, it.get("respostas") if isinstance(it.get("respostas"), dict) else {}
            for cpo in fm.get("campos") or []:
                if not isinstance(cpo, dict):
                    continue
                val = enviadas.get(str(cpo.get("id")))
                val = [str(z)[:200] for z in val][:20] if isinstance(val, list) else str(val or "").strip()[:4000]
                if cpo.get("obrig") and not val:
                    return f"Preencha “{cpo.get('rotulo', 'o campo')}”."
                if val and cpo.get("tipo") == "email" and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", val):
                    return f"Confira o e-mail em “{cpo.get('rotulo')}”."
                resp[str(cpo.get("id"))] = val
            if fm.get("umaVez") and any(isinstance(r, dict) and r.get("form") == fm["id"] and r.get("quem") == quem for r in atual):
                return "Já recebemos uma resposta desta internet para este formulário."
            atual.append({"id": "r" + secrets.token_hex(5), "form": fm["id"], "quando": agora(), "respostas": resp, "quem": quem})
        else:   # cadastro para receber notícias por e-mail
            email = str(it.get("email", "")).strip().lower()[:160]
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                return "Confira o e-mail."
            acao = "sair" if it.get("acao") == "sair" else "entrar"
            atual = [r for r in atual if not (isinstance(r, dict) and r.get("email") == email)]
            if acao == "entrar":
                if not it.get("aceite"):
                    return "Para receber, marque que concorda com o uso do e-mail para este fim."
                temas = [str(t)[:60] for t in (it.get("temas") or []) if str(t)[:60] in ((part.get("news") or {}).get("temas") or [])][:20]
                atual.append({"email": email, "nome": str(it.get("nome", "")).strip()[:120], "temas": temas, "desde": agora(), "aceite": agora()})
        gravar(camara, chave, json.dumps(atual, ensure_ascii=False), None, "site")
        return ""
    if chave == "lgo_v1":
        atual = atual if isinstance(atual, dict) else {"itens": []}
        lista = atual.setdefault("itens", [])
        usados = {i.get("protocolo") for i in lista if isinstance(i, dict)}
        for it in itens:
            if not isinstance(it, dict):
                continue
            it["origemIp"] = ip
            p = str(it.get("protocolo", ""))
            if p in usados:   # dois pedidos ao mesmo tempo: não sobrescreve
                it["protocolo"] = p + "-" + secrets.token_hex(2).upper()
            usados.add(it["protocolo"])
            lista.append(it)
    else:
        atual = atual if isinstance(atual, list) else []
        for it in itens:
            if chave == "lgtl_v1":   # Tribuna Livre: o site só inscreve; aprovação é da Secretaria
                if not isinstance(it, dict):
                    continue
                it = {k: str(it.get(k, ""))[:1500] for k in ("id", "protocolo", "nome", "cpf", "telefone", "email", "endereco", "entidade", "tema", "resumo", "sessaoDesejada", "data")}
                it["status"] = "pendente"
                it["origemIp"] = ip
                if any(isinstance(x, dict) and x.get("id") == it["id"] for x in atual):
                    continue
            if it not in atual:
                atual.append(it)
    gravar(camara, chave, json.dumps(atual, ensure_ascii=False), None, "site")
    return ""


def pode_gravar(chave, u):
    if LOCAIS.match(chave):
        return False
    if chave in SO_GESTOR and not eh_gestor(u):
        return False
    return True


# Quem está conectado (Central → Conectados)
import lgpresenca as _pres
_sessao_sem_presenca = sessao


def sessao(token, camara):
    u = _sessao_sem_presenca(token, camara)
    if u:
        _pres.marcar("camara", camara, u.get("id"), u.get("nome", ""), u.get("usuario", ""), token)
    return u


# ---------------------------------------------------------------- estatísticas de acesso ao site (17/12/2026)
# Contagem por dia e por página. Não guarda IP: o visitante vira um código do dia (muda todo dia) só para contar
# pessoas diferentes. Robôs de busca não entram. Guarda 400 dias.
RE_ROBO = re.compile(r"bot|crawl|spider|slurp|preview|monitor|uptime|headless|lighthouse", re.I)
_visitas_limpeza = [0.0]


def visita(camara, pagina, ip, agente=""):
    if RE_ROBO.search(agente or "") or not RE_CAMARA.fullmatch(camara or ""):
        return
    pagina = re.sub(r"[^a-z0-9\-_.]", "", str(pagina or "index.html").lower().split("?")[0].split("#")[0].rsplit("/", 1)[-1])[:60] or "index.html"
    if not pagina.endswith(".html"):
        pagina = "index.html" if not pagina else pagina + ".html"
    dia = time.strftime("%Y-%m-%d")
    h = hashlib.sha256(f"{dia}|{ip}|{agente}|{_segredo_protocolo()[:12]}".encode()).hexdigest()[:16]
    c = _cam(camara)
    with _trava:
        c.execute("INSERT INTO visitas(camara, dia, pagina, n) VALUES(?,?,?,1) ON CONFLICT(camara, dia, pagina) DO UPDATE SET n=n+1", (camara, dia, pagina))
        c.execute("INSERT OR IGNORE INTO visitantes(camara, dia, h) VALUES(?,?,?)", (camara, dia, h))
        if time.time() - _visitas_limpeza[0] > 86400:
            _visitas_limpeza[0] = time.time()
            limite = time.strftime("%Y-%m-%d", time.localtime(time.time() - 400 * 86400))
            c.execute("DELETE FROM visitas WHERE dia<?", (limite,))
            c.execute("DELETE FROM visitantes WHERE dia<?", (limite,))


def visitas_resumo(camara, de="", ate=""):
    c = _cam(camara)
    de = de or time.strftime("%Y-%m-%d", time.localtime(time.time() - 29 * 86400))
    ate = ate or time.strftime("%Y-%m-%d")
    dias = {r["dia"]: {"dia": r["dia"], "acessos": r["n"], "pessoas": 0} for r in c.execute(
        "SELECT dia, SUM(n) AS n FROM visitas WHERE camara=? AND dia BETWEEN ? AND ? GROUP BY dia ORDER BY dia", (camara, de, ate))}
    for r in c.execute("SELECT dia, COUNT(*) AS n FROM visitantes WHERE camara=? AND dia BETWEEN ? AND ? GROUP BY dia", (camara, de, ate)):
        dias.setdefault(r["dia"], {"dia": r["dia"], "acessos": 0, "pessoas": 0})["pessoas"] = r["n"]
    paginas = [dict(r) for r in c.execute("SELECT pagina, SUM(n) AS acessos FROM visitas WHERE camara=? AND dia BETWEEN ? AND ? GROUP BY pagina ORDER BY acessos DESC LIMIT 30", (camara, de, ate))]
    return {"de": de, "ate": ate, "dias": sorted(dias.values(), key=lambda x: x["dia"]), "paginas": paginas}
