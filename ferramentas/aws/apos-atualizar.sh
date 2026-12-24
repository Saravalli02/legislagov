#!/bin/bash
# Roda como root no servidor da Amazon depois de cada atualização vinda do GitHub.
# Mantém a configuração do servidor em dia com o repositório (domínios, banco ligado).
set -e
APP=/opt/legislagov/app
ENV=/etc/legislagov.env

# banco de dados ligado
grep -q '^LG_BANCO=' "$ENV" || echo 'LG_BANCO=1' >> "$ENV"

# conteúdo importado (site antigo + SISCAM): pasta própria, refeito todo dia e quando importar.versao mudar
grep -q '^LG_CONTEUDO=' "$ENV" || echo 'LG_CONTEUDO=/var/lib/legislagov/conteudo' >> "$ENV"
mkdir -p /var/lib/legislagov/conteudo && chown legislagov:legislagov /var/lib/legislagov/conteudo
cat > /usr/local/bin/legislagov-importar <<'EOS'
#!/bin/bash
# Traz notícias/fotos do site antigo e proposituras/leis do SISCAM para /var/lib/legislagov/conteudo
cd /opt/legislagov/app
export LG_CONTEUDO=/var/lib/legislagov/conteudo
sudo -E -u legislagov python3 ferramentas/importar_siscam.py
sudo -E -u legislagov python3 ferramentas/importar_site_antigo.py
sudo -E -u legislagov python3 ferramentas/importar_contas.py || true
cp ferramentas/aws/importar.versao /var/lib/legislagov/conteudo/.versao
EOS
chmod 755 /usr/local/bin/legislagov-importar
echo '10 4 * * * root /usr/local/bin/legislagov-importar > /var/log/legislagov-importar.log 2>&1' > /etc/cron.d/legislagov-importar
if ! cmp -s "$APP/ferramentas/aws/importar.versao" /var/lib/legislagov/conteudo/.versao; then
  systemd-run --unit="legislagov-importacao-$(date +%s)" --no-block /bin/bash -c '/usr/local/bin/legislagov-importar > /var/log/legislagov-importar.log 2>&1' || true
fi

