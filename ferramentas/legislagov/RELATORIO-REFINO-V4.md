# Refino v4 do LegislaGov e padronização dos logins da GR

Pedido de 24/12/2026 ("Refinamento completo do LegislaGov e padronização das telas de login").
Ramo `refino-v4-gr`, feito a partir de `refino-legislagov` com o `main` do GitHub juntado (3f573e8).
**O refino não foi publicado em produção.** No `main` entrou só a infraestrutura da homologação (c1a9b28, autorizada em 24/12/2026).
A segunda rodada (conclusão das pendências) e a matriz de acompanhamento estão no fim deste arquivo.

## Commits, um por fase

| Fase | Commit | O que mudou |
|---|---|---|
| 1 · Auditoria | 018dd8b | Causa do "há 9.476 dias" encontrada e corrigida na exibição e nos registros novos |
| 3 · Logins | 560fa4a | Componente comum `assets/gr/gr-entrar.css/js` em 11 telas de entrada |
| 2 · Menu | 6c646ac | Menu lateral em grupos por finalidade, recolher grupo, modo só ícones |
| 4 · Protocolo | c2353cc | Janela Protocolar documento larga, em sete seções e três colunas |
| 5 · Painéis | cc1b08f | Painel do cargo primeiro, indicadores clicáveis, tabelas, aviso de alterações não salvas |
| 4 · Campos | 329fa94 | Sugestões tiradas dos registros da própria Câmara e inventário dos campos |
| 6 · Acessibilidade | b1f22cf | Contraste AA, alvos de toque, tema escuro do protocolo, zoom alto |

## Fase 1: auditoria

Achados antes das mudanças:

- O login do LegislaGov tinha 847 px de altura e rolava em 1280 × 720 e em 1366 × 768.
- Os logins dos sistemas tinham estilos diferentes entre si.
- Criar conta (Comércio) e o modelo do GR Saúde tinham redes sociais só em texto, sem link.
- O modelo do GR Saúde mostrava um selo fixo "Conexão segura", sem verificar nada, e um botão Google que não estava ligado a nada.
- No Criar conta, o campo de e-mail passava da borda.
- A janela Protocolar documento media 760 × 1554 px, com rolagem longa.
- "Mais opções" escondia ferramentas do menu.
- O pregoeiro caía no Portal da Transparência.
- Aparecia "há 9.476 dias" no andamento.

Causa do "há 9.476 dias": o andamento gravava a data sem o ano ("10/12 19:01"). O navegador lia isso como 12/10/2001.

- Correção: `lgvr-vereador.js` passou a gravar o ano. `lgsit-situacao.js` lê as datas antigas sem ano usando o ano mais recente que não fique no futuro.
- **Os registros gravados não foram alterados.** Corrigir os registros históricos depende de autorização.

## Fase 2: menu e identidade

- Grupos: Área de trabalho, Gestão legislativa, Documentos e tramitação, Atendimento e comunicação, Consultas e relatórios, Administração e Ajuda.
- Cada grupo tem título, borda, contagem e seta para recolher. A posição fica guardada, e o grupo com a tela aberta fica sempre aberto.
- Botão "Recolher o menu": mostra só os ícones, que são duotônicos.
- "Mais opções" foi retirado. Todas as ferramentas aparecem no grupo delas.
- Permissões não mudaram: cada item só aparece para quem já tinha acesso.

## Fase 3: logins de todos os sistemas

O componente comum fica em `assets/gr/gr-entrar.css` e `gr-entrar.js` e é servido em `/_gr/` por todos os servidores. Ele traz:

- logotipo certo do produto e o nome da instituição;
- aviso de ambiente só em demonstração ou homologação (nada em produção);
- "Conexão segura · HTTPS" só quando a página está de fato em HTTPS num contexto seguro;
- "Infraestrutura AWS" só em texto, sem logotipo da Amazon e sem prometer certificação;
- redes oficiais clicáveis, com dica e foco visível: Instagram, Facebook, WhatsApp da empresa e site. Não há LinkedIn porque não existe perfil;
- olho para mostrar a senha;
- "sistema privado, não é software governamental" nos produtos que não são governamentais.

Foram retirados o botão Google não integrado e o selo fixo de SSL do modelo do GR Saúde.

