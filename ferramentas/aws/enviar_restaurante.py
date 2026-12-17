#!/usr/bin/env python3
"""Leva os ícones do LegislaGov Restaurante (ferramentas/restaurante/site) para o depósito
legislagov-backup-sp, na pasta restaurante-site/. De lá eles são copiados para o site do
Restaurante na Amazon (CloudFront). Roda quando ferramentas/aws/restaurante.versao muda."""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import copia_externa as ce

PASTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "restaurante", "site")


def main():
    # trava: só publica se a verificação dos sistemas passar (ver ferramentas/verificar_sistemas.py)
    import subprocess
    v = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "verificar_sistemas.py")])
    if v.returncode != 0:
        print("NÃO ENVIADO: a verificação dos sistemas achou problema. O site no ar continua na versão anterior.")
        sys.exit(1)
    s3 = ce.cliente()
    enviados = []
    nomes = sorted(os.listdir(PASTA))
    if os.path.isdir(os.path.join(PASTA, "fontes")):   # fontes Inter do layout novo (16/12/2026)
        nomes += ["fontes/" + n for n in sorted(os.listdir(os.path.join(PASTA, "fontes")))]
    for nome in nomes:
        caminho = os.path.join(PASTA, nome)
        if not os.path.isfile(caminho):
            continue
        tipo = {".png": "image/png", ".woff": "font/woff", ".woff2": "font/woff2", ".json": "application/json", ".js": "text/javascript", ".html": "text/html; charset=utf-8"}.get(os.path.splitext(nome)[1], "text/html; charset=utf-8" if nome in ("garcom", "cardapio") else "application/octet-stream")
        with open(caminho, "rb") as f:
            dados = f.read()
        s3.put_object(Bucket=ce.BUCKET, Key="restaurante-site/" + nome, Body=dados, ContentType=tipo)
        if nome.endswith((".png", ".woff", ".woff2")):   # cópia em texto (hex), para a cópia entre regiões feita pela ferramenta da Amazon
            s3.put_object(Bucket=ce.BUCKET, Key="restaurante-site/" + nome + ".hex", Body=dados.hex().encode(), ContentType="text/plain")
        enviados.append(nome)
    # código do servidor do restaurante (Lambda), para a atualização pela ferramenta da Amazon
    lam = os.path.join(PASTA, "..", "lambda", "index.js")
    if os.path.isfile(lam):
        with open(lam, "rb") as f:
            s3.put_object(Bucket=ce.BUCKET, Key="restaurante-lambda/index.js", Body=f.read(), ContentType="text/plain; charset=utf-8")
    s3.put_object(Bucket=ce.BUCKET, Key="restaurante-site/_ok.json", ContentType="application/json",
                  Body=json.dumps({"quando": time.strftime("%Y-%m-%dT%H:%M:%S"), "arquivos": enviados}).encode())
    print("enviados:", enviados)


if __name__ == "__main__":
    main()
