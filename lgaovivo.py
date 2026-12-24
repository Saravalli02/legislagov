"""
Transmissão própria ao vivo (Amazon IVS) — CÓDIGO PRONTO, DESLIGADO.

Liga só com LG_IVS=1 em /etc/legislagov.env, depois da autorização da GR Software e da Câmara
(a Amazon IVS cobra por hora transmitida e por hora assistida). Chaves: LG_IVS_CHAVE e LG_IVS_SEGREDO
(usuário IAM só com permissão ivs:*Channel*, ivs:GetStream, ivs:StopStream, ivs:GetStreamKey); região LG_IVS_REGIAO
(padrão us-east-1; a IVS não tem região no Brasil). Precisa do pacote boto3 no servidor.

Fluxo: o administrador cria o canal uma vez; o operador recebe o endereço de envio (RTMPS) e a chave para
pôr no OBS (ou na mesa de corte); quando a transmissão começa, o site mostra o player na página da TV Câmara.
A chave de transmissão não fica guardada aqui: é lida da Amazon só quando o administrador pede para ver.
"""
import os
import time

ESQUEMA = """CREATE TABLE IF NOT EXISTS aovivo(camara TEXT PRIMARY KEY, arn TEXT NOT NULL, ingest TEXT NOT NULL,
    playback TEXT NOT NULL, chave_arn TEXT, criado TEXT, por TEXT);"""
_cache = {}


def ligado():
    return os.environ.get("LG_IVS") == "1"


def motivo_desligado():
    return ("A transmissão própria (Amazon IVS) está pronta, mas ainda não foi ligada neste servidor: "
            "ela é cobrada por hora. Peça à GR Software para ligar. Enquanto isso, use o YouTube na TV Câmara.")


def _ivs():
    import boto3
    return boto3.client("ivs", region_name=os.environ.get("LG_IVS_REGIAO", "us-east-1"),
                        aws_access_key_id=os.environ.get("LG_IVS_CHAVE"), aws_secret_access_key=os.environ.get("LG_IVS_SEGREDO"))


def canal(c, camara):
    c.execute(ESQUEMA)
    r = c.execute("SELECT * FROM aovivo WHERE camara=?", (camara,)).fetchone()
    return dict(r) if r else None


def criar(c, camara, por):
    if not ligado():
        return motivo_desligado(), None
    if canal(c, camara):
        return "O canal desta Câmara já existe.", None
    try:
        r = _ivs().create_channel(name=f"legislagov-{camara}"[:128], latencyMode="LOW", type="BASIC", tags={"camara": camara})
    except ImportError:
        return "Falta instalar o pacote boto3 no servidor.", None
    except Exception as e:
        return "A Amazon não criou o canal: " + str(e)[:200], None
    ch, sk = r["channel"], r.get("streamKey") or {}
    c.execute("INSERT INTO aovivo(camara, arn, ingest, playback, chave_arn, criado, por) VALUES(?,?,?,?,?,?,?)",
              (camara, ch["arn"], ch["ingestEndpoint"], ch["playbackUrl"], sk.get("arn", ""), time.strftime("%Y-%m-%dT%H:%M:%S%z"), por))
    return "", {"envio": f"rtmps://{ch['ingestEndpoint']}:443/app/", "chave": sk.get("value", ""), "player": ch["playbackUrl"]}


def ver_chave(c, camara):
    if not ligado():
        return motivo_desligado(), None
    k = canal(c, camara)
    if not k or not k.get("chave_arn"):
        return "Crie o canal primeiro.", None
    try:
        v = _ivs().get_stream_key(arn=k["chave_arn"])["streamKey"]["value"]
    except Exception as e:
        return "Não foi possível ler a chave: " + str(e)[:200], None
    return "", {"envio": f"rtmps://{k['ingest']}:443/app/", "chave": v}


def situacao(c, camara, cache_s=20):
    """{ligado, canal, aoVivo, espectadores, desde, player} — com cache curto (o site consulta a cada visita)."""
    if not ligado():
        return {"ligado": False}
    k = canal(c, camara)
    if not k:
        return {"ligado": True, "canal": False}
    agora = time.time()
    if camara in _cache and agora - _cache[camara][0] < cache_s:
        return _cache[camara][1]
    out = {"ligado": True, "canal": True, "aoVivo": False, "player": k["playback"]}
    try:
        s = _ivs().get_stream(channelArn=k["arn"])["stream"]
        out.update(aoVivo=s.get("state") == "LIVE", espectadores=s.get("viewerCount", 0), desde=str(s.get("startTime", "")))
    except Exception:
        pass   # ChannelNotBroadcasting (fora do ar) ou falha momentânea: mostra como fora do ar
    _cache[camara] = (agora, out)
    return out


def encerrar(c, camara):
    if not ligado():
        return motivo_desligado()
    k = canal(c, camara)
    if not k:
        return "Não há canal."
    try:
        _ivs().stop_stream(channelArn=k["arn"])
    except Exception as e:
        return "Não foi possível encerrar: " + str(e)[:200]
    _cache.pop(camara, None)
    return ""