Telas cobertas: LegislaGov, GR Central, GR Saúde, modelo do GR Saúde, GR Rural, E-mail, Área do cliente, Atendimento, Aulas, Criar conta (Comércio) e caixa do Comércio.

## Fase 4: janela Protocolar documento

- Tamanho: 1180 × 725 px em 1366 × 768, sem rolagem.
- Seções: 1 Tipo; 2 Origem e destino; 3 Responsável e prazo; 4 Assunto e complementares; 5 Anexos; 6 Situações especiais; 7 Confirmação, com resumo ao vivo.
- Colunas: três a partir de 1100 px, duas até 720 px e uma no celular. Os botões ficam sempre visíveis.
- Nomes e ids dos campos são os mesmos de antes. O teste de protocolo continua passando: protocolo em lote, etiqueta, guia, parecidas e bloqueio.

### Lista dos campos analisados

Levantada por `inventario_campos.py`, que só abre as janelas e não grava nada. São 10 janelas e 114 campos. (S) = obrigatório.

| Janela | Campos visíveis | Já sem digitação | Mudança feita |
|---|---|---|---|
| Protocolar documento | Tipo (10 opções), Veio de, Vai para, Nome de quem trouxe, Telefone/e-mail, Anexo, Foto, Pessoa, Pedir recebido, Prazo, Assunto (S), Complementares | Tipo, Veio de, Vai para, Pessoa, Prazo (listas); ementa pronta | **Nome de quem trouxe** sugere nomes já protocolados nesta Câmara (só sugere) |
| Nova sessão plenária | Tipo (S), Número (S), Data (S), Horário (S), Local | Número, data, hora e local vêm preenchidos | nenhuma |
| Cadastrar norma | Tipo (S), Número (S), Ano (S), Publicação, Ementa (S), Texto | Ano preenchido | nenhuma (número de norma não é sugerido: numeração oficial) |
| Registrar ofício | Número do ofício (S), Enviado em (S) | Data preenchida | nenhuma (numeração oficial) |
| Nova propositura (vereador) | Modelo, Tipo (6), Ementa (S), Texto (S), Justificativa, coautores | Modelos prontos e coautores por marcação | nenhuma (texto e justificativa são do vereador) |
| Nova emenda impositiva | Matéria, coautores, Tipo (S), Valor (S), Entidade (S), CNPJ, CNES (S), Objeto (S), Justificativa, anexos | Matéria e entidade com sugestão | nenhuma |
| Registrar manifestação | Tipo (S), Como chegou (S), Anônima, Nome, Telefone, E-mail, Bairro, Endereço, Assunto (S), Relato (S), Preservar identidade, Autorização do site | Bairro com sugestão; identidade preservada já marcada | nenhuma (consentimento nunca vem marcado) |
| Novo processo de contratação | Objeto (S), Forma (S), Categoria, Fundamento, Critério, Valor, Nº do processo, Agente, Setor que pediu | Listas | **Setor que pediu** sugere os setores dos usuários e dos processos anteriores |
| Novo contrato | Nº, Processo, Objeto (S), Contratado (S), CNPJ/CPF, Valor (S), Assinatura, Início (S), Fim (S), Gestor, Fiscal, Garantia, Valor da garantia, Contínuo, PDF | Contratado com sugestão; datas preenchidas | **Objeto** vem do processo escolhido, se estiver em branco, com o aviso "Confira e ajuste" |
| Novo expediente | (abre em outra tela; o inventário não captou) | — | — |

Ficou de fora de propósito o preenchimento de pareceres, votos, decisões, assinaturas, consentimentos, números oficiais e dados pessoais.

## Fase 5: painéis, tramitação, tabelas e configurações

- **Painel do cargo primeiro:** o pregoeiro abre em Licitações e Contratos e o ouvidor na Ouvidoria. Na tela "Qual painel você quer acessar?", o painel do cargo vem primeiro e com foco. Permissões iguais.
- **Indicadores clicáveis:** na Ouvidoria, Em andamento, Prazo vencido, Vencendo em 5 dias e Recebidas no ano abrem a lista com o mesmo critério da contagem, e uma faixa permite limpar o filtro. Em Licitações, os indicadores abrem Processos ou Contratos; há a nova aba "Vencendo em 90 dias". A Secretaria já tinha os locais clicáveis.
- **Tramitação:**
  - a tabela mostra número, tipo, ementa, autor, onde está e há quanto tempo, situação e próximo passo, e prazo;
  - o prazo ordena pela data real;
  - a linha do tempo completa continua na ficha da matéria.