# cópia diária (03:30) do banco geral e do banco de cada Câmara
cat > /usr/local/bin/legislagov-copia <<'EOS'
#!/bin/bash
# cópia diária: banco geral + banco de cada Câmara (copias/camaras/<câmara>-AAAA-MM-DD.db.gz); guarda 14 dias
set -e
D=/var/lib/legislagov; H=$(date +%F)
[ -f "$D/legislagov.db" ] || exit 0
mkdir -p "$D/copias/camaras"
sqlite3 "$D/legislagov.db" ".backup '$D/copias/legislagov-$H.db'"
gzip -f "$D/copias/legislagov-$H.db"
for f in "$D"/camaras/*.db; do
  [ -f "$f" ] || continue
  n=$(basename "$f" .db)
  sqlite3 "$f" ".backup '$D/copias/camaras/$n-$H.db'"
  gzip -f "$D/copias/camaras/$n-$H.db"
done
find "$D/copias" -name '*.db.gz' -mtime +14 -delete
chown -R legislagov:legislagov "$D/copias"
EOS
chmod 755 /usr/local/bin/legislagov-copia

# assinatura no sistema (PAdES/CAdES), autos completos e conferência: cryptography, pypdf (>= 5) e Pillow (17/12/2026)
python3 -c 'import cryptography, pypdf, PIL; assert int(pypdf.__version__.split(".")[0]) >= 5' 2>/dev/null || {
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-cryptography python3-pil python3-pip
  python3 -m pip install -q --break-system-packages 'pypdf>=5,<7'
} || true

# cópia do banco fora do servidor (depósito Lightsail legislagov-backup-sp, São Paulo), 03:45 todo dia
python3 -c 'import boto3' 2>/dev/null || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-boto3; } || true
cat > /usr/local/bin/legislagov-copia-externa <<'EOS'
#!/bin/bash
# envia a cópia do dia ao depósito e testa a restauração (resultado: /var/lib/legislagov/copias/externa.json)
ls /var/lib/legislagov/copias/legislagov-*.db.gz >/dev/null 2>&1 || /usr/local/bin/legislagov-copia
set -a; . /etc/legislagov.env; set +a
exec python3 /opt/legislagov/app/ferramentas/aws/copia_externa.py "$@"
EOS
chmod 755 /usr/local/bin/legislagov-copia-externa
echo '45 3 * * * root /usr/local/bin/legislagov-copia-externa > /var/log/legislagov-copia-externa.log 2>&1' > /etc/cron.d/legislagov-copia-externa
if ! cmp -s "$APP/ferramentas/aws/copia.versao" /var/lib/legislagov/copias/.versao-externa; then
  cp "$APP/ferramentas/aws/copia.versao" /var/lib/legislagov/copias/.versao-externa
  systemd-run --unit="legislagov-copia-externa-$(date +%s)" --no-block /bin/bash -c '/usr/local/bin/legislagov-copia > /dev/null 2>&1; /usr/local/bin/legislagov-copia-externa > /var/log/legislagov-copia-externa.log 2>&1' || true
fi

# relatório de conferência (saúde, banco e inventário) — roda quando relatorio.versao muda
cat > /usr/local/bin/legislagov-relatorio <<'EOS'
#!/bin/bash
set -a; . /etc/legislagov.env; set +a
exec python3 /opt/legislagov/app/ferramentas/aws/relatorio.py "$@"
EOS
chmod 755 /usr/local/bin/legislagov-relatorio
mkdir -p /var/lib/legislagov/relatorios
if ! cmp -s "$APP/ferramentas/aws/relatorio.versao" /var/lib/legislagov/relatorios/.versao; then
  cp "$APP/ferramentas/aws/relatorio.versao" /var/lib/legislagov/relatorios/.versao
  systemd-run --unit="legislagov-relatorio-$(date +%s)" --no-block /bin/bash -c '/usr/local/bin/legislagov-relatorio > /var/log/legislagov-relatorio.log 2>&1' || true
fi

# ícones do LegislaGov Restaurante → depósito (restaurante-site/), quando restaurante.versao muda
if ! cmp -s "$APP/ferramentas/aws/restaurante.versao" /var/lib/legislagov/relatorios/.versao-restaurante; then
  cp "$APP/ferramentas/aws/restaurante.versao" /var/lib/legislagov/relatorios/.versao-restaurante
  systemd-run --unit="legislagov-restaurante-$(date +%s)" --no-block /bin/bash -c 'set -a; . /etc/legislagov.env; set +a; python3 /opt/legislagov/app/ferramentas/aws/enviar_restaurante.py > /var/log/legislagov-restaurante.log 2>&1' || true
fi

# comando para definir senha de usuário direto no servidor
cat > /usr/local/bin/legislagov-senha <<'EOS'
#!/bin/bash
set -a; . /etc/legislagov.env; set +a
exec sudo -E -u legislagov python3 /opt/legislagov/app/ferramentas/aws/senha.py "$@"
EOS
chmod 755 /usr/local/bin/legislagov-senha

# uma vez (27/11/2026): administradores e o usuário de teste "user" sem troca obrigatória de senha
if [ ! -f /var/lib/legislagov/.tirar-troca-adm ]; then
  ( set -a; . "$ENV"; set +a; sudo -E -u legislagov python3 "$APP/ferramentas/aws/tirar_troca_adm.py" > /var/log/legislagov-tirar-troca.log 2>&1 ) && touch /var/lib/legislagov/.tirar-troca-adm || true
fi

# HTTPS para cada endereço listado em dominios.txt — só os que já apontam para este servidor
# (assim o Caddy não fica tentando certificado de endereço cujo DNS ainda não mudou).
# Roda também a cada 30 min: quando o DNS de um endereço novo passar a apontar para cá, ele entra sozinho.
cat > /usr/local/bin/legislagov-caddy <<'EOS'
#!/bin/bash
APP=/opt/legislagov/app
MEUIP=$(curl -s --max-time 6 https://checkip.amazonaws.com | tr -d '[:space:]')
DOMS=""
for d in $(grep -v '^\s*#' "$APP/ferramentas/aws/dominios.txt" | awk 'NF>=2{print $1}'); do
  ip=$(getent ahostsv4 "$d" | awk 'NR==1{print $1}')
  if [ -z "$MEUIP" ] || [ "$ip" = "$MEUIP" ]; then DOMS="$DOMS $d"; fi
done
NOVO=$(mktemp)
{
  for d in $DOMS; do
    cat <<EOF
$d {
	encode gzip
	reverse_proxy 127.0.0.1:8080
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		-Server
	}
}
EOF
  done
  # homologação (24/12/2026): endereço próprio com senha, montado por ferramentas/aws/homolog.sh
  [ -f /etc/caddy/homolog.caddy ] && echo "import /etc/caddy/homolog.caddy"
  cat <<'EOF'
# acesso pelo IP: só para conferir se está no ar
:80 {
	handle /healthz {
		respond "ok" 200
	}
	handle {
		redir https://teste.legislagov.com.br{uri} 302
	}
}
EOF
} > "$NOVO"
if ! cmp -s "$NOVO" /etc/caddy/Caddyfile; then
  cp "$NOVO" /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
  echo "$(date '+%F %T') Caddy:$DOMS" >> /var/log/legislagov-caddy.log
fi
rm -f "$NOVO"
EOS
chmod 755 /usr/local/bin/legislagov-caddy
echo '*/30 * * * * root /usr/local/bin/legislagov-caddy' > /etc/cron.d/legislagov-caddy
/usr/local/bin/legislagov-caddy || true

# ambiente de HOMOLOGAÇÃO separado (24/12/2026): cópia própria do ramo "homolog", dados fictícios, porta 8090,
# usuário lghomolog, senha gerada no servidor (sudo legislagov-homolog-senha). Desligar: touch /etc/lg-homolog.desligado
bash "$APP/ferramentas/aws/homolog.sh" > /var/log/lg-homolog.log 2>&1 || true
