# Plano de publicação do refino v4 (24/12/2026)

Autorização do Ricardo: "depois de tudo corrigido e certo pode publicar". Em 24/12, às 11:07, ele confirmou
a publicação depois dos testes, incluindo o GR Comércio.

## Quem pode ser afetado

| Cliente | Sistema | Uso | Cuidado |
|---|---|---|---|
| Casa Saravalli | GR Restaurante | Só fins de semana | Publicar de segunda a sexta. Hoje, quinta-feira, a casa está fechada |
| Pedro Cabeleireiro | App da barbearia | Todos os dias | Conferir o app logo depois da troca, com a volta preparada |
| Câmaras | LegislaGov | Em teste e implantação | Publicar fora do horário de sessão |

## Itens publicados

| Parte | De | Para | Como chega |
|---|---|---|---|
| LegislaGov, GR Central, Saúde, Rural, E-mails, entradas e site GR | `main` 9f65fd7 | `main` com o ramo `refino-v4-gr` (41 commits) | O servidor puxa o `main` a cada 2 min e reinicia |
| GR Comércio (caixa) | lg-v139 | lg-v140 | Arquivos do bucket do site + invalidação do CloudFront |
| Bancos | — | — | Sem migração: só chaves novas (`lgcfg_hist_v1`, `lgresp_v1`, `lgresp_hist_v1`), criadas no primeiro uso |
| Lambda e DynamoDB do caixa | — | — | Sem mudança |

## 1. Antes

1. Todos os testes do ramo passando (lista no relatório, rodada 3).
2. **Cópias de segurança:**
   - Servidor: foto automática diária do Lightsail (a última é de 20/12, e a regra guarda 7). Cópia externa do banco há menos de 24 h, com teste de restauração ok (monitor).
   - Caixa: DynamoDB com recuperação ponto a ponto ligada. Cópia dos arquivos atuais do site para `backup-20261224/` no mesmo bucket, porque o bucket não tem versionamento.
3. Registrar o commit do `main` antes da troca (9f65fd7) para a volta.

## 2. Ordem

1. Juntar `refino-v4-gr` no `main` (merge sem reescrever a história) e enviar.
2. Esperar o servidor puxar (até 2 min), rodar `apos-atualizar.sh` e reiniciar.
3. Conferir o LegislaGov e a GR (passo 4).
4. Só então o caixa:
   - ele depende de `https://grsoftware.com.br/_gr/gr-entrar.js` com CORS aberto;
   - copiar os arquivos para o backup;
   - trocar pelos do lg-v140, conferindo tamanho e SHA-256;
   - invalidar `/*` no CloudFront.
5. Conferir o caixa nos cinco endereços, começando pela barbearia do Pedro.

## 3. Versões e cache

- **Painel e páginas:** cada arquivo `.js` e `.css` leva `?v=` (carimbado por `carimbar.py`), então o navegador baixa o novo sem precisar limpar o cache.
- **Caixa:**
  - o `sw.js` muda de `lg-v139` para `lg-v140`, então o app instalado troca sozinho na próxima abertura;
  - as páginas vão com `Cache-Control: no-cache`.
- **Versão visível:** o `main` vira o commit do merge. O caixa mostra a versão em `sw.js` e em `versoes/lg-v140.json`.

## 4. Testes depois de publicar

| O que | Como | Passa se |
|---|---|---|
| Servidor no ar | Monitor (`monitor/estado.json`) e páginas públicas | Sem alerta novo e páginas 200 |
| Entradas | grsoftware.com.br/entrar, central, clinica, rural, email, painel.legislagov e neves | Abrem, com HTTPS, sem erro no console |
| Arquivos comuns | `https://grsoftware.com.br/_gr/gr-entrar.js` | 200 com `Access-Control-Allow-Origin: *` |
| LegislaGov | neves.legislagov.com.br/painel/ e o site da Câmara | Abrem, e a versão nova dos scripts aparece |
| Caixa | restaurante, açougue, barbearia (`?c=barbearia-pedro`), papelaria, casasaravalli | Página nova (lg-v140), entrada nova, PIN do garçom aparece, `/api/ping` responde |
| Dados do caixa | Contagem de itens da tabela antes e depois | Igual (nada é escrito pela publicação) |

Não é feita nenhuma venda de teste nas contas de clientes.

## 5. Acompanhamento

- **Monitor do servidor** (a cada 10 min): olhar os dois ciclos seguintes.
- **Caixa:** `/api/ping` e as 5 páginas logo depois e de novo 15 min depois.
- **Homologação:** continua no ramo `homolog`, sem relação com a produção.

## 6. Quando voltar atrás

Voltar se acontecer qualquer um destes:
- uma entrada não abre ou não aceita a senha certa;
- o painel de uma Câmara não carrega;
- alerta novo no monitor;
- o app do Pedro não chega na tela do PIN.

Como voltar:
- **LegislaGov/GR:** `git revert -m 1 <merge>` no `main` e enviar. Em 2 min o servidor volta à 9f65fd7. Os dados não mudam, e as chaves novas ficam guardadas sem uso.
- **Caixa:** copiar `backup-20261224/<nome>` de volta (index.html, garcom, acougue, novo, barbearia, sw.js) e invalidar `/*`. Leva cerca de 5 min. Nada no banco nem na Lambda é desfeito.