- **Tabelas (`lgtab-tabelas.js`):** valem para todas as tabelas do painel.
  - Ordenar clicando no título da coluna, com `aria-sort`.
  - Páginas de 25 linhas quando passam de 50 linhas, com "Mostrando 1–25 de N".
  - Cabeçalho fixo.
  - Na impressão saem todas as linhas.
- **Alterações não salvas:** em qualquer janela, quem digitou e tenta fechar (×, Cancelar, Esc ou clique fora) vê "Há alterações não salvas", com "Continuar editando" e "Descartar alterações e fechar". Fechar depois de salvar não pergunta nada.

## Fase 6: telas, zoom e acessibilidade

`teste_acessibilidade.py` passa por 7 telas em 10 tamanhos:

- 1920, 1366 e 1280 px;
- 1366 com zoom de 125% e 150%, e 1280 com zoom de 200%;
- tablets de 1024 e 768 px;
- celulares de 390 e 360 px.

Em cada combinação ele verifica:

- rolagem lateral;
- botão sem nome;
- campo sem rótulo;
- imagem sem texto alternativo;
- contraste de 4,5:1 (3:1 para texto grande);
- alvo de toque de pelo menos 24 × 24 px (WCAG 2.2, critério 2.5.8).

**Resultado: 70 de 70 combinações sem problema** e 0 erros de JavaScript.

O que foi corrigido para chegar nisso:

- cores de 5 contadores ou avisos;
- tamanho das setas do calendário, de "Ver todos" e do botão do menu no celular;
- no tema Preto da janela de protocolo, o tipo selecionado e os números das seções estavam ilegíveis.

## Fase 7: homologação (rodada final sobre o código final)

| Teste | Resultado |
|---|---|
| Varredura por perfil (11 usuários, todas as telas do menu) | 0 erros em 11 perfis (Ricardo: 102 telas) |
| Protocolo (lote 3 números, etiqueta, guia, parecidas, bloqueio de senha) | passou |
| Registro de auditoria (`teste_auditoria.py`) | 48 de 48 |
| Tabelas: ordenar crescente e decrescente em todas as telas com tabela (diretora e Ricardo) | 25 telas, 0 erros; paginação na auditoria (383 linhas) e na trilha (632) |
| Indicadores levam à lista com a mesma contagem | Ouvidoria 4 de 4, Licitações 3 de 3 |
| Aviso de alterações não salvas | 5 de 5 situações |
| Sugestões de campos (dados fictícios locais) | nome, setor e objeto conferidos |
| Logins: altura em 1280 × 720, 1366 × 768, 1024 × 768 e 390 × 844 | sem rolagem em 10 telas; Criar conta rola (formulário longo, aceito) |
| Logins: envio, mensagem de erro e olho da senha | 7 de 7 sistemas (API simulada com 401) + LegislaGov |
| Tema Preto: início, matérias e janela de protocolo | 0 problemas após a correção |

## Regras respeitadas

Não foram alterados:

- competências, regimento, prazos e numeração;
- votação, assinaturas e tramitação oficial;
- permissões e segurança;
- registros históricos.

Também não houve:

- nada preenchido sozinho em pareceres, votos, decisões, assinaturas ou consentimentos;
- perfis, números ou contas inventados;
- afirmação de certificação da AWS;
- cadastro público novo;
- botão de autenticação que não funcione;
- senha ou chave em arquivo;
- publicação em produção.

## Pendências (não concluídas)

