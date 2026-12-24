# Ambiente de homologação (24/12/2026)

Separado da produção, no mesmo servidor da Amazon. Usa só dados fictícios da Câmara de Vila Esperança.

| | |
|---|---|
| Endereço | https://homolog.grsoftware.com.br/painel/ (o site fictício fica em https://homolog.grsoftware.com.br/) |
| Versão | A faixa marrom no canto da tela mostra o ramo, o commit e a data. Também aparece em `/_homolog/versao` |
| Ramo | `homolog`, a mesma versão do `refino-v4-gr`. O servidor confere o ramo a cada 5 minutos |
| Dados | Banco próprio em `/var/lib/lg-homolog`. Nada da produção é lido nem copiado |
| Proteção | Senha do navegador (usuário `homolog`) e depois o login do sistema |
| Chaves da produção | Nenhuma: sem e-mail, SMS, Google, IA, cópia externa nem monitoramento |

## A senha

A senha foi gerada no próprio servidor e não aparece em nenhum lugar fora dele. Para ver:

1. Abra o Lightsail.
2. Clique em `legislagov-sp-1` e depois em "Conectar usando SSH".
3. Digite `sudo legislagov-homolog-senha`.

A mesma senha vale para a senha do navegador (usuário `homolog`) e para todos os usuários de demonstração.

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
- **GR Central, Rural, E-mail, Saúde e Comércio:** aparecem só as telas de entrada. As contas desses sistemas não existem na homologação, e o login mostra "Usuário ou senha incorretos".

## Desligar ou recomeçar

- **Desligar:** `sudo touch /etc/lg-homolog.desligado`. Em até 5 minutos o serviço para e o endereço sai do Caddy.
- **Recomeçar os dados:** `sudo systemctl stop lg-homolog && sudo rm -rf /var/lib/lg-homolog/*`. No próximo ciclo os dados fictícios voltam.
