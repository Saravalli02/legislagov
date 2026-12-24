#!/bin/bash
# Sobe o servidor LOCAL de teste em http://127.0.0.1:8780 com a Câmara fictícia (LG_DADOS precisa ser pasta de teste).
set -e
: "${LG_DADOS:?Defina LG_DADOS com a pasta de teste}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
pkill -f "$RAIZ/server.py" 2>/dev/null || true; sleep 0.5
cd "$RAIZ"
LG_BANCO=1 LG_CAMARA_PADRAO="${LG_CAMARA_TESTE:-vila-esperanca-sp}" PORT="${PORT:-8780}" nohup python3 "$RAIZ/server.py" > "${LG_DADOS}/servidor.log" 2>&1 &
for i in $(seq 1 40); do curl -s --noproxy '*' -o /dev/null "http://127.0.0.1:${PORT:-8780}/" && break; sleep 0.5; done
echo "servidor local em http://127.0.0.1:${PORT:-8780} (log em ${LG_DADOS}/servidor.log)"