1. **Central de configurações:** só o aviso de alterações não salvas foi feito. Faltam a tela única com categorias e busca, o resumo do que mudou antes de salvar e o histórico das mudanças de configuração para o administrador. Isso mexe com permissões e precisa de aprovação do desenho.
2. **Responsável por pessoa na tramitação:** a matéria guarda o setor, não a pessoa. Mostrar um nome exigiria um campo novo, porque não se deve deduzir o responsável.
3. **Datas antigas sem ano:** agora aparecem certas, mas o registro continua sem o ano. Gravar o ano nos registros antigos precisa de autorização.
4. **Caixa do Comércio:** quando for publicado, precisa do envio para o S3 e de nova versão.
5. **Criar conta (Comércio):** continua com rolagem em 720 px de altura.
6. **Acessibilidade:** os testes são automáticos e próprios, porque o axe não está disponível aqui. Falta o teste com leitor de tela, e o tema Preto foi verificado em 3 telas.
7. **Indicadores clicáveis:** foram revistos a Ouvidoria, as Licitações e a Secretaria. Os da Procuradoria e do Vereador não foram revistos nesta rodada.
8. **Endereço privado navegável:** não houve publicação, nem em produção nem em teste. Para um endereço navegável é preciso autorizar a subida do ramo para o servidor de teste.
9. **Ramo `refino-legislagov`:** continua sem ir para o `main`, aguardando decisão.

## Como repetir os testes (servidor local de teste)

```
bash /home/claude/work/srv.sh                       # porta 8780, Câmara de teste vila-esperanca-sp
cd ferramentas/legislagov
LG_SENHA_TESTE=<senha de teste> python3 teste_acessibilidade.py
LG_SENHA_TESTE=<senha de teste> python3 inventario_campos.py
LG_SENHA_TESTE=<senha de teste> python3 teste_auditoria.py http://127.0.0.1:8780 <pasta de dados de teste>
```


---

# Segunda rodada: conclusão das pendências e homologação (24/12/2026, tarde)

Pedido "Conclusão das pendências e homologação". Mesmo ramo, com um commit por etapa:

| Etapa | Commit |
|---|---|
| Homologação (código do ramo) | 9521fb9 |
| Homologação (infraestrutura no `main`, autorizada) | c1a9b28 |
| 1 · Central de configurações | 25189b9 |
| 2 · Responsável individual | b6ef3a5, d7732a7 |
| 3 · Painel da Procuradoria | caca0a2 |
| 4 · Painel do Vereador | b1aa706 |
| 5 · Auditoria visual | 338c0d3 |
| 6 · Logins | 9c480d4 |
| 7 · Comércio lg-v140 preparado | 5c516ab |
| Roteiro da homologação | 1d830f9 |

## Verificação de estado (10h35)

Nada travado. O DNS de homolog.grsoftware.com.br está ativo (INSYNC) e o serviço de homologação roda o último commit. Nenhuma invalidação do CloudFront ficou pendente.

Produção: o monitor não tem alertas e os sites respondem 200. O site do Comércio no ar é o de 22/12 (1.098.597 bytes): foi só lido, nada gravado.

## Testes finais (código final, servidor local com dados fictícios)

| Teste | Resultado |
|---|---|
| Permissões e navegação: 11 perfis, todas as telas do menu (`tperfis`) | 0 erros (Ricardo: 109 telas) |
| Regressão do protocolo: lote, etiqueta, guia, parecidas, bloqueio de senha (`t1`) | passou |
| Registro de auditoria (`teste_auditoria.py`) | 48 de 48 |
| Central de configurações (`teste_configuracoes.py`) | 20 de 20 |
| Responsável individual (`teste_responsavel.py`) | 8 de 8 |
| Indicadores levam à lista certa (Ouvidoria e Licitações) | 7 de 7 |
| Aviso de alterações não salvas | 5 de 5 |
| Autenticação nos 7 sistemas: envio, erro e olho da senha (`teste_logins`) | 7 de 7 + LegislaGov |
| Requisitos das 11 telas de entrada (`teste_logins_requisitos.py`) | 10 cabem; o Criar conta rola (formulário longo) |
| Auditoria visual: 111 telas em tema claro e escuro (`auditoria_paineis.py`) | 0 achados nos dois temas |
| Responsividade e acessibilidade: 10 telas em 19 tamanhos (`teste_acessibilidade.py`) | 190 de 190 sem problema |
| Janelas de cadastro (altura em 1366 × 768) | protocolo 727, contrato 637, propositura 750, manifestação 789, emenda 896 px (com os botões fixos no rodapé) |

Os 19 tamanhos: 3840, 2560 e 1920 px; 1920 com zoom de 125%, 150% e 200%; 1600, 1440 e 1366 px; 1366 com zoom de 125%, 150% e 200%; 1280 px e 1280 com zoom de 200%; 1024 px; tablets de 820 e 768 px; celulares de 390 e 360 px.

