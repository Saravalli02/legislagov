# LegislaGov: organização técnica

Atualizado em 17/12/2026. **O repositório GitHub (Saravalli02/legislagov) é a fonte oficial.**

A antiga pasta de montagem (build.sh, v31-layer.html, a base `LegislaGov_Demonstracao_Reuniao`) se perdeu numa troca de contêiner. O painel já montado (`painel/index.html` mais os `painel/lg*.js`) passou a ser editado diretamente aqui.

## Estrutura

| Onde | O que é |
|---|---|
| `server.py` | Servidor HTTP (Python, sem dependências externas): site público, painel, API `/api/*` e Central. Escolhe a Câmara pelo endereço (`ferramentas/aws/dominios.txt`). |
| `lgapi.py` | Banco e regras do LegislaGov. Um SQLite por Câmara (`camaras/<id>.db`) mais o banco geral. Define permissões (`_regra`, `pode_ler`, `pode_gravar_valor`), sessões, protocolo e auditoria. |
| `lgacesso.py`, `lgseg.py`, `lggoogle.py`, `lgenvio.py`, `lgpresenca.py`, `lgmonitor.py` | Acessos e cargos, segurança da entrada e termos, entrada com Google, envio de e-mail, quem está conectado, monitoramento. |
| `lgwhats.py`, `lgassin.py`, `lgaulas.py`, `lgemail.py`, `lgcentral.py` | WhatsApp, assinaturas, videoaulas, painel de e-mails, GR Central. |
| `lgassina.py` | Assinatura no próprio sistema (simples, avançada com PIN, qualificada com certificado A1 ICP-Brasil): CMS/CAdES, PDF com PAdES em atualização incremental, registro imutável e conferência pública; **autos completos** com “Folha N de M”. Precisa de `cryptography`, `pypdf` (≥ 5) e, para imagens nos autos, `Pillow`. Sem eles, as rotas respondem 501. |
| `lgoficio.py` | Ofício eletrônico com rastreio (enviado, entregue, aberto, documento aberto, devolvido, spam). **Desligado** até `LG_OFICIO_EMAIL=1` (Amazon SES, paga por uso). |
| `lgaovivo.py` | Transmissão própria ao vivo (Amazon IVS). **Desligada** até `LG_IVS=1` (cobrada por hora). |
| `painel/index.html` | Painel da Câmara: a base (telas, `protocolos`, `renderMaterias`, `abrirDetalheCam`…) e a camada v31 (menu por área `AREAS` → `window.LG_AREAS`, ações `window.LG_ACTIONS`, temas `lgv31SetLayout('simples'\|'moderno')`). |
| `painel/lg*.js` | Módulos carregados depois da base, nesta ordem (ver o fim do index.html): lgok (confirmações), lgfx (funções), lgav (pendências e prazos), lgt (publicações, áreas e permissões na tela), lgcg (cargos), lgs (assinatura), lgpr (protocolo), lgpl (plenário), lgcm (comissões), lgvr (vereador e presidência), lgou (ouvidoria), lglc (licitações), lgsc (site), lglt (linha do tempo), lgrl (relatórios), lgsg (segurança), lgct (conta), lgcad (cadastro), lgux (menu "Dia a dia"), lgtr (treinamento) e **lgsit** (situação padronizada, onde está agora e mesas de trabalho). |
| `assets/sincronia.js` | Liga o painel ao servidor: cada chave do `localStorage` vira `/api/dados/<chave>` (exceto as locais de `LOCAIS`, como `lgsync_*`). |
| `painel/telao.html` | Telão do plenário. |
| `apps/central/` | GR Central. |
| `ferramentas/aws/` | Instalação e atualização do servidor da Amazon. |
| `ferramentas/legislagov/` | Ambiente local, dados fictícios, auditoria de interface, testes e carimbo de versões (esta pasta). |

Módulos novos do painel (17/12/2026): **lgpx** (etiqueta com código de barras e QR, guia de recebimento, ementas prontas, proposições parecidas, rascunho, bloqueio por inatividade), **lgei** (emendas impositivas), **lgau** (trilha de auditoria e autos completos), **lgsp** (enquetes, formulários, perguntas frequentes, notícias por e-mail e estatísticas do site), **lgof** (ofício por e-mail e transmissão própria). No site: `assets/participe.js` (participe.html, emendas.html, contagem de acessos, player ao vivo).

### Dependências entre os módulos do painel
- Todos dependem da base: `protocolos`, `salvarProtocolos`, `gotoV`/`gotoShared`, `usuarioAtual`, `registrarLog`.
- O `lgav` dá prazos e pendências (`lgavPrazoDe`, `lgavChip`, `lgavCardPendencias`) e é usado por `lgsit`, `lgvr`, `lgou` e `lglc`.
- O `lgt` dá o nível de acesso por área (`lgNivelArea`) e os perfis. O `lgux` monta o menu "Dia a dia" a partir de `LG_AREAS`. O `lgsit` acrescenta itens (`procMesa`) em `LG_AREAS` e `LG_ACTIONS`.
- **A permissão de verdade é sempre a do servidor** (`lgapi._regra` / `pode_ler`). A tela só esconde o que a pessoa não pode usar.

## Executar localmente (dados fictícios)

