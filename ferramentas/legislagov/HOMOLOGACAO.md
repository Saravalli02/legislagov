# Ambiente de homologação (24/12/2026)

Separado da produção, no mesmo servidor da Amazon. Usa só dados fictícios da Câmara de Vila Esperança.

| | |
|---|---|
| Endereços | Um por sistema modificado (tabela abaixo) |
| Versão | A faixa marrom no canto da tela mostra o ramo, o commit e a data. Também aparece em `/_homolog/versao` |
| Ramo | `homolog`, a mesma versão do `refino-v4-gr`. O servidor confere o ramo a cada 5 minutos |
| Dados | Banco próprio em `/var/lib/lg-homolog`. Nada da produção é lido nem copiado |
| Proteção | Senha da porta (usuário `homolog`, pedida pelo navegador) e depois o login do sistema com a senha daquela conta |
| Chaves da produção | Nenhuma: sem e-mail, SMS, Google, IA, cópia externa nem monitoramento |

## Endereços

| Sistema | Endereço | O que mostra |
|---|---|---|
| LegislaGov (Câmara fictícia) | https://homolog.grsoftware.com.br/painel/ (site em https://homolog.grsoftware.com.br/) | Painel completo, todos os perfis |
| GR Central | https://central-homolog.grsoftware.com.br/ | Entrada e painel da Central com `Ricardo` e `Geraldo`. A lista de clientes e de custos é a que vem no código (sem dados da produção) |
| GR Saúde | https://saude-homolog.grsoftware.com.br/ | Entrada e sistema modelo da clínica |
| GR Comércio | https://comercio-homolog.grsoftware.com.br/ | **Só as telas** da versão nova do caixa (lg-v140). O caixa não grava nada: `/api/` responde "indisponível na homologação" |
| GR Rural | https://rural-homolog.grsoftware.com.br/ | Entrada |
| Painel de e-mails | https://email-homolog.grsoftware.com.br/ | Entrada |

Em todos, a faixa marrom mostra o ramo, o commit e a data. `/_homolog/versao` dá os mesmos dados.

## As senhas

- **São diferentes:** uma para a porta (o navegador pede, usuário `homolog`) e uma para cada usuário de demonstração.
- **Valem 7 dias:** o servidor troca todas sozinho depois disso, e as sessões abertas são encerradas.
- **Ficam só no servidor:** em `/etc/lg-homolog-contas.json`, que só o administrador (root) lê. O serviço da homologação não lê esse arquivo nem nada da produção.

Para ver:
1. Abra o Lightsail.
2. Clique em `legislagov-sp-1` e depois em "Conectar usando SSH".
3. Digite `sudo legislagov-homolog-senha`.

Para trocar todas agora: `sudo legislagov-homolog-senha --trocar`.

## Usuários de demonstração (um por perfil)

| Usuário | Perfil | O que testar |
|---|---|---|
| `Ricardo` | Administrador | Tudo, a Central de configurações completa e o histórico |
| `diretora` | Secretaria (Painel Administrativo) | Protocolo, matérias, responsável individual, mesa da Secretaria |
| `servidor` | Servidor da Secretaria | Lista e consulta |
| `procuradora` | Procuradoria | Painel novo da Procuradoria, "Assumir", acessos por pessoa |
| `presidente` | Vereador e Presidente | Painel do Vereador e funções da Presidência |
| `vereadora`, `vereador2` | Vereadores | Painel do Vereador e propositura nova |
| `ouvidora` | Ouvidoria | Indicadores clicáveis, prazos da Ouvidoria na Central |
| `pregoeiro` | Licitações | Abre direto em Licitações, indicadores, contrato novo |
| `contador`, `tesoureira` | Transparência | Portal da Transparência |
| `Geraldo` | Administrador | Igual ao Ricardo |

## Roteiro de testes

1. **Entrada**
   - Sem a senha do navegador, a página não abre.
   - A tela de entrada mostra o aviso de homologação e a faixa com o commit.
2. **Menu**
   - Os grupos recolhem e abrem.
   - "Recolher o menu" deixa só os ícones.
   - Ajuda e configurações › Configurações.
3. **Central de configurações** (como `Ricardo`)
   - Procure "youtube".
   - Em Prazos da Ouvidoria, desligue "Usar os prazos da lei" e os campos aparecem. Mude um valor, clique em Salvar, confira o resumo e confirme.
   - Abra Histórico de alterações: aparece o seu nome, a data e a hora.
   - Mude algo e clique num item do menu: aparece o aviso de alterações não salvas.
4. **Acessos por pessoa** (como `Ricardo` ou `procuradora`)
   - Procure "João" e mude o acesso a um painel.
   - Confira em Áreas e acessos.
5. **Responsável individual** (como `diretora`)
   - No Início, abra a matéria que está na Secretaria e atribua a você.
   - Volte ao Início: a lista mostra "Responsável: …".
   - Entre como `vereadora`: aparece o responsável, sem o botão de atribuir.
6. **Procuradoria** (como `procuradora`)
   - Os contadores levam aos blocos.
   - "Assumir" passa a matéria para "Pareceres em elaboração".
7. **Vereador** (como `presidente`)
   - Os contadores filtram "Minhas matérias".
   - A barra mostra a etapa.
   - Os blocos de sessões, Ordem do Dia, assinaturas e comunicados abrem as telas próprias.
8. **Protocolar documento** (como `diretora`)
   - A janela cabe em 1366 × 768.
   - "Nome de quem trouxe" sugere os nomes já usados.
   - Digite algo e aperte Esc: aparece o aviso.
9. **Ouvidoria e Licitações** (`ouvidora`, `pregoeiro`)
   - Clique nos indicadores do Início: a lista abre com o mesmo número.
10. **Zoom**
    - Com o navegador em 125%, 150% e 200%, nenhuma tela precisa de zoom menor.
11. **Tema Preto**
    - Em Aparência › Escuro, a janela de protocolo e os painéis ficam legíveis.

## O que não dá para testar aqui

- **Envio de e-mail e SMS e entrada com Google:** desligados de propósito, porque não usam chaves da produção.
- **GR Comércio de ponta a ponta:** o caixa usa a Lambda e o DynamoDB da produção, e não existe cópia de teste deles. Na homologação só dá para ver as telas. O plano para um caixa de teste separado está em `ferramentas/restaurante/PUBLICAR-lg-v140.md`.
- **Rural, E-mail e Saúde com contas:** só as telas de entrada e o modelo; as contas desses sistemas não existem na homologação.

## Desligar ou recomeçar

- **Desligar:** `sudo touch /etc/lg-homolog.desligado`. Em até 5 minutos o serviço para e o endereço sai do Caddy.
- **Recomeçar os dados:** `sudo systemctl stop lg-homolog && sudo rm -rf /var/lib/lg-homolog/*`. No próximo ciclo os dados fictícios voltam.
