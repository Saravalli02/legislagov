# Refino v4 do LegislaGov e padronização dos logins da GR

Pedido de 24/12/2026 ("Refinamento completo do LegislaGov e padronização das telas de login").
Ramo `refino-v4-gr`, feito a partir de `refino-legislagov` com o `main` do GitHub juntado (3f573e8).
**Nada foi publicado em produção.** O `main` não foi alterado.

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