```bash
export LG_DADOS=/tmp/legislagov-teste          # pasta descartável, nunca a de produção
export LG_SENHA_TESTE='escolha-uma-senha-de-teste'
python3 ferramentas/legislagov/ambiente_local.py   # Câmara "Vila Esperança" + um usuário por cargo
bash ferramentas/legislagov/servidor_local.sh       # http://127.0.0.1:8780/painel/
python3 ferramentas/legislagov/telas.py semear      # 9 vereadores e 14 matérias fictícias
```

Usuários de teste: presidente, vereadora, vereador2, procuradora, diretora, contador, tesoureira, ouvidora, pregoeiro, servidor, mais Ricardo e Geraldo (contas da GR). Todos usam a senha de `LG_SENHA_TESTE`. A senha não fica gravada em lugar nenhum do repositório.

## Testes e medições

| Script | O que faz |
|---|---|
| `teste_auditoria.py` | Testa o registro de auditoria (48 verificações): perfis, falsificação de autoria, validação, banco que só acrescenta, leitura e isolamento entre Câmaras. |
| `auditoria.py` | Auditoria medida da interface (Playwright), em claro e escuro: fontes, contraste, campos, rótulos, ícones, foco, transbordamento. Grava `telas.json` e `foco.json`. |
| `medir.js` | A medição que roda dentro de cada tela (usada por `auditoria.py`). |
| `estatica.py` | Contagem no código: estilos inline, `!important`, cores fixas, sombras, raios, tamanhos e famílias de fonte, variáveis CSS. |
| `telas.py` | Capturas: `passeio <login> <area> <pasta> [claro\|escuro] [largura altura]` e `tela ...`. |

## Versões dos arquivos (carimbos)
- O index.html chama cada recurso com `?v=...`.
- **Use `python3 ferramentas/legislagov/carimbar.py`**: ele troca cada carimbo pelo resumo (sha256) do conteúdo do arquivo. Só o que mudou ganha carimbo novo.
- `--conferir` só avisa se algum carimbo está desatualizado (sai com código 1), e serve para rodar antes de cada commit.
- Antes, o carimbo era a data e hora, trocada à mão em todas as referências.

## Publicação
- O servidor da Amazon roda `legislagov-atualizar.timer` (ver `ferramentas/aws/instalar.sh`): busca o ramo **main** de tempos em tempos (~2 min) e reinicia.
- **Tudo que entra no main vai para produção.** Por isso o refinamento é feito no ramo `refino-legislagov`. Só entra no main com a autorização do Ricardo (merge).
- Depois de cada atualização, roda `ferramentas/aws/apos-atualizar.sh` (domínios, cron de cópia, importação).

## Recuperação
- **Código:** cada fase é um commit. Para desfazer, use `git revert <commit>` no main. O ramo `refino-legislagov` guarda o histórico do refinamento.
- **Dados:** há cópia diária dos bancos (cron `legislagov-copia`, ver `instalar.sh`) e cópia externa no S3 (`copia_externa.py`).
- **Auditoria:** o histórico antigo (`legislagov_audit_v1`) não é apagado nem regravado. Os eventos novos ficam na tabela `auditoria` (só acrescenta, com hash encadeado). `GET /api/auditoria` (só o master) confere o encadeamento.
- **Contêiner perdido:** clonar o repositório e seguir "Executar localmente". Os scripts desta pasta recriam tudo o que é de teste.

## Serviços pagos: prontos e desligados (17/12/2026)
Nada disto liga sozinho. Cada um precisa da autorização do Ricardo e das chaves em `/etc/legislagov.env` (nunca no GitHub).

| Serviço | Liga com | Também precisa |
|---|---|---|
| Ofício por e-mail com rastreio (Amazon SES) | `LG_OFICIO_EMAIL=1` | `LG_SES_CHAVE`/`LG_SES_SEGREDO` (já usados no envio automático), `LG_OFICIO_REMETENTE` (endereço verificado na SES); para entrega/devolução: `LG_SES_CONFIG_SET` e `LG_SES_TOPICO` (tópico SNS assinado com `https://<servidor>/api/oficio/eventos`). |
| Transmissão própria (Amazon IVS) | `LG_IVS=1` | `LG_IVS_CHAVE`, `LG_IVS_SEGREDO`, `LG_IVS_REGIAO` (padrão us-east-1) e o pacote boto3. |
| Conector Zoho Mail (painel de e-mails) | `LG_ZOHO_LIGADO=1` | `LG_ZOHO_CLIENT_ID`, `LG_ZOHO_CLIENT_SECRET`, `LG_ZOHO_REFRESH_TOKEN`, `LG_ZOHO_ORG_ID`, `LG_ZOHO_DOMINIO`. Faz criar caixa e trocar senha; o resto fica manual até testar na conta real. |

## Privacidade (17/12/2026)
- Estatística de acesso do site: não guarda IP; o visitante vira um código que muda todo dia. Robôs não contam. 400 dias.
- Enquete: um voto por internet, guardado como código (sem IP). Formulários e cadastro de notícias: só quem edita o site lê; o cadastro guarda a data do aceite.
- Trilha de auditoria (ações e alterações com antes/depois): tabela `alteracoes` imutável (gatilhos impedem alterar e apagar); dados pessoais aparecem como “(dado pessoal)”. Só o master da GR consulta (mesma regra do registro de ações, 02/12/2026).