## Matriz de acompanhamento (todas as rodadas)

| Requisito | Situação | Implementação | Evidência | Pendência | Próxima ação |
|---|---|---|---|---|---|
| "há 9.476 dias" | Concluído | Data com o ano; datas antigas lidas com o ano provável | Fase 1, 018dd8b | Registros antigos continuam sem o ano gravado | Autorizar a correção dos registros antigos |
| Menu em blocos, recolher, só ícones, duotone | Concluído | lgux-facil.js | 6c646ac; capturas do menu | — | — |
| Componente comum de login | Concluído | assets/gr/gr-entrar.* em 11 telas | 560fa4a, 9c480d4; teste_logins_requisitos | Criar conta (Comércio) rola em 720 px | Dividir o cadastro em dois passos, se quiser |
| Recuperação de senha | Parcial (honesto) | Fluxo real no LegislaGov, GR Saúde (modelo) e Aulas; nos outros, a quem pedir | 9c480d4 | Central, Rural, E-mail, Clínicas, Comércio sem fluxo automático | Decidir se esses sistemas terão recuperação por e-mail (precisa do envio ligado) |
| Google na entrada | Concluído onde existe | Só o LegislaGov, só com a chave ligada | lgcad-cadastro.js | Outros sistemas sem Google | Decidir se querem Google |
| HTTPS verdadeiro e AWS só em texto | Concluído | selos() confere https e isSecureContext | gr-entrar.js | — | — |
| Janela Protocolar documento | Concluído | 7 seções em 3 colunas | c2353cc; 1180 × 725 px | 727 px em 1280 × 720 (rolagem pequena, botões fixos) | — |
| Redução de digitação | Parcial | Sugestões de nome, setor e objeto; inventário de 114 campos | 329fa94; inventario_campos.py | Outros campos analisados sem mudança, por envolverem decisão ou numeração oficial | Escolher na lista quais mais simplificar |
| Painel do cargo ao entrar | Concluído | lgAreaDoCargo e ordem da escolha | cc1b08f | — | — |
| Indicadores clicáveis | Concluído | Ouvidoria, Licitações, Secretaria, Procuradoria, Vereador | 7 de 7 + itens 3 e 4 | — | — |
| Tabelas: ordenar, páginas, cabeçalho fixo | Concluído | lgtab-tabelas.js | 25 telas testadas | — | — |
| Aviso de alterações não salvas | Concluído | Janelas e Central | 5 de 5; 20 de 20 | — | — |
| **1. Central de configurações** | Concluído | Menu interno, busca, switch, radio, checkbox, seletor pesquisável, condicionais, Salvar/Descartar, resumo, histórico com usuário, data e hora; institucional, permissões e preferências separadas | 25189b9; 20 de 20 (inclui o servidor recusando apagar o histórico) | Listas (assuntos da Ouvidoria, tipos de emenda, menus do site, unidades) continuam nas telas próprias, com link na Central | Trazer as listas para a Central, se quiser |
| **2. Responsável individual** | Concluído | Secretaria e Procuradoria, "Aguardando atribuição", histórico, sem atribuir nada sozinho; o registro oficial não muda | b6ef3a5, d7732a7; 8 de 8 | Comissões, Presidência e Plenário: "Não se aplica" (competência institucional) | Confirmar se alguma dessas etapas deve ter distribuição interna |
| **3. Painel da Procuradoria** | Concluído | 8 blocos e contadores, tabelas compactas, "Assumir" | caca0a2; capturas | — | — |
| **4. Painel do Vereador** | Concluído | 8 contadores, Minhas matérias com etapa, 7 blocos | b1aa706; capturas | — | — |
| **5. Auditoria visual de todos os painéis** | Concluído | Cores, rótulos, rolagem lateral, janelas altas | 338c0d3; 111 telas × 2 temas, 0 achados | Emenda (896 px) e manifestação (789 px) ainda passam da altura em 768 px | Dividir esses formulários em etapas, se quiser |
| **6. Telas de login** | Concluído | Ver linhas acima | 9c480d4 | Ver recuperação e Google | — |
| **7. Comércio para o S3** | Preparado, **não publicado** | lg-v140, lista com SHA-256, estilo de reserva, plano de publicação e de volta | 5c516ab; PUBLICAR-lg-v140.md | Depende de o refino estar no `main` antes | Autorizar: 1) merge no `main`; 2) publicação do caixa |
| **8. Homologação** | No ar | homolog.grsoftware.com.br, usuário e porta próprios, dados fictícios, senha gerada no servidor, faixa com ramo e commit | c1a9b28 + 9521fb9; monitor/homolog.json: serviço ativo no último commit | Não testei a página pelo navegador daqui, porque a rede desta sessão não chega ao endereço | Ricardo abrir e seguir o HOMOLOGACAO.md |
| **9. Testes finais** | Concluído | Ver tabela acima | — | Leitor de tela não testado | Teste manual com NVDA ou VoiceOver |
| **10. Relatório** | Concluído | Este arquivo + página privada | — | — | — |
| Publicação em produção | **Feita em 24/12** (ver a terceira rodada) | — | — | — | — |

