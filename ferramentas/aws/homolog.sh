#!/bin/bash
# =====================================================================
# Ambiente de HOMOLOGAÇÃO (24/12/2026), separado da produção, no mesmo servidor.
# Chamado pelo apos-atualizar.sh (como root) e pelo timer legislagov-homolog (a cada 5 min).
#
# - Endereço: https://homolog.grsoftware.com.br  (só entra quando o DNS apontar para este servidor)
# - Código: ramo do GitHub em HOMOLOG_RAMO (padrão: homolog), cópia própria em /opt/lg-homolog/app
# - Dados: só fictícios, em /var/lib/lg-homolog (nada da produção é lido ou copiado)
# - Usuário do sistema próprio (lghomolog), porta 8090, sem as chaves de /etc/legislagov.env
#   (sem e-mail, SMS, Google, IA, cópia externa ou monitoramento)
# - Proteção: senha do navegador (Caddy) + login do sistema. A senha é gerada aqui, no servidor,
#   e só é vista com:  sudo legislagov-homolog-senha
# - Desligar: sudo touch /etc/lg-homolog.desligado   (o timer para o serviço e tira o endereço do Caddy)
# =====================================================================
set -u
H=/opt/lg-homolog/app; D=/var/lib/lg-homolog; ENV=/etc/lg-homolog.env; HOST=homolog.grsoftware.com.br
REPO=https://github.com/Saravalli02/legislagov.git
EST=/var/lib/lg-homolog-estado.json
passos=()
anota() { passos+=("$1"); }

estado() {   # deixa a situação em s3://legislagov-backup-sp/monitor/homolog.json (sem senha nem dados)
  local commit=""; [ -d "$H/.git" ] && commit=$(git -C "$H" rev-parse --short HEAD 2>/dev/null)
  local ativo; ativo=$(systemctl is-active lg-homolog 2>/dev/null)
  local resp; resp=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:8090/ 2>/dev/null)
  local log; log=$( { journalctl -u lg-homolog -n 15 --no-pager 2>/dev/null; [ -f "$D/semear.log" ] && { echo "--- semear.log"; tail -n 8 "$D/semear.log"; }; } | sed 's/"/\x27/g' | tail -c 2500)
  # a chave do depósito (se houver) fica só neste subshell de root; o serviço da homologação não a recebe
  ( set -a; [ -f /etc/legislagov.env ] && . /etc/legislagov.env; set +a
  python3 - "$EST" "$commit" "$ativo" "$resp" "$log" "${passos[@]:-}" <<'PY' ) || true
import json, sys, time
est, commit, ativo, resp, log = sys.argv[1:6]
json.dump({"quando": time.strftime("%Y-%m-%d %H:%M:%S"), "commit": commit, "servico": ativo, "porta8090": resp,
           "passos": [p for p in sys.argv[6:] if p], "log": log.splitlines()}, open(est, "w"), ensure_ascii=False, indent=1)
try:
    sys.path.insert(0, "/opt/legislagov/app/ferramentas/aws")
    import copia_externa
    copia_externa.cliente().put_object(Bucket=copia_externa.BUCKET, Key="monitor/homolog.json",
                                       ContentType="application/json; charset=utf-8", Body=open(est, "rb").read())
except Exception as e:
    print("homolog: estado não enviado", repr(e)[:200])
PY
}

if [ -f /etc/lg-homolog.desligado ]; then
  systemctl disable --now lg-homolog 2>/dev/null; rm -f /etc/caddy/homolog.caddy; anota "desligado"; estado; exit 0
fi

# usuário, pastas e senha (uma vez)
id lghomolog >/dev/null 2>&1 || useradd --system --home "$D" --shell /usr/sbin/nologin lghomolog
mkdir -p /opt/lg-homolog "$D"; chown lghomolog:lghomolog /opt/lg-homolog "$D"; chmod 750 "$D"
if [ ! -f "$ENV" ]; then
  cat > "$ENV" <<EOF
# Homologação: NÃO é produção. Só dados fictícios. Não colocar aqui chaves da produção.
PORT=8090
LG_BANCO=1
LG_DADOS=$D
LG_CAMARA_PADRAO=vila-esperanca-sp
LG_CAMARA_TESTE=vila-esperanca-sp
LG_MONITOR=0
LG_HOMOLOG=1
DEMONSTRACAO=1
HOMOLOG_RAMO=homolog
EOF
  anota "configuração criada"
fi
# 24/12/2026: nenhuma senha fica no arquivo que o serviço lê (antes: LG_SENHA_TESTE única para tudo)
sed -i '/^LG_SENHA_TESTE=/d' "$ENV"
chown root:lghomolog "$ENV"; chmod 640 "$ENV"
RAMO=$(grep '^HOMOLOG_RAMO=' "$ENV" | cut -d= -f2); RAMO=${RAMO:-homolog}

