# GR Comércio / Restaurante / Açougue — versão lg-v141 preparada (24/12/2026)

**Autorizada pelo Ricardo em 24/12/2026, 11:07, depois dos testes.** Clientes ativos: Casa Saravalli (só fins de semana: publicar de segunda a sexta) e Pedro (barbearia, todos os dias: conferir logo após).

## O que muda
- Entrada do caixa no componente comum da GR (logotipo do produto, aviso de ambiente só em teste,
  "Conexão segura · HTTPS" só quando é real, "Infraestrutura AWS" em texto, redes oficiais, olho da senha,
  a quem pedir a troca de senha). Os nomes dos campos e o envio para `/api/entrar` são os mesmos de antes.
- Se `grsoftware.com.br/_gr/` não responder, a entrada continua funcionando com o estilo de reserva (testado).
- A tela do PIN do garçom não mudou.

## Arquivos (lista com tamanho e SHA-256 em `versoes/lg-v141.json`)
- `index.html`, `garcom`, `acougue`, `novo` iguais; `barbearia` = index com ícone e título da barbearia.
- `sw.js` com cache `lg-v141` (o app instalado troca de versão sozinho na próxima abertura).
- Sem mudança: ícones, manifestos, `cardapio`, `cardapio-casasaravalli`, `reserva`, `fontes/`.
- Lambda: sem mudança (o contrato de `/api/entrar` é o mesmo).

## Dependência: ordem obrigatória
1. **Primeiro** o LegislaGov/GR com o refino precisa estar no `main` (o servidor passa a servir
   `/_gr/gr-entrar.js`, `.css`, `prod-*.webp`, fontes `gr-inter-*.woff`, com `Access-Control-Allow-Origin: *`).
   Conferir: `https://grsoftware.com.br/_gr/gr-entrar.js` responde 200.
2. **Depois** o caixa.

## Publicar (quando autorizado)
1. `python3 ferramentas/restaurante/preparar_versao.py --conferir` (sai 0).
2. `ferramentas/aws/restaurante.versao` já está em 153: com o merge no main, o servidor manda os arquivos
   para `legislagov-backup-sp/restaurante-site/` e grava `_ok.json`.
3. **Cópia de segurança antes de trocar** (bucket sem versionamento): pelo AWS MCP, CopyObject de cada
   arquivo atual de `legislagov-restaurante-site-detqkhjl9lss` para `backup-20261224/<nome>`.
4. GetObject no depósito e PutObject no bucket do site com `CacheControl: no-cache`; conferir tamanho e
   SHA-256 com `versoes/lg-v141.json`.
5. Invalidar o CloudFront `E3KUTZVUTA4HTV` (caminhos `/*`).
6. Conferir em restaurante, açougue, barbearia, papelaria e casasaravalli `.grsoftware.com.br`: entrada,
   aviso e PIN do garçom. **Sem venda de teste nas contas de clientes.** Contar os itens da tabela
   do DynamoDB antes e depois: tem que ser igual.

## Voltar atrás (se algo der errado)
1. CopyObject de `backup-20261224/<nome>` de volta para `<nome>` no bucket do site (index.html, garcom,
   acougue, novo, barbearia, sw.js).
2. Invalidar `/*` no CloudFront. O `sw.js` antigo (lg-v139) volta e os apps instalados voltam na próxima abertura.
3. Nada no banco nem na Lambda precisa ser desfeito.

## Compatibilidade com quem já usa
- Dados do caixa no aparelho (`localStorage`) e sessões: mesmos nomes; ninguém precisa entrar de novo.
- Aparelhos autorizados (`lg-dev`): mesmo envio.
- Sem cache velho: `sw.js` novo e `CacheControl: no-cache` nos arquivos de página.

## Caixa de teste separado (plano, não criado)

Para homologar o caixa de ponta a ponta, sem tocar na produção:
1. Copiar a stack `legislagov-restaurante` como `gr-comercio-homolog` (mesmo modelo do CloudFormation), com:
   - Lambda própria;
   - tabela DynamoDB própria (vazia, com dados fictícios);
   - buckets de site e mídia próprios;
   - CloudFront próprio em `comercio-homolog.grsoftware.com.br`.
2. A Lambda de teste valida as entradas na Central da homologação (`central-homolog`), não na Central real.
3. Custo: muito baixo com pouco uso (Lambda, DynamoDB sob demanda, S3 e CloudFront cobram por uso). Pedir autorização antes de criar.
4. O DNS `comercio-homolog` passaria do Lightsail para o CloudFront novo.

## Histórico
- 24/12/2026 11:45: lg-v140 publicada (cópia de segurança em `backup-20261224/`, 46 arquivos; tabela com 979 itens antes e depois).
- Conferência depois da publicação: em papelaria e barbearia a entrada mostrava "GR Comércio" em vez do nome da loja.
  A lg-v141 corrige isso (produtos `papelaria` e `barbearia` no componente comum; `gr-entrar.js?v=2`) e,
  se um navegador ainda tiver o componente antigo, ele mostra "GR Comércio" em vez de ficar sem nome.