## LegislaGov na Amazon (pergunta das 9h18)

- **O sistema LegislaGov está na Amazon, como os outros.**
  - O painel, o banco de dados e o site das Câmaras rodam no servidor Lightsail `legislagov-sp-1` (54.20.142.200).
  - Endereços: neves.legislagov.com.br, teste.legislagov.com.br, central, rural e email.
  - Banco: 1,62 MB.
  - Cópias: diária no servidor, externa no depósito `legislagov-backup-sp` com teste de restauração diário, e fotos (snapshots) do servidor.
  - O monitor confere tudo a cada 10 minutos.
- **Só o endereço principal legislagov.com.br (site comercial) não está na Amazon.**
  - Ele aponta para o Render (IP 216.24.57.1), o mesmo serviço antigo da lista de gastos: "Site legislagov.com.br (Render)".
  - O DNS do domínio legislagov.com.br não está no Route 53; só o grsoftware.com.br está.
- **Sugestão** (não feita, precisa de autorização):
  - criar legislagov.grsoftware.com.br no Route 53 e uma linha no `dominios.txt`, para o site comercial também sair do servidor da Amazon;
  - depois, decidir se legislagov.com.br passa a redirecionar para lá e se o Render é desligado.

# Terceira rodada: homologação final e publicação (24/12/2026)

Pedido "Refinamento v4 — homologação final", com a frase "depois de tudo corrigido e certo pode publicar".
Às 11h07, o Ricardo confirmou a publicação depois dos testes, incluindo o Comércio, e informou os clientes em uso:
- **Pedro Cabeleireiro:** app da barbearia, todos os dias.
- **Casa Saravalli:** só aos fins de semana.

Isso ficou registrado nas instruções do projeto (`claude/clientes-ativos-e-atualizacoes.md`).

| Etapa | Commit | Resultado |
|---|---|---|
| S1 · Janelas Nova emenda e Registrar manifestação | 84d435b | Duas seções lado a lado; 18 de 18 (cabem em 1366 × 768 e 1280 × 720 e gravam como antes) |
| S2 · 11 entradas e capturas em 1366 × 768 | 02a73a1, 60006cd | 11 de 11 cabem sem rolagem interna, incluindo o Criar conta com o aviso de testes. HTTPS e AWS só quando é verdade, as 4 redes oficiais, nada deformado |
| S3 · Acessibilidade | 87111f4 | axe-core 4.10.2: 0 violações em 28 telas e janelas do painel e nas 11 entradas. Teclado: 15 de 15 (foco preso na janela, Esc, seletor com teclado) |
| S4 · Segurança da homologação | d79195f, main 9f65fd7 | Senha da porta separada; uma senha por usuário, válida por 7 dias e trocada sozinha. O serviço não enxerga o banco, as chaves nem o Caddy da produção. Monitor: 12 senhas aplicadas, sessões encerradas |
| S5 · Endereços de homologação | e5bc156 | homolog, central-, saude-, comercio- (só telas), rural- e email-homolog. Todos ligados (monitor/homolog.json, 11h09). Versão e commit na faixa e em `/_homolog/versao` |
| S6 · Inventário de hospedagem | b854eaa | `ferramentas/INVENTARIO-HOSPEDAGEM.md`. Tudo na AWS, menos legislagov.com.br e www (Render). Plano de saída do Render escrito e não executado |
| S7 · Plano de publicação | 155d49f | `ferramentas/PLANO-PUBLICACAO-V4.md` |
| S8 · Testes finais e publicação | 42dde91 (merge), 9fbf1cc, f9bf7c2 | Ver abaixo |