# credenciais TEMPORÁRIAS e DIFERENTES (24/12/2026): uma senha para a porta (navegador, usuário "homolog") e
# uma senha para cada usuário de demonstração; valem 7 dias e são trocadas sozinhas (ou: sudo legislagov-homolog-senha --trocar)
CONTAS=/etc/lg-homolog-contas.json
cat > /usr/local/bin/legislagov-homolog-senha <<'EOS'
#!/bin/bash
# mostra as credenciais da homologação (só o root lê). --trocar gera outras na hora.
[ "$1" = "--trocar" ] && { rm -f /etc/lg-homolog-contas.json; bash /opt/legislagov/app/ferramentas/aws/homolog.sh >/dev/null 2>&1; }
python3 - <<'PY'
import json
d = json.load(open("/etc/lg-homolog-contas.json"))
print("Homologação: https://homolog.grsoftware.com.br/painel/  (válidas até", d["validade"], ")")
print("Porta do navegador  usuário: homolog   senha:", d["portao"])
for u, s in sorted(d["contas"].items(), key=lambda x: x[0].lower()):
    print(f"  {u:12} {s}")
PY
EOS
chmod 700 /usr/local/bin/legislagov-homolog-senha

# código do ramo
git config --system --get-all safe.directory 2>/dev/null | grep -qx "$H" || git config --system --add safe.directory "$H"
if [ ! -d "$H/.git" ]; then
  sudo -u lghomolog git clone -q --depth 30 --branch "$RAMO" "$REPO" "$H" && anota "clonado $RAMO" || { anota "ramo $RAMO não encontrado"; estado; exit 0; }
fi
antes=$(git -C "$H" rev-parse HEAD)
sudo -u lghomolog git -C "$H" fetch -q --depth 30 origin "$RAMO" && sudo -u lghomolog git -C "$H" reset -q --hard FETCH_HEAD
depois=$(git -C "$H" rev-parse HEAD)

