# Inventário de hospedagem dos sistemas GR (24/12/2026)

Levantado pelo AWS (Lightsail, Route 53, CloudFront, Lambda, DynamoDB, S3, ACM) e pelo monitor do servidor
(`s3://legislagov-backup-sp/monitor/estado.json`). Os DNS de fora da Amazon foram consultados no dns.google.

## Servidores e serviços

| Recurso | Onde | Função |
|---|---|---|
| `legislagov-sp-1` | AWS Lightsail, São Paulo, 2 vCPU, 2 GB, 60 GB, Ubuntu 24.04, IP 54.20.142.200 | Todos os sistemas em Python (`server.py`) atrás do Caddy (HTTPS Let's Encrypt) |
| `legislagov.db` + um banco por Câmara | SQLite no Lightsail (`/var/lib/legislagov`) | LegislaGov, Central, Rural, E-mails, GR Saúde e acessos |
| `legislagov-backup-sp` | Depósito Lightsail, São Paulo, 5 GB, versionado | Cópia externa diária e mensal, anexos, monitor |
| CloudFront `E3KUTZVUTA4HTV` | AWS, global | Site do caixa do GR Comércio (5 endereços) |
| Lambda `legislagov-restaurante-Fn-…` | AWS us-east-1, Node 20 (stack `legislagov-restaurante`) | API do caixa |
| DynamoDB `legislagov-restaurante-Table-…` | AWS us-east-1, recuperação ponto a ponto ligada | Dados do caixa (produtos, vendas, estoque) |
| S3 `legislagov-restaurante-site-…` e `…-midia-…` | AWS us-east-1 (sem versionamento no site) | Arquivos do caixa e fotos |
| Render `legislagov-portfolio` | Render (Cloudflare, EUA) | Só o site comercial legislagov.com.br e www |
| Homologação `lg-homolog` | O mesmo Lightsail, porta 8090, usuário próprio, dados fictícios | homolog e *-homolog.grsoftware.com.br |

## Sistemas

| Sistema | Domínio | Hospedagem | Servidor | Banco | Ambiente | Versão | Último backup | Monitor | HTTPS |
|---|---|---|---|---|---|---|---|---|---|
| LegislaGov (Câmara de Neves Paulista) | neves.legislagov.com.br, camaranevespaulista.sp.gov.br | AWS | Lightsail | SQLite (banco da Câmara) | Produção | `main` (9f65fd7) | Cópia externa há ~6 h, teste de restauração ok; foto do servidor diária | Sim (10 min) | Let's Encrypt, até 09/02/2027 |
| LegislaGov (teste) | teste.legislagov.com.br | AWS | Lightsail | SQLite (Câmara "teste") | Teste em produção | `main` | Igual | Sim | Até 09/02/2027 |
| Entrada das Câmaras | painel.legislagov.com.br, painel.grsoftware.com.br | AWS | Lightsail | SQLite | Produção | `main` | Igual | — | Let's Encrypt |
| GR Central | central.grsoftware.com.br, central.legislagov.com.br | AWS | Lightsail | SQLite (geral) | Produção | `main` | Igual | Sim | Até 18/02/2027 e 15/02/2027 |
| GR Saúde (clínicas e modelo) | clinica.grsoftware.com.br | AWS | Lightsail | SQLite | Desenvolvimento / demonstração | `main` | Igual | — | Let's Encrypt |
| GR Rural | rural.grsoftware.com.br, rural.legislagov.com.br | AWS | Lightsail | SQLite | Desenvolvimento / demonstração | `main` | Igual | Sim | Até 18/02/2027 e 15/02/2027 |
| Painel de e-mails | email.grsoftware.com.br, email.legislagov.com.br | AWS | Lightsail | SQLite | Desenvolvimento | `main` | Igual | Sim | Até 15/02/2027 |
| Site GR Software | grsoftware.com.br, www | AWS | Lightsail | — | Produção | `main` | Igual | Sim | Até 18/02/2027 |
| **GR Restaurante, Casa Saravalli** | casasaravalli.grsoftware.com.br, restaurante.grsoftware.com.br | AWS | CloudFront + Lambda | DynamoDB (ponto a ponto) | **Produção, cliente ativo (fins de semana)** | lg-v139 | Ponto a ponto contínuo (último ponto 24/12 14:04 UTC) | Sim (/api/ping) | ACM até 06/2027 |
| **Barbearia do Pedro** | barbearia.grsoftware.com.br/?c=barbearia-pedro | AWS | CloudFront + Lambda | DynamoDB | **Produção, cliente ativo (todos os dias)** | lg-v139 | Igual | Sim | ACM até 06/2027 |
| GR Açougue / Papelaria | acougue.grsoftware.com.br, papelaria.grsoftware.com.br | AWS | CloudFront + Lambda | DynamoDB | Preparação comercial | lg-v139 | Igual | — | ACM até 06/2027 |
| Videoaulas, Área do cliente, Atendimento | grsoftware.com.br/… | AWS | Lightsail | SQLite | Desenvolvimento | `main` | Igual | — | Let's Encrypt |
| **Site comercial LegislaGov** | legislagov.com.br, www.legislagov.com.br | **Render** (legislagov-portfolio.onrender.com, IP 216.24.57.x) | Render | — | Produção (vitrine) | Versão do Render | — | Só "responde" (monitor) | Do Render |
| Homologação | homolog, central-, saude-, comercio-, rural-, email-homolog.grsoftware.com.br | AWS | Lightsail (serviço `lg-homolog`) | SQLite próprio, fictício | Homologação | ramo `homolog` | Não tem (dados descartáveis) | Situação em monitor/homolog.json | Let's Encrypt (Caddy) |

## Onde está o quê

- **AWS:** tudo, menos o site comercial legislagov.com.br.
- **Render:** só legislagov.com.br e www.legislagov.com.br (site comercial, sem banco). No `dominios.txt`
  esses nomes estão como "portfolio" no Lightsail, mas o DNS deles aponta para o Render.
- **DNS:** grsoftware.com.br e camaranevespaulista.sp.gov.br no Route 53. O DNS de legislagov.com.br é
  administrado fora da Amazon; os subdomínios neves, teste, central, rural e email apontam para o Lightsail.

## Plano para tirar o site comercial do Render (não executado)

1. O site comercial já está no repositório (`portfolio/`) e o servidor da Amazon já sabe servi-lo
   (modo "portfolio"). Conferir em `https://legislagov.com.br/` contra o Lightsail com um nome de teste
   (ex.: legislagov.grsoftware.com.br, registro A novo no Route 53 + linha no `dominios.txt`).
2. Baixar o TTL do registro de legislagov.com.br para 300 s um dia antes.
3. No DNS de legislagov.com.br, trocar o A de 216.24.57.1 para 54.20.142.200 e o CNAME do www para
   legislagov.com.br. O Caddy pega o certificado sozinho em até 30 min (a regra dele só inclui nomes
   que já apontam para o servidor).
4. Conferir o HTTPS e as páginas; deixar o Render ligado por 7 dias como reserva.
5. Voltar atrás = restaurar os dois registros do DNS.
6. Desligar o Render só depois da semana de reserva (some o custo da lista de gastos).