## Testes finais (no código publicado)

| Teste | Resultado |
|---|---|
| Central de configurações | 20 de 20 |
| Responsável individual | 8 de 8 |
| Janelas de cadastro | 18 de 18 |
| Teclado | 15 de 15 |
| axe no painel | 28 telas, 0 violações |
| axe nas entradas | 11 de 11, 0 violações |
| Registro de auditoria | 48 de 48 |
| Requisitos das 11 entradas | 11 cabem |
| Auditoria visual | 111 telas no tema claro e 111 no escuro, 0 achados |
| Acessibilidade e tamanhos (`teste_acessibilidade.py`) | 7 telas × 10 tamanhos = 70 de 70 sem problema |

**Não testado:** leitor de tela de verdade (NVDA ou VoiceOver). Por isso, não declaramos conformidade integral com a WCAG. O que existe são as evidências acima, automáticas e de teclado.

## Publicação

1. **LegislaGov e GR (11h39):**
   - merge do ramo no `main` (42dde91); o servidor atualizou às 11h40;
   - o monitor ficou sem alertas;
   - neves.legislagov.com.br carrega os scripts novos e não mostra a faixa de homologação;
   - a Central mostra a entrada nova;
   - `grsoftware.com.br/_gr/gr-entrar.js` está no ar.
2. **Caixa lg-v140 (11h45):**
   - cópia de segurança dos 46 arquivos em `backup-20261224/`;
   - SHA-256 conferido antes e depois de gravar;
   - CloudFront invalidado;
   - a tabela do caixa tinha 979 itens antes e depois.
3. **Achado na conferência e corrigido (lg-v141, 9fbf1cc e f9bf7c2):**
   - a entrada da papelaria e da barbearia dizia "GR Comércio";
   - agora mostra "GR Papelaria" e "GR Barbearia" e a quem pedir a troca da senha;
   - publicada do mesmo jeito.
4. **App do Pedro:**
   - barbearia.grsoftware.com.br/?c=barbearia-pedro abre o caixa da barbearia e `/api/ping` responde 200;
   - nada foi lançado.
   - O registro do service worker falha só no navegador embutido do aplicativo Claude, com a versão antiga e com a nova. Nos navegadores comuns isso não acontece.
5. **Casa Saravalli:** o cardápio não mudou (57.183 bytes). Hoje, quinta-feira, a casa está fechada.

**Como voltar:** está no plano de publicação.
- LegislaGov e GR: `git revert -m 1 42dde91` e os dois commits seguintes.
- Caixa: copiar de volta `backup-20261224/`.

## Matriz da terceira rodada

| Requisito | Situação | Evidência | Pendência |
|---|---|---|---|
| 1. Janelas de emenda e manifestação | Concluído | teste_janelas 18 de 18; capturas | — |
| 2. 11 entradas com capturas individuais | Concluído | `logins11/*.png` (1366 × 768, zoom 100%) | — |
| 3. Homologação: credenciais distintas e temporárias, isolamento | Concluído | homolog.sh; monitor/homolog.json | Ricardo pegar as senhas com `sudo legislagov-homolog-senha` |
| 4. Acessibilidade | Concluído, sem leitor de tela | axe 0; teclado 15 de 15 | Teste com NVDA ou VoiceOver |
| 5. Inventário de hospedagem | Concluído | INVENTARIO-HOSPEDAGEM.md | Decidir a saída do Render (plano pronto) |
| 6. Endereços de homologação por sistema | Concluído | 6 endereços; versão e commit na faixa | Comércio só com telas. Caixa de teste separado: plano em PUBLICAR-lg-v141.md, precisa de autorização |
| 7. Plano de publicação | Concluído | PLANO-PUBLICACAO-V4.md | — |
| Publicação | Feita | Ver acima | — |

**Conferência final (12h05):**
- monitor sem alertas;
- tabela do caixa com 979 itens, igual a antes;
- barbearia do Pedro na lg-v141 (1.100.500 bytes), `/api/ping` 200;
- papelaria com "GR Papelaria" e a dica de troca de senha.