# serviço (usuário próprio; só escreve na pasta da homologação)
cat > /etc/systemd/system/lg-homolog.service <<EOF
[Unit]
Description=LegislaGov HOMOLOGAÇÃO (dados fictícios)
After=network-online.target
[Service]
User=lghomolog
Group=lghomolog
WorkingDirectory=$H
EnvironmentFile=$ENV
ExecStart=/usr/bin/python3 $H/server.py
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$D
ProtectHome=true
PrivateTmp=true
InaccessiblePaths=/var/lib/legislagov /etc/legislagov.env -/etc/lg-homolog-contas.json -/etc/caddy
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/lg-homolog-atualizar.service <<EOF
[Unit]
Description=LegislaGov HOMOLOGAÇÃO: baixa o ramo do GitHub
[Service]
Type=oneshot
ExecStart=/bin/bash /opt/legislagov/app/ferramentas/aws/homolog.sh
EOF
cat > /etc/systemd/system/lg-homolog-atualizar.timer <<EOF
[Unit]
Description=LegislaGov HOMOLOGAÇÃO: confere o ramo a cada 5 minutos
[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable -q lg-homolog lg-homolog-atualizar.timer
systemctl start lg-homolog-atualizar.timer

# dados fictícios (uma vez): Câmara de Vila Esperança e um usuário por perfil, todos com a senha da homologação
# (homolog_semear.py do ramo, se existir; senão só a Câmara e os usuários)
if [ ! -f "$D/.semeado" ]; then
  SEM=ambiente_local.py; [ -f "$H/ferramentas/legislagov/homolog_semear.py" ] && SEM=homolog_semear.py
  systemctl stop lg-homolog 2>/dev/null
  ( set -a; . "$ENV"; set +a; cd "$H/ferramentas/legislagov" && sudo -E -u lghomolog python3 "$SEM" ) > "$D/semear.log" 2>&1 \
    && touch "$D/.semeado" && anota "dados fictícios criados" || anota "falha ao criar dados (ver $D/semear.log)"
fi

HOJE=$(date +%F)
VALE=$(python3 -c "import json;print(json.load(open('$CONTAS'))['validade'])" 2>/dev/null)
if [ -z "$VALE" ] || [[ "$VALE" < "$HOJE" ]] || [ ! -f "$D/.senhas-aplicadas" ] || [ "$CONTAS" -nt "$D/.senhas-aplicadas" ]; then
  if [ -z "$VALE" ] || [[ "$VALE" < "$HOJE" ]]; then
    ( umask 077; python3 - "$CONTAS" <<'PY'
import json, secrets, sys, datetime
alf = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
g = lambda n: "".join(secrets.choice(alf) for _ in range(n))
us = ["Ricardo", "Geraldo", "diretora", "servidor", "procuradora", "presidente", "vereadora", "vereador2", "ouvidora", "pregoeiro", "contador", "tesoureira"]
hoje = datetime.date.today()
json.dump({"gerada": hoje.isoformat(), "validade": (hoje + datetime.timedelta(days=7)).isoformat(), "portao": g(20),
           "contas": {u: g(4) + "-" + g(4) + "-" + g(4) for u in us}}, open(sys.argv[1], "w"), indent=1)
PY
    ); chmod 600 "$CONTAS"; chown root:root "$CONTAS"; anota "credenciais novas geradas (7 dias)"
  fi
  # cada usuário recebe a sua senha; as sessões abertas são encerradas
  if python3 -c "import json,sys;json.dump({'contas':json.load(open('$CONTAS'))['contas']},sys.stdout)" | ( set -a; . "$ENV"; set +a; cd "$H/ferramentas/legislagov" && sudo -E -u lghomolog python3 homolog_senhas.py ) >> "$D/semear.log" 2>&1; then
    touch "$D/.senhas-aplicadas"; chown lghomolog:lghomolog "$D/.senhas-aplicadas"; anota "senhas por usuário aplicadas"; systemctl restart lg-homolog
  else anota "falha ao aplicar as senhas (ver semear.log)"; fi
fi

if [ "$antes" != "$depois" ] || ! systemctl is-active -q lg-homolog; then
  systemctl restart lg-homolog; anota "serviço reiniciado em $(git -C "$H" rev-parse --short HEAD)"
fi

# endereço com HTTPS e senha do navegador; só quando o DNS já aponta para cá
MEUIP=$(curl -s --max-time 6 https://checkip.amazonaws.com | tr -d '[:space:]')
IP=$(getent ahostsv4 "$HOST" | awk 'NR==1{print $1}')
# 24/12/2026: um endereço por sistema da homologação (o servidor escolhe o sistema pelo nome); só entram os que já apontam para cá
HOSTS="$HOST"
for x in central saude comercio rural email; do
  hx="$x-homolog.grsoftware.com.br"; ix=$(getent ahostsv4 "$hx" | awk 'NR==1{print $1}')
  [ -n "$ix" ] && [ "$ix" = "$MEUIP" ] && HOSTS="$HOSTS, $hx"
done
if [ -n "$IP" ] && [ "$IP" = "$MEUIP" ]; then
  SENHA=$(python3 -c "import json;print(json.load(open('$CONTAS'))['portao'])" 2>/dev/null)
  HASH=$(caddy hash-password --plaintext "$SENHA" 2>/dev/null)
  NOVO=$(mktemp)
  cat > "$NOVO" <<EOF
$HOSTS {
	encode gzip
	basicauth {
		homolog $HASH
	}
	reverse_proxy 127.0.0.1:8090
	header {
		X-Robots-Tag "noindex, nofollow"
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
		-Server
	}
}
EOF
  # nunca deixar o Caddy da produção com configuração inválida: confere o bloco sozinho antes de usar
  if [ -z "$HASH" ] || ! caddy validate --adapter caddyfile --config "$NOVO" >/dev/null 2>&1; then
    anota "bloco do Caddy inválido; homologação fora do Caddy"; rm -f "$NOVO" /etc/caddy/homolog.caddy; /usr/local/bin/legislagov-caddy || true; estado; exit 0
  fi
  # o hash muda a cada geração: só troca o arquivo se a senha mudou
  MARCA="# senha $(echo -n "$SENHA" | sha256sum | cut -c1-12) $(echo -n "$HOSTS" | sha256sum | cut -c1-8)"
  if [ ! -f /etc/caddy/homolog.caddy ] || ! grep -qxF "$MARCA" /etc/caddy/homolog.caddy; then
    { echo "$MARCA"; cat "$NOVO"; } > /etc/caddy/homolog.caddy
    chmod 640 /etc/caddy/homolog.caddy; chown root:caddy /etc/caddy/homolog.caddy 2>/dev/null
    # confere a configuração completa (produção + homologação) ANTES de o gerador do Caddy recarregar
    JUNTO=$(mktemp); { grep -v '^import /etc/caddy/homolog.caddy' /etc/caddy/Caddyfile; echo "import /etc/caddy/homolog.caddy"; } > "$JUNTO"
    if caddy validate --adapter caddyfile --config "$JUNTO" >/dev/null 2>&1; then
      /usr/local/bin/legislagov-caddy || true; systemctl reload caddy || true; anota "endereços ligados: $HOSTS"
    else rm -f /etc/caddy/homolog.caddy; anota "configuração completa do Caddy não validou; homologação não entrou"; fi
    rm -f "$JUNTO"
  fi
else
  anota "DNS de $HOST ainda não aponta para $MEUIP (está: ${IP:-sem registro})"
fi
estado
exit 0
