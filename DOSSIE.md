# EMOHOUSE — Dossiê consolidado do projeto

> Atualizado em **31/12/2026 (America/Sao_Paulo)** · **Hub 3.58**
> Estado estruturado espelhado em [PROJETO.json](PROJETO.json).
> Sem segredos: senha, PIN, token, chave secreta e endereço de webhook nunca
> entram neste documento nem no JSON.

## 1. O que é

O **EMOHOUSE** é o sistema único da casa de Fábio e Bruna: tudo o que a casa
mais usa na vida real, num só lugar, com login único e escolha de área ao
entrar. É a versão de hoje da homepage que o pai do Fábio fez no GeoCities no
início dos anos 2000 com os sites que mais acessava — agora são as áreas da
vida real da casa.

**Mantra:** qualidade de vida.
**Princípio do Fábio:** qualidade de vida = tempo livre + conforto = liberdade
— tecnologia cuidando do trabalho pesado e essencial para as pessoas ficarem
livres para fazer o que gostam, quando quiserem.

Áreas atuais: **Casa (hub) · Finanças · Estoque · Automações · Mais ·
Calendário do Cabelo da Bruna · Cronograma do Fábio**. O nome da área de
mantimentos segue em dúvida entre **Estoque** e **Mantimentos**, pendendo para
Estoque; no código e na tela ela é Estoque. Cupons ficam só dentro de
Finanças (não em Casa nem em Mais); em Mais, por enquanto, só Vouchers —
na prática, os vouchers moram nas Finanças e o Mais é a porta **+** para
áreas secundárias e futuras.

Chats de trabalho com o Dollinho: **EMOHOUSE** (hub, o todo), **Finanças**,
**Mantimentos**, **Casa Inteligente (Automações)**, além da conversa principal.

## 2. Repositórios e endereços

| O quê | Repositório | Endereço | Papel |
|---|---|---|---|
| Hub unificado | `Fabinhooh/EMOHOUSE` | https://fabinhooh.github.io/EMOHOUSE/ | Sistema atual |
| Estoque (reserva) | `Fabinhooh/Estoque_EMOHOUSE` | https://fabinhooh.github.io/Estoque_EMOHOUSE/ | Origem/reserva, intacto |
| Finanças (reserva) | `Fabinhooh/Soberania-Financeira` | https://fabinhooh.github.io/Soberania-Financeira/ | Origem/reserva, intacto |
| Cabelo (origem) | `Fabinhooh/Calendario-do-Cabelo` | — | Só origem, intacto |
| Cronograma (origem) | `Fabinhooh/Cronograma-do-Fabio` | — | Só origem, intacto |

Nada foi apagado dos repositórios antigos; eles seguem como segurança.
O `dados.json` do Estoque antigo não é publicado no hub.

## 3. Arquitetura

**Multi-arquivo por área** (decisão registrada; não é um arquivo único gigante):

```
index.html                  Casa/hub: login, PIN, escolha de área, widgets
financas/index.html         Finanças
estoque/index.html          Estoque (mantimentos/despensa)
automacoes/index.html       Automações (cômodos/dispositivos/comandos/cenas/rotinas)
mais/index.html             Mais (+) — áreas secundárias/futuras
cabelo/index.html           Calendário do Cabelo da Bruna
cronograma/index.html       Cronograma do Fábio
shared/hub.css              tema/estilo comum das telas do hub
shared/theme.js             tema Claro/Escuro único
shared/session-bridge.js    ponte de sessão e PINs entre hub e áreas
shared/guest-gate.js        portão de acesso direto e modo convidado
sw.js                       service worker único (VERSION 3.39), casca offline
manifest.webmanifest        PWA do hub (standalone, pt-BR)
icon-*.svg                  ícones any/maskable
emohouse-nfce.user.js       script Tampermonkey de cupom NFC-e
schema-supabase-*.sql       SQLs de ativação (cabelo, cronograma, solicitações)
PLANO.md                    plano de evolução por fases
DOSSIE.md / PROJETO.json    este dossiê e o estado estruturado
```

- GitHub Pages serve tudo de um repositório só; o navegador baixa a área aberta.
- Mesma origem (`fabinhooh.github.io`) compartilha `localStorage`; a ponte de
  sessão espelha login e PINs entre hub e áreas, então entrar pelo hub não
  pede login de novo ao abrir uma área no mesmo aparelho.
- **Uma gaveta de dados por área** no mesmo Supabase: nenhuma área sobrescreve
  a outra. Futuramente, o mesmo desenho pode morar no mini servidor de casa,
  mudando o endereço, não o sistema.
- **Segredo fora do frontend, sempre:** endereço de webhook é segredo e nunca
  entra no site público. Comando real só por função protegida ou Home Assistant.
- PWA/offline: `sw.js` único guarda a casca das áreas; **Supabase nunca é
  cacheado**. Exportação JSON/CSV continua como rede de segurança.

## 4. Supabase e dados (sem segredos)

- Mesmo projeto Supabase, mesma casa `EMOHOUSE`, mesmos usuários para todas as
  áreas: Fábio, Bruna e Dollinho (`dollinho@emohouse.local`, senha só no cofre).
  O nome de exibição do projeto apareceu como `Estoque_EMOHOUSE`; renomear para
  EMOHOUSE é seguro e não muda endereço, chave, login nem dados — não há
  confirmação de que já foi renomeado.
- A chave publishable é pública por desenho (vive no app). Senha do banco e
  `service_role` nunca foram compartilhadas e não entram em documento nenhum.
- Gavetas/tabelas:

| Gaveta | Área | Quem vê |
|---|---|---|
| `house_state` | Estoque | membros da casa |
| `finance_state` | Finanças | membros da casa |
| `hair_state` | Cabelo da Bruna | todos os membros (calendário geral da casa) |
| `schedule_state` | Cronograma | só o dono (house_id + user_id) |
| `house_members` | perfil | membros (nome, foto `avatar_data`) |
| `house_invites` | convites de 7 dias | RPCs `create_house_invite`/`redeem_house_invite` |
| `house_access_requests` | solicitações de acesso | membros leem; RPCs de pedir/consultar/decidir |

- **RLS ligada:** só membros da casa leem/escrevem as gavetas da casa; o
  Cronograma é por usuário — cada pessoa tem o seu, ninguém vê o do outro.
- Sincronização por área: Estoque e Finanças sincronizam a base da casa
  (polling + ao focar, offline intacto, indicador de estado); Cabelo sincroniza
  observações/seleções/configuração para todos, com mescla registro a registro;
  Cronograma sincroniza por usuário com mescla, carimbos e lápides (exclusão
  também sincroniza). Automações guardam o cadastro nas tabelas
  `automation_*` (ativação concluída em 2026-12-19, seção 6).
- Foto de cupom é opcional e temporária: o registro é a **chave de acesso de
  44 dígitos** com link de consulta NFC-e do estado emissor.
- SQLs de ativação no repositório: `schema-supabase-cabelo.sql`,
  `schema-supabase-cronograma.sql` e
  `schema-supabase-solicitacoes-acesso.sql`, sem confirmação registrada de que
  foram rodados; enquanto a tabela não existe, a área funciona neste aparelho
  e avisa discretamente que a sincronização ainda não foi ativada. Já o
  `schema-supabase-automacoes.sql` foi rodado pelo Fábio com sucesso em
  2026-12-19 (parte 1 da ativação das Automações).
- Redirect URLs de recuperação de senha: as dos apps antigos foram
  configuradas; adicionar as do hub **sem apagar as antigas** segue sem
  confirmação registrada:

```
https://fabinhooh.github.io/EMOHOUSE/
https://fabinhooh.github.io/EMOHOUSE/index.html
```

## 5. Acesso: login, PIN, convite, convidado e acesso direto

- **Login único** e-mail/senha, sempre disponível como alternativa ao PIN.
  Erro genérico (“usuário não encontrado ou senha incorreta”), sem revelar se
  o e-mail existe. O hub **sempre mostra a escolha de área ao entrar** — nunca
  volta direto à última área usada.
- **PIN próprio por pessoa**, local do aparelho (hash com salt, nunca texto
  puro, não sincroniza): “Quem está acessando?”, trocar de pessoa, “Outro
  usuário”, alterar/remover PIN nos Ajustes. **Memorizar PIN** é interruptor
  explícito que guarda só o nome da pessoa, nunca o PIN; com ele ligado, o
  aparelho entra direto como aquela pessoa. Sair limpa sessão e PINs do
  aparelho, sem apagar dados da casa. **PIN é opcional** (Hub 3.15): na
  primeira vez no aparelho há “Não criar PIN agora” — entra direto com a
  conta, a escolha fica registrada no aparelho (`emohouse_pin_skipped`) e
  não é cobrada de novo; criar depois nos Ajustes limpa a marca, e remover
  o PIN nos Ajustes também passa a entrar sem PIN. No Estoque, “Agora não”
  na oferta de PIN também não insiste mais neste aparelho.
- **Foto/inicial única da casa:** foto quadrada 256×256 reduzida no aparelho
  (original não guardada) ou inicial do nome; nome, foto, senha, PIN e tema
  nos Ajustes ⚙️ do hub.
- **Criar conta com convite:** nome/e-mail/senha/código; resgata o convite e
  entra na casa. Conta logada ainda fora da casa vê “Quase lá: entrar na casa”.
- **Pedir acesso:** nome/e-mail geram solicitação e código de acompanhamento
  mostrado uma vez (no banco fica só o resumo). Membros aprovam/recusam em
  Ajustes → **Pessoas e acesso**; aprovar gera convite de uso único (7 dias),
  resgatado com o código em “Já pedi acesso”. Ninguém entra sem aprovação de
  um membro; a lista de usuários nunca é exposta. Depende do SQL de
  solicitações (seção 4).
- **Acesso direto por link** (`/cronograma/`, `/cabelo/`, etc.): com sessão,
  abre direto e sincroniza; sem sessão, mostra a tela de acesso completa do
  hub (PIN, e-mail/senha, criar conta com convite, pedir acesso, esqueci minha
  senha, outro usuário, entrar como convidado) e depois volta para a área
  pedida; offline com sessão abre local avisando e sincroniza quando a
  internet voltar. Recuperação de senha é pelo hub; o Cronograma não precisa
  de Redirect URL própria.
- **Convidado:** abre só neste aparelho, com faixa permanente “não está
  sincronizando”, dados isolados em chaves `convidado_*` — não vê dados
  sincronizados de outra pessoa e nada sincroniza. Ao entrar de verdade, o
  Cronograma mescla o que foi feito como convidado, sem perder o local.
  Limites do convidado ainda serão definidos (seção 10).
- **Hierarquia definida, ainda não implementada:** Fábio e Bruna são ADMs
  supremos e não podem remover um ao outro; Dollinho é ADM em segundo nível,
  abaixo deles, e não pode remover Fábio nem Bruna; exceção confirmada:
  Fábio e Bruna podem remover o Dollinho. Abaixo vêm moderadores, usuários
  comuns e convidados. Um ADM não remove outro ADM; um moderador não remove
  outro moderador. O procedimento de migração de ADM/Dono ficou só anotado
  para lembrar (seção 10), sem implementar.

## 6. Áreas e estado de cada uma

### Casa (hub) — Hub 3.14

Inicial minimalista só com botões das áreas, busca de áreas, saudação discreta
com foto/nome, Ajustes ⚙️, lua/sol e instalar app. Sempre escolha de área.

- **Grade viva:** segurar e arrastar reordena áreas e widgets com transição
  suave (toque longo no celular, mouse no computador, Alt + setas no teclado);
  ordem lembrada por pessoa neste aparelho e incluída no backup.
- **Favoritos × pin separados:** estrela marca favorita (filtro Todas/Favoritos);
  alfinete fixa no topo. Arrastar desligado durante busca ou filtro Favoritos.
- **Redimensionar tipo widget Android:** segurar e soltar abre moldura com
  bolinhas; tamanhos 1×1, 2×1, 1×2, 2×2 e largura toda ×1/×2, com prévia e
  encaixe na grade; lembrados por pessoa e no backup. Grade com linhas fixas:
  nenhum widget estoura, empurra ou quebra a inicial.
- **Editar Áreas em grade:** cartões iguais aos da inicial; tocar abre edição em
  modal (mostrar/ocultar, nome, descrição, tamanho, Salvar/Cancelar), com
  restaurar padrão. Escolhas por pessoa neste aparelho.
- **Informações importantes** (ex-Casa hoje): **desativado por padrão** para a
  inicial seguir minimalista. Configurável nos Ajustes e no Editar Áreas:
  título/texto, quais informações aparecem (saudação/data, Finanças, Estoque,
  Cabelo, Automações — sem cupons em Casa), rótulo de cada uma, fonte, blocos
  separados ou tudo junto, cada informação podendo ser **widget separado**
  próprio na grade ou unida no card. Resumos somente leitura e aproximados; a
  verdade completa fica em cada área.
- **Modais empilhados:** todo modal abre por cima dos abertos; Esc/X fecha só o
  do topo. Tudo em modal/bottom-sheet com X e Fechar.
- **Instalar app:** botão usa `beforeinstallprompt` quando o navegador oferece;
  sem ele, instruções curtas (menu ⋮ no Android; Compartilhar → Adicionar à
  Tela de Início no iPhone).

### Finanças — linha 1.x (1.4 no hub)

Antigo Soberania Financeira, focado em valores. Inicial enxuta com foco em
registrar; **Detalhes** e **Ferramentas** em cards minimizados separados,
recolhidos por padrão, estado lembrado no aparelho.

- Orçamento por ciclo configurável, entradas do ciclo, compromissos sem dupla
  contagem (despesas fixas + parcelas de cartão/carnê/crediário + pagamentos
  futuros), parcelamento com cada parcela pesando no ciclo em que vence.
- Caixinhas/reserva com meta em R$ ou meses de compromissos e histórico;
  categorias nome+cor; âmbito casa/pessoal (Casa/Fábio/Bruna) sem cobrança.
- Lançamento rápido por texto e voz; fechamento de ciclo com comparativo;
  simulador “posso comprar?”; detector de assinaturas; custo da despensa.
- **Cupons só aqui:** chave NFC-e de 44 dígitos validada com link por UF,
  foto opcional removível mantendo a chave, “Colar cupom inteiro” com
  prévia/reconciliação e destino Só Finanças/Só Estoque/Ambos, chave barrando
  duplicidade, Tampermonkey servindo às duas áreas.
- Vouchers, lembretes, relatórios com filtros completos e exportação do
  recorte, importação CSV de fatura com modelo baixável e prévia, histórico de
  alterações 🕘 (quem fez, quando e o quê).
- Tema Claro/Escuro único do hub (seção 7); as variações azul/verde/preto
  foram aposentadas com migração automática.

### Estoque (mantimentos/despensa) — linha 1.x

Antigo Estoque EMOHOUSE (v3.0–v5.3 de pré-lançamento → 1.0), focado em
itens/categorias/códigos de barras.

- Inventário com semáforo de quantidade, categorias/subcategorias/tags,
  filtros recolhidos, busca grande, resumo da casa em uma linha tocável.
- Três portas de cupom: **Manual**, **Automatizado** (colar do Tampermonkey ou
  lançamento por conversa com o Dollinho) e **Rapidamente** (sem nota, com
  ditado por voz). Segundos no horário, categoria por item na criação,
  associação por código de barras (código manda mais que o nome).
- Visualização rápida somente leitura (olhinho no topo) com pesquisa, filtros
  combináveis recolhidos e modo mercado; tocar no produto mostra as notas em
  que ele aparece, com gráfico de preço; selecionar e compartilhar a lista do
  que tem; lista de compras formatada para WhatsApp.
- Preço sob vigilância, validade opcional de verdade (padrão ignorar, pergunta
  única ao lançar, preferência nunca/perguntar/só perecíveis), desfazer com
  toast, busca por voz, Resumo do mês — comportamentos opinativos com
  interruptor em Configurações → Casa inteligente.
- Login de verdade como única entrada (login local só no modo “Estou sem
  internet”), convites, mescla no primeiro login, medidor de armazenamento,
  recuperação de senha, foto de perfil única da casa, cupons integrados com
  Finanças (destino e “Enviar despesa para Finanças” com selo).

### Automações — completa (fases 1+2+3), cofre ativado

Hub 3.21 construiu a área inteira no desenho aprovado por Fábio: cômodos,
dispositivos (em quantos cômodos quiser), comandos GET/POST (quantos
quiser, botão +), ícones escolhíveis para cômodo/dispositivo/comando/cena/
rotina, exibição Dispositivos/Cômodos/Comandos em grade reordenável,
favoritos, tudo editável/excluível com confirmação. **Cenas** executam
sequência com intervalo, progresso, cancelar e relatório X de Y.
**Rotinas** agendam comando/cena (única, dias da semana, a cada X,
período de-até, tantas vezes) para executar no servidor. **Histórico**
registra quem/o quê/data-hora com segundos/sucesso/origem; card mostra
último estado conhecido com aviso de que vale só para acionamentos via
EMOHOUSE. Exportação JSON sem segredos; importação cria cópias sem webhook.

**Cofre no servidor (Opção 1):** webhook nunca vive no site nem volta ao
navegador depois de cadastrado. `schema-supabase-automacoes.sql` cria as
tabelas `automation_*` com RLS de membros e a tabela de segredos sem
leitura do cliente (só `service_role`); a Edge Function
`supabase/functions/emohouse-automacoes/index.ts` confere login + membro
da casa, guarda/executa/testa comandos e dispara rotinas vencidas
(cron de 1 em 1 minuto com segredo próprio). Passo a passo em
`AUTOMACOES-ATIVACAO.md`. **Ativação concluída em 2026-12-19**, parte por
parte com o Fábio: parte 1, SQL rodado com sucesso; parte 2, Edge Function
`emohouse-automacoes` publicada via GitHub Actions (execução verde às
09:11; colar o `index.ts` no editor do Supabase travava o painel, e o
workflow foi criado pelo Fábio porque o app do Dollinho não tem permissão
para criar arquivos de automação); parte 3, segredo do relógio
`EMOHOUSE_CRON_SECRET` salvo nos Secrets do Supabase e guardado no Google
Passwords do Fábio (Bitwarden adiado por decisão dele, testar outra hora);
parte 4, Cron de 1 em 1 minuto salvo e ativo (timeout máximo do painel:
5000 ms). As cópias dos arquivos com o segredo do lado do Dollinho foram
apagadas sem leitura. **Fase 1 provada no aparelho em 2026-12-19**:
Ligar/Desligar ar pela tela apitou e rotina por horário apitou com o app
fechado. Pelo chat, o Dollinho segue comandando o ar da cozinha/sala via
SEQUEmatic.

**Fase 2 (Hub 3.25):** dispositivo com papel acionador, exibidor ou
ambos; leituras de temperatura (ºC), umidade (%), luminosidade (lux) e
estado, com último valor conhecido manual, data/hora e aviso de leitura
velha/offline no cartão (sensor contando sozinho é a fase 4). Na Hub 3.31 a página
virou uma-mão: topo só de leitura (título, status, usuário e resumo),
ações da primeira tela da metade para baixo, dock inferior fixa
Casa/Cenas/Voz/Rotinas/Mais com microfone em destaque no centro,
**Comandos Favoritos** na Casa, Cômodos/Comandos em Mais › Organizar,
adicionar contextual flutuante acima da dock, estrela/ferramentas na
parte inferior dos cartões e folhas ancoradas embaixo com rodapé de ação
alcançável. O retorno da voz aparece num painel temporário acima da dock. Reconhecimento pt-BR do
navegador, casa o nome falado com comando/cena, só executa com
correspondência única e razoável, ambíguo mostra opções sem executar,
histórico com origem “voz”, sem gravar nem enviar áudio por nós. Papel/leituras sincronizam
pelas colunas novas de `schema-supabase-automacoes-fase2.sql`
(idempotente, rodar uma vez no SQL Editor); antes dele o app guarda
papel/leituras no aparelho, avisa na tela e sobe sozinho depois.

**Plano unido das Automações, aprovado pelo Fábio em 2026-12-19 às 10:36**
(nesta ordem, parte por parte):

- **Fase 1 — provar o que existe: feita** (2026-12-19, apito pela tela e
  por rotina).
- **Fase 2 — dispositivo com papel duplo + microfone: feita na Hub 3.25**
  e provada no aparelho (SQL da fase 2 rodado; voz apitou).
- **Fase 3 — controle total dos dados: feita na Hub 3.26** (SQL da fase 3
  rodado por Fábio em 2026-12-19; pendente o teste do backup no aparelho): 5) histórico de alterações de
  cadastro em aba própria (quem criou/editou/apagou/duplicou/importou/
  zerou cômodo, dispositivo, comando, cena e rotina, com data e hora com
  segundos; endereço secreto nunca aparece, só “endereço atualizado”;
  tabela `automation_change_history` via
  `schema-supabase-automacoes-fase3.sql` idempotente — antes dele as
  alterações ficam no aparelho, com aviso, e sobem depois); 6) zerar
  dados no padrão Finanças/Estoque (checkbox por categoria desmarcado,
  Selecionar tudo/Desmarcar tudo, data de–até em dd/mm/aaaa, digitar
  ZERAR, confirmação final com categorias/contagens/período ou aviso de
  TODO o tempo, dependências na prévia; apagar comando apaga o segredo
  pelo cofre; apaga no servidor, sem ressurreição); 7) backup JSON
  completo (cômodos, dispositivos com papel/leituras, comandos, cenas,
  rotinas, históricos e configurações) exportar/importar com prévia,
  juntar ou substituir e aviso de duplicados — endereço fora da
  exportação comum; na protegida por senha, a Edge Function cifra os
  webhooks no servidor (PBKDF2-SHA256 + AES-GCM, senha só na requisição
  autenticada de membro, nunca guardada/logada) e devolve só o bloco
  cifrado, e na importação abre lá dentro e grava direto no cofre: o
  endereço nunca volta em texto ao navegador.
- **Fase 4 — gatilhos + clima no Hub: implementada na Hub 3.28**
  (2026-12-19; SQL `schema-supabase-automacoes-fase4.sql` rodado pelo
  Fábio e clima no Hub configurado/testado por ele no mesmo dia): gatilho de clima nas Rotinas (cidade
  por busca ou nome+coordenadas, padrão Palhoça/SC; Open-Meteo e wttr.in
  sem chave, OpenWeather/WeatherAPI com chave do Fábio só no cofre,
  site personalizado HTTPS + caminhos JSON com SSRF igual aos webhooks;
  temperatura/umidade/chuva mm/probabilidade acima/abaixo, folga,
  intervalo mínimo, confirmação em leituras seguidas, janela opcional;
  avaliação no servidor com cache de clima de 12 min; histórico com
  gatilho/cidade/provedor/valor; última leitura com fonte/hora e
  previsão 24h/dias em Mais › Configurações); sensor Tuya como exibidor+gatilho
  **só via SEQUEmatic por enquanto** (ingestão segura na Edge Function
  com chave própria por sensor mostrada uma vez, servidor guarda só o
  hash; polling de variável/endereço HTTPS como alternativa; leitura
  manual continua; exemplo do sono 20:00–08:00 editável); clima no Hub
  por pessoa (junto do widget de data sem poluir + até 3 widgets de
  clima arrastáveis/redimensionáveis, cidade ou localização atual com
  permissão e sem histórico, provedor e métricas escolhidos, tocar abre
  próximas 24h e próximos dias, fonte citada, cache de 15 min).
  **Sensor Tuya/termostato via SEQUEmatic: pendência futura**, decisão
  do Fábio em 2026-12-19 às 13:32 — configurar a ponte exige várias
  coisas, então fica para ele resolver quando der vontade; o código já
  publicado permanece, sem remoção. **API Tuya/Smart Life, Alexa e
  Home Assistant não foram implementados: cada um só entra quando o
  Fábio pedir explicitamente.**
  WeatherKit é o preferido, mas sem conta paga de desenvolvedor Apple
  não há acesso direto prometido; fica como possibilidade futura.
  Limitação registrada: não foi confirmado que o SEQUEmatic entregue o
  número exato da temperatura ao webhook em todas as contas; sem
  variável/parâmetro com o valor, o caminho é sequência periódica +
  condição por limiar/faixa (guia em AUTOMACOES-ATIVACAO.md).

### Mais (+)

Porta para áreas secundárias e futuras. Vouchers moram só nas Finanças.
Próximas áreas a pensar, anotadas para outro momento e parte por parte:
Lembretes, Listas, rastreio de pedidos, Investimentos, sites/favoritos e
salvos, pesquisa de preço em supermercados, cofre de documentos,
saúde/manutenção da casa, Jogos de Fábio (SongGuess, MarketGuessr), Homepage
de Fábio, Projetos de Fábio e Sobre (linha do tempo do EMOHOUSE).

### Calendário do Cabelo da Bruna — integrado

Origem `Fabinhooh/Calendario-do-Cabelo` (intacto). Lavagem a cada 4 dias a
partir da âncora 04/10/2025 (intervalo e referência configuráveis, com
restaurar padrão), próxima lavagem em destaque e diferenciada de hoje.

- Ano atual por padrão, com busca “Digite o Ano” e rodinha de loading de
  **1 segundo** no centro ao trocar de ano; meses/dias passados com opacidade
  reduzida dia a dia.
- Seleção de data específica (e por mês) com marcação destacada; barra com
  Copiar/Compartilhar/Apagar seleção numa fileira; observação em botão
  flutuante e modal transparente, sob demanda, sem aplicar a período.
- Calendário geral da casa: observações, seleções e configuração são de todos
  os usuários e sincronizam na gaveta `hair_state` (depende do SQL, seção 4);
  importar/exportar JSON das observações e do Cabelo completo, com prévia,
  mesclar/substituir e desfazer. Relatório por período com CSV (BOM) e PDF
  pela impressão do navegador.
- Seta flutuante de ir ao mês atual funciona nos três modos (calendário,
  lista e tabela), rolando para a âncora do mês no modo visível (Hub 3.16).

### Cronograma do Fábio — integrado (Hub 3.9–3.13)

Origem `Fabinhooh/Cronograma-do-Fabio` (intacto). Mesma lógica dele: rotina
base a cada 4 dias do marco 13/02/2026, checklist de 3 estados com notas,
tarefas extras, diário/lembretes, relatório CSV, modos lista/calendário.

- Estética EMOHOUSE, tema do hub, botão Hub, usuário logado discreto, sem
  diálogos nativos, texto do usuário escapado.
- **Sincronização automática por usuário** na gaveta `schedule_state` (depende
  do SQL, seção 4), com mescla registro a registro, carimbos e lápides.
- **JSON local mantido:** mesmas chaves `fabio_*`, exportar no formato de
  sempre, importar com prévia e Mesclar/Substituir tudo/Cancelar, com Desfazer
  importação. Backup completo do hub inclui a gaveta do usuário e as chaves
  locais, com prévia e escolha na restauração.
- Acesso direto completo com convidado isolado e mescla ao entrar de verdade
  (seção 5); setinha para a data atual; abre sempre no ano/mês atuais, vira
  sozinho na virada do ano respeitando ano digitado; rodinha de 1 segundo ao
  digitar o ano, igual ao Cabelo.
- Aprimorar o Cronograma futuramente, com as sugestões do Fábio.

## 7. Estética e tema

Identidade única em todas as áreas: gradiente índigo/creme
(`#eef2ff → #f7f5ff → #faf9fc`), cartões brancos arredondados, índigo
`#4f46e5` principal, fonte arredondada do sistema (sem fonte externa, offline
intacto), botões/campos arredondados, alvos de toque de 44px, modais
bottom-sheet no celular, ícones SVG consistentes sem emoji como ícone de
interface. Visual doméstico minimalista de app móvel — nada de cara de gestão
empresarial. Regra de tela inicial: foco na ação principal, detalhes e
ferramentas recolhidos, mínimo de informação até a pessoa pedir mais.

**Tema único Claro/Escuro**, escolhido nas Configurações do perfil do hub e
valendo para todas as áreas, inclusive Finanças. **Claro por padrão** antes da
primeira seleção; só muda quando a pessoa escolher. Escolha lembrada no
aparelho e espelhada nas chaves históricas sempre com o mesmo valor; lua/sol é
atalho da mesma escolha. Escuro legível em cartões, botões, navegação, modais
e campos. Migração: azul/verde/claro → Claro; escuro/preto → Escuro.

**Regra permanente:** nunca entregar controle sem estilo ou quadrado branco
cru. Todo controle novo nasce no padrão visual EMOHOUSE, conferido nos temas
claro e escuro antes de publicar; HTML e CSS novos sobem juntos, com quebra
de cache, para o aparelho nunca receber um sem o outro.

## 8. Backup, PWA e script Tampermonkey

- **Backup completo (JSON):** Ajustes ⚙️ → Backup completo baixa
  `emohouse-backup-AAAA-MM-DD.json` com formato/versão, data, casa, gavetas
  (`house_state`, `finance_state`, `hair_state`, `schedule_state` do usuário)
  e configurações do aparelho (tema, ordem/tamanhos/favoritos/pin das áreas,
  Informações importantes, pessoa memorizada, Cabelo, Cronograma, Automações).
  **Nunca** senha, PIN, token ou segredo. Restaurar mostra prévia, escolha por
  área, confirmação do que substitui e baixa cópia de segurança do estado
  atual antes; arquivo inválido não altera nada. O arquivo contém dados da
  casa: guardar com cuidado.
- **PWA/offline:** manifest standalone pt-BR, ícones SVG any/maskable,
  `sw.js` único (VERSION 3.14) com casca das áreas em cache e Supabase nunca
  cacheado. Instalar pelo botão do hub ou pelo menu do navegador; no iPhone,
  Safari → Compartilhar → Adicionar à Tela de Início.
- **Tampermonkey** (`emohouse-nfce.user.js`, Lemur Browser): na página de
  consulta da NFC-e já aberta e verificada pela pessoa, o botão
  “🏠 Copiar cupom EMOHOUSE” lê a página, monta o bloco do “Colar cupom
  inteiro” (cabeçalho `chave=valor` + linhas
  `nome;código;qtd;preço;categoria;unidade`) e copia para colar em Finanças ou
  Estoque. Só lê a página aberta: não resolve captcha, não envia nada. Testado
  com páginas simuladas; a primeira nota real é o teste final. Limitação
  relatada pelo Fábio em 2026-12-23: a leitura falha em alguns tipos de
  página de consulta; o conserto (desenho híbrido já aprovado para então) é
  só lembrete — **não iniciar sem ele pedir**.

## 9. Rotinas agendadas do Dollinho

Silêncio significa que está tudo em ordem; alerta não se repete sem mudança.

| Rotina | Quando | O quê |
|---|---|---|
| Pulso anti-pausa + backup do Estoque | segundas de manhã | Entra como membro, confirma sincronização (base não dorme), guarda backup JSON mantendo os 8 recentes |
| Alertas do Estoque | diário de manhã | Validade ≤7 dias ou estoque crítico, sem repetir o mesmo alerta |
| Alertas das Finanças | diário de manhã | Vencimentos próximos, vouchers vencendo, orçamento em atenção |
| Relatório mensal da casa | **dia 13 de manhã** | História do ciclo fechado no chat, respeitando os interruptores (inclusive ignorar validade) |
| Dossiê vivo + backup completo | segundas de manhã | Atualizar dossiê e gerar backup novo, em silêncio se der certo |

O relatório mensal era dia 1 e foi trocado pelo Fábio para **dia 13**; vale o
dia 13. Dollinho lança cupons/itens por conversa como membro da casa, com tudo
registrado no nome dele nos logs.

**Modo quieto pré-inauguração** (conferido em 2026-12-23): o uso real do
Estoque/Finanças só começa depois de **13/01/2027** e, até lá, os alertas
diários de Estoque e Finanças **não abrem os apps, não fazem login nem
avisam** — voltam ao normal a partir de **14/01/2027**. O relatório mensal
de 13/01/2027 é pulado em silêncio e o mensal retoma em fevereiro/2027.
Backup/pulso e dossiê das segundas seguem normalmente. Silêncio dos alertas
nesse período é base ainda vazia, não despensa cheia; não cobrar
inauguração nem uso antes da data.

## 10. Decisões registradas, pendências e futuro

### Decisões do Fábio

- Um projeto por vez, por partes, com teste e aprovação; nada de pendência vaga.
- Hub sempre mostra a escolha de área; login único + PIN por pessoa + foto única.
- Cupons só em Finanças; foto de cupom opcional/temporária, chave de 44 dígitos
  é o registro; sem OCR como caminho principal (Dollinho lança por conversa e
  script no navegador dele).
- Supabase agora (código aberto, migrável), mini servidor caseiro depois;
  exportação JSON/CSV sempre como rede de segurança, sem aprisionamento.
- Validade opcional: padrão ignorar, pergunta única, preferência da casa.
- Sensor/termostato: decisão do Fábio em 2026-12-19 (11:42) — **só
  SEQUEmatic por enquanto**; e às 13:32 do mesmo dia ele adiou a
  configuração do sensor Tuya/termostato via SEQUEmatic como pendência
  futura, para resolver quando der vontade. API Tuya/Smart Life, Alexa
  e Home Assistant só quando ele pedir explicitamente, cada um; nenhum
  dos três foi implementado na fase 4 (Hub 3.28).
- Ordem combinada cumprida: Cabelo da Bruna → Cronograma do Fábio → organizar
  a Casa; Automações e próximos webhooks para outro momento.
- Primeiro resolver o que estava pendente, depois hierarquia/permissões —
  naquele momento era só conversa, nada para implementar ainda.
- Observação do Fábio em 2026-12-19 (13:37), só para lembrar: mais áreas
  serão adicionadas mais para frente, mas as principais prioridades eram
  as já realizadas. No máximo, antes de partir para novas áreas, ele
  pedirá melhorias na interface geral do Hub e nos widgets, menu de
  configurações separado por categorias podendo selecionar já a categoria
  que quer e abrir ela — também nas Configurações das Automações — e
  reposicionar certos itens na área inicial das Automações. Futuro condicionado ao pedido dele — configurações por categorias
  implementadas na Hub 3.67 a pedido dele em 2027-01-01.

### Pendências sem confirmação ou anotadas

- Fase 4 (Hub 3.28): clima/gatilho de clima e clima no Hub entregues,
  SQL rodado e clima no Hub testado pelo Fábio em 2026-12-19. Sensor
  Tuya/termostato via SEQUEmatic fica como pendência futura, para ele
  resolver quando der vontade (decisão dele às 13:32); código publicado
  mantido.

- Rodar os SQLs de ativação, se ainda não rodados: `schema-supabase-cabelo.sql`,
  `schema-supabase-cronograma.sql`, `schema-supabase-solicitacoes-acesso.sql`.
- Adicionar as Redirect URLs do hub no Supabase, sem apagar as antigas.
- Teste real nos aparelhos do Fábio e da Bruna (login/PIN, sincronização,
  arrastar/redimensionar, instalação PWA, primeira nota real no Tampermonkey).
- Definir limites da conta de convidado, controles de administrador e
  permissões por papel (editar/alterar/adicionar/deletar), com a hierarquia da
  seção 5. Remover membro ainda não tem caminho seguro implementado.
- Migração de ADM/Dono só anotada para lembrar: só um ADM supremo inicia a
  transferência do próprio posto, o outro supremo aprova, Dollinho não inicia
  nem aprova sozinho (só executa após aprovação), conta conhecida, confirmação
  forte com senha/PIN e nome do recebedor, prazo de segurança com avisos e
  cancelamento, promover e testar o novo supremo antes de rebaixar quem
  transferiu (nunca zero ADM supremo), registro permanente no histórico.

### Futuro (PLANO.md, parte por parte)

- Plano unido das Automações (aprovado em 2026-12-19, detalhe na seção 6):
  provar ar pela tela e rotina por horário; dispositivo acionador/exibidor
  com última leitura; histórico de alterações, zerar no padrão das outras
  áreas e backup JSON completo (exportação comum sem segredos e opção
  protegida por senha); gatilhos de clima da cidade e por leitura de
  sensor, com Alexa/SEQUEmatic/Tuya/ESP32/Home Assistant como pontes.
- Aprimorar o Cronograma com as sugestões dele; organizar a página inicial com
  todas as áreas futuras (seção 6, Mais).
- Lembrança do Fábio (2026-12-19, 13:37): novas áreas mais para frente, com
  as principais prioridades já realizadas; antes delas, no máximo, ele pode
  pedir melhorias na interface geral do Hub, nos widgets, menu de
  configurações por categorias com abertura direta na categoria escolhida
  (Hub e Automações — feito na Hub 3.67) e reposicionamento de itens na
  área inicial das Automações.
- Mini servidor caseiro com Home Assistant como cérebro local; ESP32, ZigBee,
  Wi-Fi onde precisa de banda, rede cabeada na infraestrutura fixa. Nomes do
  Fábio (2026-12-26, só conversa/plano/memória): **EMOHOUSE Offline** (sem
  internet) e **EMOHOUSE Online** (com internet) para os dois estados da
  casa nesse desenho de autonomia; nada comprar/instalar/adiantar sem ele
  mandar.
- Migrar o Supabase para dentro de casa no mesmo desenho, backups locais e,
  mais adiante, IA local com os dados ficando em casa.

## 11. Regras permanentes de continuidade

1. Uma coisa de cada vez, por partes, com teste e aprovação do Fábio.
2. Nada de pendência vaga: passo de painel descrito clique a clique.
3. Dados da casa são da casa: exportação sempre disponível, sem aprisionamento.
4. Segredo nunca no frontend, no chat, no dossiê, no JSON nem no backup.
5. Cada área nova nasce com gaveta própria, interruptores para comportamento
   opinativo e entrada no plano.
6. Nunca controle cru/branco: padrão visual EMOHOUSE nos dois temas, HTML e CSS
   juntos com quebra de cache.
7. Modal novo abre pela pilha (por cima dos abertos); Esc/X fecha só o topo.
8. Atualizar este dossiê e o PROJETO.json a cada entrega grande e
   periodicamente, junto do backup completo.

## 12. Histórico condensado de versões

- **Estoque (pré-lançamento v3.0→v5.3):** v3.0 cadastro rápido, cupons,
  movimentações, ciclo de orçamento e validade; v3.1 offline/PWA; v3.2
  sincronização Supabase; v3.3 PIN por pessoa; v3.3.1 recuperação de senha;
  v3.3.2 modais padronizados; v3.4 chave de acesso inteligente; v3.5 código de
  barras; v3.6 segundos, categoria no cupom e Colar cupom inteiro; v3.7
  limpeza + visual doméstico; v3.8 Visualização rápida; v3.9 notas do produto
  e selecionar/compartilhar; v3.9.1 filtros recolhidos; v3.9.2 modais
  empilhados; v4.0 tela enxuta com três portas de cupom e modo mercado; v5.0
  preço sob vigilância, validade opcional, desfazer, voz, Resumo do mês,
  WhatsApp e PWA; v5.1 refinamentos por prints; v5.2 login de verdade,
  convites e mescla; v5.3 foto única e cupons integrados com Finanças.
  Renumerado para **Estoque 1.0** na unificação.
- **Finanças (pré-lançamento v1.1→v1.4):** v1.1 fundação segura/acessível,
  desfazer, PWA, chave NFC-e; v1.2 mesmo login/sincronização/PIN; v1.3 login de
  verdade, convites e mescla; v1.4 foto única e cupons integrados. Parte 4
  completa virou **Finanças 1.0**; 1.1 inicial enxuta e histórico; 1.2 estética
  única; 1.3 Detalhes/Ferramentas separados; 1.4 tema Claro/Escuro único.
- **Hub EMOHOUSE:** 1.0 unificação das áreas; Cabelo integrado; 1.5 acesso e
  inicial minimalista; 1.9 convite e solicitação de acesso; 2.0 correção
  visual; 2.1 arrastar áreas e Casa hoje configurável; 2.2 observação sob
  demanda; 2.5 Editar Áreas; 2.8 seleção do Cabelo; 2.9 tema único
  Claro/Escuro; 3.0 Editar Áreas em grade; 3.3 favoritos × pin e Informações
  importantes; 3.4 nunca controle cru; 3.5 widget arrastável/redimensionável;
  3.6 rodinha do Cabelo em 1s; 3.7 arrasto restaurado e redimensionar tipo
  Android; 3.8 widgets separados e comportados; 3.9 Cronograma integrado;
  3.10 acesso direto ao Cronograma; 3.11 acesso completo e convidado nas áreas
  diretas; 3.12 Cronograma acompanha o ano; **3.13 rodinha de 1s ao digitar o
  ano no Cronograma** (atual).

## 13. Registro de atualizações — espaço para acréscimos futuros

Este dossiê foi reescrito de forma consolidada para crescer sem virar pilha de
remendos. As seções 1–12 descrevem **o estado atual** e devem ser corrigidas
no lugar quando algo mudar. Esta seção final é o **registro cronológico** dos
acréscimos a partir da reescrita.

**Como acrescentar (toda entrega grande ou mudança de decisão):**

1. Corrija as seções afetadas (1–12) para refletirem o estado novo — não deixe
   o texto antigo contradizendo o novo.
2. Acrescente uma entrada aqui embaixo, da mais nova para a mais antiga, no
   formato: `AAAA-MM-DD · versão · o que mudou (1–3 linhas) · pendências que
   nasceram ou morreram`.
3. Atualize o **PROJETO.json** junto: `atualizadoEm`, versão da área/hub,
   `areas`, `decisoes`, `pendencias`, `futuro` e uma entrada em `historico`
   espelhando a daqui. Os arrays são extensíveis: item novo entra no fim do
   array, sem renomear chaves existentes.
4. Publique DOSSIE.md e PROJETO.json juntos e confirme a leitura de volta.
5. Nunca registrar segredo (senha, PIN, token, webhook) em nenhum dos dois.

### Entradas

- **2026-12-19 · Hub 3.21 (ativação + plano) · Cofre das Automações
  ativado e plano unido aprovado.** Ativação concluída parte por parte com
  o Fábio: SQL rodado com sucesso; Edge Function `emohouse-automacoes`
  publicada via GitHub Actions (verde às 09:11); segredo do relógio salvo
  nos Secrets do Supabase e no Google Passwords dele (Bitwarden adiado);
  Cron de 1 em 1 minuto ativo (timeout máximo do painel 5000 ms). Cópias
  dos arquivos do segredo do lado do Dollinho apagadas sem leitura. Às
  10:36 o Fábio aprovou o plano unido das Automações em 4 fases (detalhe na
  seção 6): provar ar pela tela e rotina por horário; dispositivo
  acionador/exibidor; histórico de alterações, zerar e backup JSON
  completo; gatilhos de clima e por leitura de sensor. Pendência imediata:
  teste real do ar pela tela. Sem mudança no app: `sw.js` segue 3.21.

- **2026-12-19 · Hub 3.21 (bastidor) · Deploy da Edge Function pelo
  GitHub.** Colar o `index.ts` (~51 KB) no editor do Supabase travava o
  painel do Fábio; a publicação virou automática via GitHub Actions
  (`.github/workflows/deploy-automacoes.yml`, manual ou push tocando
  `supabase/functions/**`, token só no segredo `SUPABASE_ACCESS_TOKEN` do
  repositório) + `supabase/config.toml` com `verify_jwt = false`.
  `AUTOMACOES-ATIVACAO.md` passo 2 reescrito (colar/CLI viraram
  alternativas). Sem mudança no app: `sw.js` segue 3.21. Parte 1 da
  ativação (SQL) já rodada pelo Fábio com sucesso; pendência: ele gerar
  o token, salvar o segredo e rodar o workflow, depois passos 3–5.

- **2026-12-19 · Hub 3.21 · Automações completas (fases 1+2+3).**
  Cômodos/dispositivos/comandos GET-POST com ícones escolhíveis, grade
  Dispositivos/Cômodos/Comandos, favoritos, tudo editável; Cenas em
  sequência com intervalo/progresso/cancelar/relatório; Rotinas no
  servidor; histórico com segundos; último estado conhecido com aviso;
  exportação sem segredos. Cofre no servidor: SQL `automation_*` +
  Edge Function `emohouse-automacoes` + `AUTOMACOES-ATIVACAO.md`.
  Pendência: Fábio ativar no Supabase; até lá, modo local com banner.
  `sw.js` VERSION 3.21.

- **2026-12-19 · Hub 3.20 · X único no comprovante + editar/deletar no
  Diário e Lembretes.** Finanças: removidos os X próprios duplicados de
  mod-detail (comprovante), mod-fixed e mod-day-details — fica só o X
  genérico padrão; injetor não injeta se já houver X próprio
  (data-modal-x). Cronograma, modal Diário e Lembretes: Histórico de
  Tarefas ganhou lápis (editar data/tarefa/status/texto inline, mover sem
  duplicar, colisão bloqueia sem alterar) e lixeira (confirmação no padrão
  do app, sem diálogo nativo, lápide na sincronização); Lembretes Avulsos
  ganhou lápis para editar inline preservando id/data/ordem. `sw.js`
  VERSION 3.20.

- **2026-12-19 · Hub 3.19 · Rodada dos 9 prints novos.** Foto de perfil
  sempre visível quando existe e sempre por último no canto superior direito
  em todas as áreas (corrigida a corrida do avatar vazio: Estoque não
  renderizava o avatar ao abrir e só lia a foto ao abrir Configurações;
  Finanças não redesenhava o topo ao chegarem os membros; áreas de chip
  buscam a própria foto ao abrir). Botão voltar ao Hub padronizado (fundo
  roxo, casinha + Hub) em Cabelo, Cronograma, Automações e Mais. Nome ao
  lado do Hub no Estoque só "Estoque", sem corte. Baixar/imprimir
  comprovante nas Finanças gera somente o comprovante (área de impressão
  exclusiva), nunca a tela inicial. Formas de pagamento: Crediário (Carnê)
  nas padrão, CRUD nos ajustes e "criar nova" no seletor, persistidas na
  gaveta das Finanças, parcelas reaproveitadas do cartão. Zerar nas Finanças
  e no Estoque com checkboxes por categoria desmarcados por padrão +
  Selecionar tudo, aviso se nada selecionado e confirmação final com
  categorias/contagens e período (ou "data não preenchida: apagará de TODO
  o tempo"), mantendo área, período de-até e tombstones. `sw.js` VERSION
  3.19.

- **2026-12-19 · Hub 3.18 · Foto por último no topo das Finanças.** A pedido
  do Fábio, a ordem do topo ficou Hub · nome · tema · relógio · engrenagem
  · foto de perfil (foto depois da engrenagem). Só a ordem dos elementos;
  comportamento inalterado. `sw.js` VERSION 3.18.

- **2026-12-19 · Hub 3.17 · Rodada dos 9 prints (Finanças + Estoque).**
  Finanças: navbar de Relatórios sempre visível e ações em grade sem corte;
  sol/lua de tema e engrenagem ao lado do relógio no topo; Hub em cima à
  esquerda e foto de perfil à direita, topo padronizado. Estoque: trocar
  usuário sem transparência; Modo mercado removido (redundante com filtros da
  Visualização rápida e lista de compras). Nos dois: zerar dados incluindo
  cupons respeitando a área (zerar uma área não apaga a outra; tombstones
  impedem ressurreição e relançamento manual volta a exibir), com filtro de
  data de-até e confirmação digitando ZERAR; botão Copiar Script
  Tampermonkey no cupom automatizado; datas dd/mm/aaaa. `sw.js` VERSION 3.17.

- **2026-12-19 · Hub 3.16 · Setinha do Cabelo corrigida.** A seta de ir ao
  mês atual agora funciona também nos modos lista e tabela (âncoras próprias
  por modo e rolagem para o modo visível). Pendência da seta encerrada.
  `sw.js` VERSION 3.16.

- **2026-12-19 · Hub 3.15 · PIN opcional de verdade.** Botão “Não criar
  PIN agora” na primeira vez no hub: entra direto, não insiste nas próximas
  aberturas e dá para criar depois nos Ajustes. Auditoria das áreas:
  Finanças já tinha “Agora não” sem insistir; Estoque passou a registrar o
  “Agora não” e não cobrar de novo; Cabelo/Cronograma/guest-gate não
  obrigam PIN. `sw.js` VERSION 3.15.

- **2026-12-19 · Hub 3.14 · Olhinho de mostrar/ocultar senha no hub.**
  Todos os campos de senha do hub (login, definir nova senha na recuperação,
  alterar senha nos Ajustes e criar conta com convite) ganharam o botão olho
  que alterna entre senha oculta e visível, com `aria-label`/`aria-pressed`.
  Campos de PIN não foram alterados. `sw.js` VERSION 3.14 para o PWA atualizar.

- **2026-12-19 · Hub 3.13 · Dossiê reescrito consolidado + PROJETO.json
  criado.** O dossiê deixou de ser pilha de acréscimos e passou a descrever o
  estado atual em seções fixas, com esta seção final para registros futuros.
  O JSON espelha o dossiê em estrutura extensível. Nenhum arquivo do app foi
  alterado nesta entrega. Pendências registradas na seção 10 seguem valendo.
- **2026-12-19 — Hub 3.22:** correção do modo local indevido nas Automações. Com o cofre ativo e vazio e cadastro neste aparelho, a tela prendia em modo local esperando envio manual e o campo Webhook ficava desabilitado. Agora o cadastro sobe sozinho ao detectar o cofre, há botão “Verificar cofre de novo”, detalhe do erro no aviso, reverificação ao voltar para a tela e ação `health` na Edge Function.
- **2026-12-19 — pedido do Fábio (10:46), a fazer:** microfone nas Automações — ícone de microfone que, ao falar o nome do comando, executa o comando. Etapa do plano unido após provar o básico (fase 2), ainda não implementado.
- **2026-12-19 — Hub 3.23:** correção de desencontro de schema nas Automações. A tela pedia `automation_scenes.sort`, coluna que não existe no schema aplicado (cenas e rotinas não têm `sort`), e caía em modo local com o erro no aviso. Leitura de cenas/rotinas agora ordena por `created_at`; gravações passam por lista branca de colunas do schema (`SERVER_COLUMNS`), então campo só local nunca vai ao servidor; intervalo de cena alinhado ao limite do banco (600 s). Sem SQL novo.
- **2026-12-19 — Hub 3.24:** correção da falha ao salvar comando com webhook ("Falha ao acessar o banco de dados" ao clicar Salvar). Causa provável: projeto com chaves novas do Supabase (`sb_secret_`, que não é JWT) e a Edge Function mandando a chave de serviço também em `Authorization: Bearer`, que a plataforma recusa. A função agora lê `SUPABASE_SECRET_KEYS`/`SUPABASE_PUBLISHABLE_KEYS` (JSON) com fallback para as chaves antigas, manda chave nova só no `apikey`, confere o vínculo com o JWT do próprio usuário, upsert do segredo com `on_conflict=command_id` e erro do banco com código/mensagem. Na tela: PATCH que não acha a linha insere (e POST duplicado atualiza), corrigido `kind` indefinido ao salvar passos de cena, migração/importação com lista branca de colunas e erro com código. Sem SQL novo.
- **2026-12-19 — Hub 3.25 (fase 2 do plano unido):** fase 1 provada no aparelho (Ligar/Desligar ar pela tela e rotina por horário apitaram). Dispositivo acionador/exibidor/ambos com leituras temperatura ºC, umidade %, luminosidade lux e estado, último valor manual com data/hora e aviso de leitura velha/offline no cartão; migração mantém Ar acionador. Microfone pt-BR (Web Speech API): casa nome falado com comando/cena/dispositivo+comando, mostra o que entendeu, executa pelo cofre, ambíguo/desconhecido não executa e mostra opções, histórico origem “voz” (Edge Function aceita `voz`), sem gravar/enviar áudio. SQL idempotente `schema-supabase-automacoes-fase2.sql` (colunas `role`/`readings` + origem `voz`) para Fábio rodar uma vez; antes dele papel/leituras ficam no aparelho com aviso e sobem sozinhos depois. Fases 3/4 não adiantadas.
- **2026-12-19 — Hub 3.26 (fase 3 do plano unido):** histórico de alterações de cadastro em aba própria (quem criou/editou/apagou/duplicou/importou/zerou, data/hora com segundos, segredo nunca aparece; SQL idempotente `schema-supabase-automacoes-fase3.sql`, antes dele fica no aparelho com aviso e sobe depois); zerar padrão Finanças/Estoque (checkbox desmarcado, Selecionar tudo/Desmarcar tudo, dd/mm/aaaa de–até, digitar ZERAR, confirmação final, dependências na prévia, segredo apagado pelo cofre, sem ressurreição); backup JSON completo com prévia, juntar/substituir e duplicados, comum sem segredo e protegido por senha com webhooks cifrados no servidor (PBKDF2-SHA256 + AES-GCM) sem o endereço voltar em texto ao navegador. Fase 4 não adiantada.
- **2026-12-19 — Hub 3.27:** reorganização das Automações a pedido de Fábio: engrenagem de Configurações no topo, no padrão das outras áreas (antes da foto, foto por último no canto superior direito, Hub roxo com casinha à esquerda), reunindo cofre/verificar, histórico de acionamentos e de alterações (sub-abas), backup com **Exportar sem senha** e **Exportar com senha** lado a lado em português simples, importar e zerar dados. Histórico saiu dos bubbles (ficam Dispositivos/Cômodos/Comandos/Cenas/Rotinas) e o bloco solto de backup saiu da página; nenhuma função perdida, microfone/grade/cenas/rotinas/favoritos/último estado intactos.
- **2026-12-19 — Hub 3.28 (fase 4 do plano unido + clima no Hub):** gatilhos de clima e de sensor nas Rotinas (folga, intervalo mínimo, confirmação, janela, histórico com origem clima/sensor), provedores Open-Meteo/wttr.in sem chave e OpenWeather/WeatherAPI/site personalizado com segredo só no cofre, cache de clima de 12 min no servidor, previsão 24h/dias; sensor Tuya só via SEQUEmatic (chave própria mostrada uma vez, hash no servidor, polling alternativo, leitura manual continua); clima no Hub por pessoa (data + até 3 widgets, cidade ou localização atual, métricas escolhidas, previsão ao tocar, cache 15 min); backup/zerar incluindo clima e acessos de sensor, segredos fora do backup comum e cifrados no protegido. SQL idempotente `schema-supabase-automacoes-fase4.sql` para o Fábio rodar; teste real pendente. API Tuya/Smart Life, Alexa e Home Assistant não implementados — só com pedido explícito dele, cada um.
- **2026-12-19 — fase 4, decisão das 13:32:** SQL da fase 4 rodado pelo Fábio e clima no Hub configurado/testado por ele; sensor Tuya/termostato via SEQUEmatic adiado como pendência futura para quando der vontade, sem remover o código publicado. API Tuya/Smart Life, Alexa e Home Assistant seguem só com pedido explícito dele.
- **2026-12-19 — observação do Fábio (13:37), só lembrança:** mais áreas serão adicionadas mais para frente, mas as principais prioridades eram as já realizadas. No máximo, antes de novas áreas, ele pedirá melhorias na interface geral do Hub, nos widgets, menu de configurações separado por categorias podendo selecionar já a categoria que quer e abrir ela — também nas Configurações das Automações — e reposicionar certos itens na área inicial das Automações. Nada implementado; futuro condicionado ao pedido dele.
- **2026-12-25 — Hub 3.29:** microfone das Automações virou FAB a pedido do Fábio: somente o ícone, fixo no canto inferior direito, com área segura e espaço no fim da página para não cobrir o conteúdo. O cartão “Executar falando” saiu do fluxo; ouvindo, resultado, erro e opções ambíguas aparecem num painel temporário acima do FAB, com fechar manual e recolhimento automático quando não há opção aguardando escolha. Comportamento de reconhecimento/execução inalterado. Outros refinamentos de interface ficam para depois, quando ele pedir. `sw.js` VERSION 3.29.
- **2026-12-28 — dossiê (sem mudança no app, Hub segue 3.29):** registrado o
  modo quieto pré-inauguração conferido em 2026-12-23 (alertas diários sem
  abrir apps/login/aviso antes de 14/01/2027, relatório de 13/01/2027 pulado,
  mensal retoma em fevereiro/2027, backup/pulso seguem; uso real só depois
  de 13/01/2027), a limitação do Tampermonkey relatada em 2026-12-23 (leitura
  falha em alguns tipos de página; conserto só quando o Fábio pedir) e os
  nomes EMOHOUSE Offline/Online (2026-12-26, só plano). Backup completo da
  semana gerado e guardado fora do repositório, sem segredos.
- **2026-12-30 — Hub 3.30:** três acréscimos pedidos por Fábio na inicial.
  Card **Controle TV Box** (espaço honesto "em breve" do controle da
  Xiaomi TV Box S 3rd Gen já configurado fora do Hub; endereço local
  opcional guardado por pessoa neste aparelho, sem senha, sem fingir
  comando dentro do Hub ainda). Card **Games** abrindo lista preparada
  para crescer, com **SongGuess** (https://fabinhooh.github.io/SongGuess/)
  e **My Emoguxo** com link colado uma vez neste aparelho (espaço
  club-emoguxo, sem endereço público confirmado no Hub — nenhum
  endereço inventado). **Widget Cronograma** nas Informações
  importantes (separado ou unido, mostrar/ocultar, rótulo): tarefas de
  hoje ou as próximas com "amanhã"/"em X dias" e data, lendo a gaveta
  `schedule_state` do usuário logado e a rotina base só para o Fábio,
  sem vazar cronograma de outra pessoa; tocar abre o Cronograma.
  Cards novos no padrão de áreas (favorito, fixar, mostrar/ocultar,
  renomear, arrastar/redimensionar). `sw.js` VERSION 3.30.
- **2026-12-30 — Hub 3.31:** Automações redesenhadas para uma mão, a pedido do Fábio: topo só de leitura com título/status/usuário/resumo; primeira tela com ações da metade para baixo; dock inferior fixa Casa/Cenas/Voz/Rotinas/Mais (microfone em destaque no centro, painel de retorno acima da dock); **Comandos Favoritos** só na Casa; Cômodos e Comandos organizados em Mais › Organizar, junto de Hub, tema Claro/Escuro e Configurações/histórico; adicionar contextual flutuante conforme a tela; estrela, executar e ferramentas na parte inferior dos cartões com alvos maiores; modais/folhas ancorados embaixo no celular com rodapé de ação alcançável e X mantido; toasts e aviso de convidado acima da dock. Nenhuma função/dado removido. `sw.js` VERSION 3.31.
- **2026-12-30 — Hub 3.32 / Finanças 1.5:** redesign das Finanças para
  um polegar, a pedido do Fábio ("aqui também redesign de tudo com um
  polegar na metade da tela"). Topo só de leitura (quem usa, sincronização,
  foto e resumo do ciclo sem clique); ações frequentes empurradas para a
  metade inferior; dock fixa Início/Agenda/**Registrar** no centro/
  Vouchers/Mais, com folhas inferiores Registrar (gasto, rápido, colar
  cupom, buscar notas, novo voucher) e Mais (Lembretes, Relatórios,
  Ajustes, Histórico, Detalhes do ciclo, tema, trocar de pessoa e Hub).
  Detalhes e Ferramentas seguem separados e minimizados; modais como
  folhas inferiores, alvos de toque maiores, barras de ação inferiores em
  Agenda/Lembretes/Vouchers/Relatórios e login ancorado embaixo. Mesma
  estética Claro/Escuro, nenhuma função/dado/ID removido. Replicado nas
  Finanças standalone (`Soberania-Financeira`, `sw.js` v1.5); `sw.js` do
  hub VERSION 3.32.
- **2026-12-30 — Hub 3.33:** página inicial do Hub redesenhada para um polegar, a pedido do Fábio ("vamos fazer em tudo"): topo só de leitura, espaçador empurrando busca/filtro/cards/widgets para a metade inferior no celular, dock fixa inferior Casa/Favoritos/Buscar/Editar/Ajustes com área segura, alvos de toque maiores (filtro, estrela/alfinete, busca), editar áreas/ajustes/modais como folhas ancoradas embaixo com rodapé de ação alcançável, toast acima da dock. Arrastar/redimensionar, favoritos, clima, widget Cronograma, login/PIN e escolha de área mantidos. `sw.js` VERSION 3.33.
- **2026-12-30 — Hub 3.34:** Estoque redesenhado para uma mão, a pedido
  do Fábio (mesmo espírito das Automações 3.31, Finanças 3.32 e Hub 3.33):
  topo só de leitura (título + quem está usando); dock inferior fixa
  Despensa/Compras/Adicionar (+ em destaque)/Cupons/Mais com área segura;
  busca por texto/voz, filtros, barra de seleção e faixa de acesso fixos
  logo acima da dock; folha Adicionar com as três portas de cupom
  (Automatizado/Rapidamente/Manual) + Novo item; folha Mais agrupando
  Consultar (Visualização rápida, Histórico, Resumo do mês, Compartilhar
  visíveis), Organizar (Categorias, Tags) e Casa (Configurações, Pessoas e
  acesso, Sincronização, Arquivos e backup, Painel Administrativo, tema,
  Trocar de pessoa, Hub, Sair); Visualização rápida com lista em cima e
  busca/filtros/seleção/compartilhar embaixo; alvos maiores no item
  (checkbox, +/-, ações); modais como folha inferior com rodapé de ação
  grudado (Salvar/Cancelar/Fechar alcançáveis, X mantido); toasts acima da
  dock. Desktop intacto (dock some, busca/portas voltam ao cartão).
  Nenhuma função/dado/ID removido; Estoque standalone não alterado nesta
  fase. `sw.js` VERSION 3.34.
- **2026-12-30 — Hub 3.35:** Fase 2 do Estoque (autorizada pelo Fábio
  junto do redesign de polegar), pensada para a dupla redundância da casa
  (duas ativas, duas reservas em rotação) sem burocracia. **Modelo de
  dados:** `qty` continua sendo o **total** (nada muda sozinho na
  migração); novo campo opcional `reserveQty` diz quanto do total é
  reserva — **em uso = total − reserva**, derivado, sem campo separado
  para dessincronizar. Item antigo sem `reserveQty` fica "reserva não
  definida": nenhuma divisão é inventada, e entrada nele só mexe no total
  até alguém definir a reserva editando o item. Reserva inválida é
  limitada a [0, total] na migração, sem apagar dado. Novos campos
  opcionais `location` (Despensa/Geladeira/Freezer/Banheiro/Lavanderia ou
  personalizado) e `packSize`/`packUnit` (g/kg/ml/L/un) no item e na
  linha do cupom. **Entradas:** cupom e lançamento rápido ganham destino
  simples "reserva (padrão) / em uso" e local opcional (cupom não inventa
  local; local informado só preenche item novo ou sem local). Botão `+`
  entra na reserva quando ela está definida. Cupom vindo das Finanças
  segue a mesma regra (reserva definida soma na reserva; sem definição,
  só total) e preserva embalagem. **Ações rápidas:** "Acabou" e "Abri a
  reserva" em botões grandes no detalhe do produto e no menu do item, com
  desfazer; acabando com reserva restante, o aviso oferece abrir uma com
  um toque; abrir move 1 da reserva para em uso sem mudar o total. Ambas
  registram movimentação datada (`acabou`/`abriu_reserva`, filtrável no
  Histórico). **Status/compras:** reserva zerada (ou em uso zerado) vira
  atenção, resumo da casa mostra "N sem reserva" tocável, lista de
  compras marca e explica o motivo (crítico/atenção/sem reserva/abrir a
  reserva/previsão), sem duplicar item e sem alerta novo ruidoso.
  **Ritmo de consumo:** mediana de dias por unidade a partir dos
  intervalos entre registros de acabou/saída (ou aberturas de reserva,
  se ainda não houver acabou), com previsão de duração do total; o
  detalhe mostra base, nº de intervalos e confiança (baixa/média/boa) e,
  com menos de 2 registros, diz que ainda está aprendendo — sem precisão
  inventada. **Preço normalizado:** com tamanho de embalagem, detalhe e
  histórico mostram R$/kg, R$/L ou R$/un (último, menor e maior), cada
  nota mostra o seu, e o preço sob vigilância compara normalizado quando
  as duas compras têm embalagem comparável. Tamanho pode ser sugerido do
  nome ("Café 500g") só como botão confirmável, nunca gravado em
  silêncio. Filtros por local e por reserva na lista principal,
  Visualização rápida e compras; busca e compartilhamento incluem local.
  JSON preserva os campos; CSV de itens/cupons/relatório ganhou colunas
  novas e a importação aceita CSV antigo (12 colunas) e novo, por
  cabeçalho. Interface de polegar da 3.34 preservada integralmente;
  claro/escuro e desktop conferidos com base semeada. Estoque standalone
  não alterado nesta fase. `sw.js` VERSION 3.35.
- **2026-12-30 — Hub 3.36:** correção de nomenclatura nas Automações a pedido do Fábio: a seção de favoritos rápidos passa a se chamar **Comandos Favoritos** (sem kicker repetido) e o cartão do resumo superior mostra a contagem de comandos/cenas favoritos como “comandos”. Comportamento, favoritos, dock e dados inalterados. `sw.js` VERSION 3.36.
- **2026-12-30 — Hub 3.37:** criar cômodo por dentro do formulário de dispositivo, a pedido do Fábio (“Criar cômodo por aí”): em Novo/Editar dispositivo, abaixo dos checkboxes de cômodos, botão grande **+ Novo cômodo** expande mini-formulário inline com nome e ícone (iconPicker existente), **Criar e marcar** e Cancelar, sem fechar o modal nem perder dispositivo/comandos já digitados. Criar salva pelo mesmo caminho do formulário de cômodo (`persistRow('rooms')`, `autoUpsert`, `recordChange`), acrescenta o checkbox já marcado e recolhe com toast; fechar o dispositivo depois não apaga o cômodo, que segue em Mais › Organizar › Cômodos. Nome vazio não cria; duplicado sem caixa/acentos/espaços extras não duplica, só marca o existente e avisa; Enter no nome cria sem salvar o dispositivo; erro mantém mini-formulário e texto; clique duplo bloqueado durante o salvamento; funciona com zero cômodos. Comandos, webhook/cofre, papéis, leituras e favoritos inalterados. `sw.js` VERSION 3.37.
- **2026-12-31 — Hub 3.38:** Fase 3 do Estoque + acréscimo do Fábio (autorizados em 2026-12-30): leitor de código de barras pela câmera no Estoque (busca, folha Adicionar, campo do item, Cadastro rápido e linhas do cupom manual; EAN-13/EAN-8/UPC-A/UPC-E/Code 128/39 com dígito verificador, leitura repetida ignorada, vibração/bip discretos; item conhecido abre folha inferior com total/em uso/reserva/local e +1 entrada no destino escolhido, Acabou, Abri a reserva e Abrir detalhe, tudo com desfazer/movimentações da fase 2; desconhecido oferece Novo item com código, Cadastro rápido ou associar a item sem código, sem inventar nome/preço/categoria; mesmo nome com código diferente pede confirmação antes de criar variante) e leitor de QR Code da NFC-e nos campos de chave de acesso do Estoque (cupom manual) e das Finanças 1.6 (nota, bloco Colar cupom inteiro e prévia), extraindo os 44 dígitos de URL p=, chave solta, outro parâmetro/caminho ou com espaços, validando dígito verificador/modelo e disparando a validação/duplicidade existentes sem salvar sozinho. BarcodeDetector nativo quando existe; senão ZXing open source (@zxing/browser 0.2.1, licença MIT) do próprio repo em shared/vendor/, carregado só ao escanear e guardado na casca offline do PWA; permissão só ao tocar, vídeo local sem gravar/enviar, câmera para ao fechar/sair, lanterna e troca de câmera só se o aparelho suportar, digitação/colar manual sempre disponível. Testado com base semeada e câmera falsa decodificando EAN-13 e QR NFC-e reais gerados para teste (conhecido/desconhecido, dígito inválido, repetida, permissão negada, sem suporte, campo chamador, +1/acabou/abri reserva com desfazer, duplicidade por chave no Estoque e nas Finanças, claro/escuro e desktop); câmera real no Android do Fábio e iPhone da Bruna ainda pendente. Estoque e Finanças standalone não alterados nesta fase. sw.js VERSION 3.38.
- **2026-12-30 — Hub 3.39:** Padrão único dos cards da inicial a pedido de Fábio (print de 2026-12-30): ícone à esquerda e título/descrição à esquerda em todos os cards — Controle TV Box e Games (botões, que centralizavam por padrão do navegador) e Mais inclusive — com regra geral no CSS para card novo não nascer fora do padrão; descrições curtas, altura da grade 166px e limite de duas linhas, sem texto cortado embaixo; estrela/alfinete menores e discretos (opacidade baixa, plenos ao passar/tocar e quando ativos), favorito/fixar inalterados; dica 'Segure e arraste' mostrada uma vez por pessoa, com fechar, e mantida nos Ajustes; widget Cronograma visível por padrão para quem nunca configurou as Informações importantes (hoje/próximas, gaveta do usuário logado, rotina base só do Fábio), respeitando mostrar/ocultar já configurado; ordem padrão pelo uso perto do polegar (raras em cima, Estoque/Finanças/Automações embaixo, widget Cronograma por último acima da dock) só para quem nunca personalizou ou ao restaurar o padrão, sem sobrescrever ordem arrastada nem pin/favorito; topo de leitura com dia da semana, data por extenso e temperatura/cidade do clima configurado, sem botão novo. Drag/resize, dock, login e temas preservados. sw.js VERSION 3.39.
- **2026-12-31 — Hub 3.40:** Fase 4 do Estoque (autorizada por Fábio em 2026-12-30): leitura híbrida confiável de cupons. Tampermonkey 2.0.0 nas duas cópias idênticas (hub e standalone Estoque_EMOHOUSE, @downloadURL/@updateURL no raw do standalone): lê a estrutura/DOM da página já aberta com múltiplas estratégias pontuadas (JSON-LD/JSON embutido/campos ocultos/meta, tabelas de cabeçalhos variados, cards/blocos de itens, texto ENCAT e variantes de rótulo), extrai estabelecimento/CNPJ/data-hora com segundos/total/desconto/pagamento rotulado/chave e itens com código interno ou barras só quando GTIN válido, pesado, desconto por item/total sem dupla contagem (totalItem bruto = vProd), cancelado excluído e contado; valida chave/DV/modelo, soma, qtd×unitário e campos faltantes antes de copiar — completo copia sozinho, incompleto só com botão explícito 'Copiar mesmo assim', sem nota/captcha não copia; botão 'Copiar diagnóstico' copia estrutura resumida e mascarada (host, caminho mascarado, cabeçalhos/rótulos mascarados, contagens, formas dos blocos, estratégias/pontuações), sem CPF, chave/CNPJ completos, loja, itens ou texto livre; sem requisições escondidas, sem resolver captcha, sem enviar dados. Importação de XML no Estoque e nas Finanças 1.6 do hub: botão Importar XML alcançável pelo polegar na caixa Colar cupom (Estoque: Adicionar › Cupom automatizado/manual; Finanças: Colar cupom ou importar XML), colar o XML na mesma caixa e arrastar/soltar no desktop; aceita nfeProc/NFe/infNFe com namespaces, modelos 55 e 65, extrai chave, emitente/CNPJ, data/hora, total, desconto, encargos (frete/seguro/outros), pagamento e itens det/prod (cProd, cEAN/cEANTrib com SEM GTIN tratado, xProd, NCM, qCom, uCom, vUnCom, vProd, vDesc), pesado correto e embalagem só como sugestão confirmável do nome; cai na mesma prévia do cupom colado, com destino Só Finanças/Só Despensa/Ambos, local/reserva padrão, categoria existente sem inventar, duplicidade por chave nos dois lados e nada salvo sem confirmação; XML inválido, evento/cancelamento, nota sem itens, total divergente e arquivo grande avisam sem travar nem apagar o formulário; o XML inteiro não é guardado (registro durável segue chave + link de consulta). Validações da prévia (colar/Tampermonkey/XML) nos dois apps: chave 44/DV/modelo/UF/mês, duplicidade, soma dos itens, qtd×preço, desconto, total, data futura/antiga, barcode inválido (vira código interno), item sem nome/qtd/preço, quantidade/unidade estranhas e estabelecimento ausente, com severidade sem alarmismo e divergência pequena de arredondamento visível sem bloquear. Contrato do bloco retrocompatível (campos novos opcionais no fim/cabeçalho; apps antigos ignoram). Cupom manual/rapidamente/automatizado, QR câmera, Finanças↔Estoque, local/reserva, preço normalizado, export/import, sincronização e temas preservados. Testado com base semeada: 101/101 no Tampermonkey (páginas simuladas ENCAT/tabela/cards/pesado/desconto/cancelado/código interno/JSON-hidden/captcha/divergência/DV/diagnóstico mascarado) e suíte dos apps em Chrome celular claro/escuro e desktop (XML 65/55 com namespaces, desconto, pesado, SEM GTIN, cancelamento/evento, XML inválido sem apagar formulário, bloco novo, duplicidade, salvar preservando desconto/origem/extras, destino nas Finanças, zero erros de console) + regressão QR da fase 3. Portal real de consulta e cupom real da loja ainda pendentes de teste do Fábio/Bruna; standalone Estoque/Finanças não alterados nesta fase (só o script standalone, obrigatório). sw.js VERSION 3.40.
- **2026-12-30 — Hub 3.42:** Três áreas novas na inicial a pedido de Fábio (chat Brainstorming, 2026-12-30): Documentos (notas, garantias e manuais), Saúde da casa (manutenção e revisões da casa) e Prestadores de Serviço (contatos de confiança da casa), no padrão único dos cards (ícone/título/descrição à esquerda, estrela/alfinete discretos, Editar Áreas com mostrar/ocultar/renomear, favorito/pin, arrastar/redimensionar). Cada card abre tela honesta de área em desenvolvimento, dizendo que o desenho está sendo feito no chat da categoria; sem gaveta Supabase, sem dado inventado e sem função prometida ainda. Ordem salva existente preservada (novas nascem antes do Mais; ordem padrão as coloca na parte de cima, perto das áreas raras). sw.js VERSION 3.42 (renumerado: a Fase 5 do Estoque saiu em paralelo como 3.41; registros fundidos sem perda).
- **2026-12-31 — Hub 3.41:** Fase 5 do Estoque (autorizada por Fábio em 2026-12-30): carga inicial guiada + checklist de inauguração. Guia por local (Despensa, Geladeira, Freezer, Banheiro, Lavanderia e local personalizado) com progresso honesto, pular/pausar/retomar onde parou e estado só neste aparelho por pessoa (nunca na base sincronizada); convite discreto na tela principal quando a base está vazia/quase vazia ou o guia está em andamento, dispensável sem cobrança, e entradas permanentes em Adicionar e Mais › Organizar (desktop: grupo Organizar). Item do lote: nome (voz onde suportada), categoria, unidade, em uso × reserva opcional sem inventar divisão, atalho da dupla redundância 2 em uso + 2 de reserva só preenchendo campos, barcode por câmera/digitação com DV conferido, limite de alerta, validade só se quiser e tamanho de embalagem opcionais; local herdado do passo. Nada é gravado antes da revisão do lote, que mostra por local o que cria, soma (barcode/nome) ou vira variante (mesmo nome, código diferente) e repetido no lote; gravar registra movimentação datada 'carga_inicial' (filtro e nome próprios no Histórico), sem fingir compra/cupom, com desfazer do lote inteiro e sem somar reserva em dobro. Checklist de inauguração com 12 itens (login/PIN nos dois aparelhos, PWA Android/iPhone, carga inicial, câmera código/QR, Tampermonkey, primeiro cupom, XML se a loja enviar, lista de compras, backup + ensaio de restauração numa cópia, sincronização dos dois aparelhos, alertas a partir de 14/01/2027 e relatório mensal retomando em fevereiro/2027), marcar feito/pular com progresso, atalhos internos existentes e estado só neste aparelho; texto sem pressa, uso real só depois de 13/01/2027. Dock/polegar, busca/filtros/seleção, cupons/XML/QR, local/reserva, ritmo, preço normalizado, export/import, sincronização, temas e desktop preservados. Testado com base semeada vazia e com itens em Chrome celular claro/escuro e desktop: banner, guia, padrão 2+2, lote sem gravar, avançar/pular/pausar/retomar após reload, local personalizado, revisão, gravar, desfazer, duplicado somando sem duplicar reserva, variante, checklist feito/pular/progresso, zero erros; regressão das suítes QR (fase 3) e XML/validações (fase 4) passando. Standalone fora do alvo nesta fase. Câmera/voz reais e a contagem da casa só Fábio/Bruna confirmam nos aparelhos. sw.js VERSION 3.41.
- **2026-12-30 — Hub 3.43:** Área Saúde da casa de verdade (autorizada por Fábio em 2026-12-30: “caixa de gordura e também poder adicionar o que for lembrando e ja faça tudo”): pasta saude-casa/ no padrão visual/tema das outras áreas, interface de uma mão com topo de leitura e resumo gentil (“Casa em dia” / “N coisinhas pedindo atenção”, sem vermelho de culpa), dock inferior Resumo/Agenda/Adicionar/Histórico/Mais, busca e filtro por cômodo/situação acima da dock, formulários e detalhes em folhas inferiores e desktop usável. Cuidados CRUD completo (nome, tipo com outro livre, cômodo livre com sugestões e criação inline, equipamento ligado opcional, última vez, próxima data, recorrência única/a cada X dias-semanas-meses/anual em época do ano, quem costuma fazer, custo estimado, observações) com Fiz hoje, Fiz em outra data (quem fez, prestador, custo real, documento/link, observação), Adiar 7/30 dias ou data, Pular desta vez, Editar, Arquivar/Excluir com confirmação e desfazer o “fiz”; marcar feito recalcula a próxima data pela recorrência a partir da data real, histórico por cuidado e geral. Catálogo de sugestões de um toque com a limpeza da caixa de gordura em destaque (filtro/revisão do ar, caixa d’água, calhas, ralos, coifa, pilhas e teste das reservas, telhado, pragas, vedações): tocar abre formulário pré-preenchido editável, nada salvo sozinho e nenhuma data inventada. Captura rápida “Lembrei de algo” só com nome/observação para a lista Para organizar, convertível em cuidado ou descartável. Equipamentos CRUD (nome, cômodo, marca/modelo, compra, garantia, observações) com cuidados ligados na ficha. Dados em localStorage emohouse_saude_casa_ + sincronização Supabase no padrão do Cabelo (sessão emohouse_session, mesma casa, gaveta home_care_state, mescla por item com updatedAt), schema-supabase-saude-casa.sql idempotente entregue para Fábio rodar uma vez; sem a tabela, funciona neste aparelho avisando que aguarda o SQL. Convidado isolado via guest-gate (acesso direto volta pelo hub, voltar=saude-casa), exportar/importar JSON com prévia e desfazer importação, atalhos em Mais para Finanças/Estoque/Automações/Documentos/Prestadores sem lançar nada em outra área (prestador/documento anotados no registro, prontos para ligar depois). Alertas só dentro do app, modo quieto respeitado, sem push. Card do hub abre a área real; Documentos/Prestadores seguem em desenvolvimento. Testado em Chrome celular claro/escuro e desktop (36 verificações: sugestão caixa de gordura, fiz hoje recalculando +6 meses, desfazer, adiar, captura e conversão com cômodo novo, equipamento ligado, feito em outra data com prestador/custo/documento, busca/filtros, histórico, persistência, pular, arquivar/desarquivar, importar com prévia e desfazer, aviso honesto sem tabela, regressão do hub cards/favorito/pin/tema/card abrindo a área, zero erros). Pendente: Fábio rodar o SQL no Supabase e teste real nos aparelhos dele/Bruna. sw.js VERSION 3.43 (saude-casa na casca offline).
- **2026-12-30 — Hub 3.44:** Área Prestadores de Serviço, fase 1 (desenho aprovado por Fábio em 2026-12-30: cadastro + 3 estados + busca/filtros + WhatsApp; histórico/garantia/avaliação na fase 2, integrações na fase 3): pasta prestadores/ no padrão visual/tema das outras áreas, interface de uma mão com topo de leitura, dock inferior Prestadores/Favoritos/Adicionar/Nunca mais/Mais (sem botão morto de Histórico), busca e filtros por especialidade e situação acima da dock, formulários e ficha em folhas inferiores, claro/escuro e desktop usável. Cadastro CRUD completo (nome e especialidade obrigatórios; especialidades múltiplas criáveis com sugestões eletricista/encanador/técnico do ar/internet-fibra/chaveiro/assistência de eletros/pedreiro/pintor/limpeza; WhatsApp, telefone, e-mail, endereço/bairro, região, horário, atende urgência, quem indicou, observações e favorito opcionais), excluir com confirmação (soft delete para sincronizar). Os 3 estados aprovados, um por vez e editável: já fez serviço (lista principal, favoritos primeiro), indicado ainda não testado (selo visível, filtro próprio, depois dos testados na busca) e nunca mais chamar (lista separada fora da principal e das sugestões, motivo obrigatório ao marcar, WhatsApp esmaecido com aviso e confirmação extra, reversível preservando o motivo antigo no registro). Botão direto de WhatsApp wa.me com número brasileiro normalizado (DDD obrigatório) e Ligar, na metade inferior do card e da ficha. Lista nasce vazia, nenhum dado inventado. Modelo de dados já com campos vazios da fase 2 (estrelas, selos, histórico), sem UI deles agora. Dados em localStorage emohouse_prestadores_ + sincronização Supabase no padrão da Saúde da casa (sessão emohouse_session, mesma casa, gaveta providers_state, mescla por item com updatedAt), schema-supabase-prestadores.sql idempotente entregue para Fábio rodar uma vez; sem a tabela, funciona neste aparelho avisando que aguarda o SQL. Convidado isolado via guest-gate (acesso direto volta pelo hub, voltar=prestadores), exportar/importar JSON em Mais com prévia e desfazer importação. Card do hub abre a área real; Documentos segue em desenvolvimento. Testado em Chrome celular claro/escuro e desktop (54 verificações: lógica pura de estados/filtros/ordenação/WhatsApp/motivo obrigatório + tela real: adicionar testado com especialidade criada, indicada com selo e ordem, busca/filtros, favoritos, nunca mais sem motivo recusado e com motivo fora da principal, WhatsApp com confirmação extra sem enviar mensagem, reversão preservando motivo, editar, excluir, persistência, aviso honesto sem tabela, regressão do hub cards/Documentos/Saúde, zero erros). Pendente: Fábio rodar o SQL no Supabase e teste real nos aparelhos dele/Bruna. sw.js VERSION 3.44 (prestadores na casca offline).
- **2026-12-30 — Hub 3.45:** Fase 6 do Estoque (autorizada por Fábio em 2026-12-30): testes de sincronização, offline, PWA, restauração de backup e aparelhos, com base semeada e Supabase simulado (dois aparelhos em contextos separados, servidor em memória validando UUID como o Postgres) — nada real tocado, nenhum e-mail enviado. Bugs achados e corrigidos: (1) conflito de sincronização no Estoque e nas Finanças sobrescrevia calado a edição do outro aparelho (last-write-wins de estado inteiro); agora, ao reconectar com edição pendente e nuvem mudada, pede escolha (usar nuvem/mesclar/usar aparelho, com cópias recuperáveis) e, no polling, mescla avisando na tela. Mescla em três vias com hashes da última base sincronizada (inv_sync_meta.itemHashes / sf_sync_meta.recordHashes): quem mudou desde a base vence, os dois mudando o mesmo registro fica o da nuvem sem somar quantidades. (2) Item apagado ou zerado ressuscitava de aparelho velho; lápides removedItems (id+removedAt, teto 500, recomprar cria id novo e não é bloqueado) unidas na mescla/applyRemote, com limpeza empurrada de volta à nuvem. (3) Restauração do backup completo do hub mandava updated_by com o nome de exibição para coluna UUID (Estoque/Finanças) e falharia no Postgres; corrigido para o UUID do usuário (entrou já na Hub 3.43 junto com Saúde da casa, que publicou o index.html local). (4) Importação JSON do Estoque substituía a base inteira sem prévia; agora mostra contagens arquivo × aparelho e pede Mesclar (junta sem duplicar, repetido fica o do aparelho, campos local/reserva/embalagem preservados) ou Substituir, sempre com cópia de segurança antes e cancelar sem tocar em nada. (5) CSV em lote aceita ponto e vírgula (Excel brasileiro). (6) Offline de primeira vez: pré-cache de Tailwind/FontAwesome no sw.js (bloco CDN_SHELL_URLS, publicado junto na Hub 3.44 de Prestadores), guarda tailwind.config e aviso honesto no PDF sem a biblioteca. Suíte testes-fase6/teste-fase6.cjs toda verde (sincronização simultânea itens diferentes/mesmo item, polling, offline pendente sobrevivendo a reload, backup completo sem segredo com prévia e restauração ensaiada em cópia, PIN, recuperação só até a tela, alvos ≥44px, modais/Esc, compartilhar com stub, SW real com casca offline hub/Estoque/Finanças e ZXing em cache, coerência de versão) + regressões das fases 3, 4 e 5 verdes. Roteiro de aparelho real em testes-fase6/ROTEIRO-APARELHOS.md (não publicado). Ícones PNG gerados em testes-fase6/icones-png-prontos/, não publicados nem referenciados no manifest porque o caminho de publicação aceita só texto UTF-8 — upload manual necessário antes de referenciá-los. Standalone não alterado. Pendente só o que aparelho real prova: câmera/voz, teclado/safe-area, instalar/atualizar PWA no Android/iPhone, portal/cupom/XML reais e WhatsApp de verdade, sem cobrança antes de 13/01/2027.
- **2026-12-30 — Hub 3.46:** Área Documentos, fase 1 (desenho aprovado por Fábio em 2026-12-30: tudo junto, sem separar o pessoal, sem visibilidade diferente e sem cadeado; etiquetas Casa/Fábio/Bruna só organizam): pasta documentos/ no padrão visual/tema das outras áreas, interface de uma mão com topo de leitura e resumo de vencimentos, dock inferior Documentos/Buscar/Adicionar/Vencimentos/Mais, busca e filtros por categoria/tipo/etiqueta/situação acima da dock, formulários e fichas em folhas inferiores, claro/escuro e desktop usável. Fichas CRUD completas (nome obrigatório; categoria essencial editável Bens e garantias/Casa e contratos/Serviços e manutenções/Pessoais/Outros com criar inline, renomear e apagar movendo as fichas para Outros; tipo separado nota fiscal/garantia/manual/contrato/comprovante/documento; etiquetas livres; bem relacionado, marca/modelo, número de série, loja/fornecedor/prestador, compra/emissão, valor, garantia início/fim/cobertura, vencimento/renovação, local físico, chave NFC-e/NF-e opcional validada (44 dígitos, UF, mês, modelo 55/65 e dígito verificador) e observações; modelo já com IDs estáveis e campos de ligação futuros para Finanças/Estoque, Saúde da casa e Prestadores, sem integração visível ainda). Captura rápida “guardar agora, organizar depois” só com nome/observação, convertível em ficha ou descartável. Busca sem diferenciar maiúsculas/acentos por nome, bem, loja, modelo, série, categoria, tipo, etiqueta e observações, com voz pt-BR quando o navegador suporta e busca digitada sempre disponível. Vencimentos em lista própria ordenada (garantia e renovação como eventos), status vigente/vencendo/vencido/sem data, avisos configuráveis 90/30/7 dias só dentro do app e modo quieto respeitado; fim da garantia sugerido a partir de compra + meses somente para conferência, sem salvar sozinho. Possível duplicidade por chave ou número de série avisa e pede conferência, nunca mescla/apaga automaticamente (editar sem mudar chave/série não repete o aviso). Histórico de alterações geral e por ficha, lixeira com restaurar/desfazer e exclusão definitiva só com confirmação. Exportar/importar JSON dos metadados com prévia e desfazer importação, mais índice CSV; restauração nunca sobrescreve em silêncio. Dados em localStorage emohouse_documentos_ + sincronização Supabase no padrão das áreas novas (sessão emohouse_session, mesma casa, gaveta documents_state, mescla por item com updatedAt), schema-supabase-documentos.sql idempotente entregue para Fábio rodar uma vez; sem a tabela, funciona neste aparelho avisando que aguarda o SQL. Convidado isolado via guest-gate (acesso direto volta pelo hub, voltar=documentos). Fase 2 fora desta entrega: anexos foto/PDF, links externos e QR não são prometidos na interface, só o modelo está pronto. Card do hub abre a área real e os atalhos da Saúde da casa apontam para Documentos/Prestadores reais. Testado em Chrome celular claro/escuro e desktop (36 verificações na área: captura e conversão, ficha completa com sugestão de garantia, categoria nova inline, duplicidade por série, chave inválida recusada, busca sem acento e filtros, voz sem suporte avisando, vencimentos, detalhe/edição/histórico, persistência, renomear/apagar categoria, avisos 30/7, lixeira com desfazer/restaurar, exportar JSON/CSV, importar com prévia e desfazer, aviso honesto sem tabela, zero erros) mais regressão do hub (cards/favorito/pin/tema e Documentos/Saúde/Prestadores abrindo as áreas reais). Pendente: Fábio rodar o SQL no Supabase e teste real nos aparelhos dele/Bruna (inclusive voz no Android/iPhone). sw.js VERSION 3.46 (documentos na casca offline).
- **2026-12-30 — Hub 3.47:** Reorganização do topo/inicial a pedido de Fábio (print de 2026-12-30 23:09): “Olá, Fábio!” e “Casa EMOHOUSE · conectado” começando ao lado da foto de perfil, na mesma linha; data/clima (dia da semana, data por extenso, temperatura/cidade/condição/chuva) como segundo parágrafo abaixo desse bloco; widgets Informações importantes (inclusive Cronograma e clima) movidos para grade própria acima da barra de pesquisa; abaixo da pesquisa ficam Todas/Favoritos e os cards das áreas. Espaço vazio entre topo e conteúdo reduzido (espaçador do polegar com teto de 56px), mantendo zona do polegar/dock. Arrastar/redimensionar funciona nas duas grades (widgets entre si, cards entre si), ordem guardada continua uma só e a ordem relativa de cada grade é preservada ao migrar; pin continua no topo dos cards, busca/favoritos seguem escondendo widgets, Claro/Escuro e login/PIN inalterados. Testado: sintaxe JS, harness estrutural da ordem (11/11) e lógica pura de layout; tela logada no aparelho dele ainda é o teste dele. sw.js VERSION 3.47.
- **2026-12-30 — Hub 3.48:** Calçado do dia na inicial, a pedido de Fábio (2026-12-30 23:10, correção 23:11): ele alterna sapato pelo dia do mês — **Sapato 1 no dia ímpar, Sapato 2 no dia par**. Ajustes → Calçado do dia com liga/desliga e nomes editáveis do par e do ímpar; para o Fábio já vem ligado e pré-preenchido com esse padrão (hoje 30/12, par, a inicial mostra Sapato 2), outra pessoa começa desligado/sem nomes e desligar ou trocar os nomes guarda a escolha. Linha discreta “👟 Hoje, dia N (par/ímpar): Sapato X” logo abaixo do parágrafo data/clima; desligado ou sem nome do dia, nada aparece. Guardado por pessoa neste aparelho (emohouse_hub_calcado_), entra no backup completo e acompanha troca de nome; sem Supabase novo. Testado: sintaxe JS, harness par/ímpar 6/6 (30 par=Sapato 2, 31 ímpar=Sapato 1, virada de mês, desligado/vazio não mostra) e estrutural; tela logada no aparelho dele ainda é o teste dele. sw.js VERSION 3.48.
- **2026-12-30 — Hub 3.49:** Interruptor do calçado com o nome que Fábio pediu (2026-12-30 23:11): Ajustes → 👟 Calçado do dia traz a opção “Exibir sapato do dia na inicial”, ligada por padrão para ele com Sapato 1 no dia ímpar e Sapato 2 no dia par pré-preenchidos e editáveis; desligar esconde a linha 👟 da inicial sem apagar os nomes. sw.js VERSION 3.49.
- **2026-12-30 — Hub 3.50:** Área Documentos, fase 2 (Fábio mandou “Continue!” em 2026-12-30 após a fase 1; tudo junto, sem separar o pessoal, sem visibilidade diferente/cadeado e híbrido por ficha, podendo misturar anexos e links): anexos múltiplos foto/PDF por câmera/galeria/arquivos conforme o aparelho, prévia antes de salvar, nome editável, tipo/tamanho/data/estado, abrir imagem/PDF, baixar/compartilhar quando suportado, renomear e remover com confirmação/desfazer; limite claro de 25 MB por arquivo e tipos imagem/PDF, sem travar a ficha se um arquivo falhar. Storage privado Supabase no bucket emohouse-documentos, caminho <house_id>/<document_id>/<attachment_id>-<nome>, políticas select/insert/update/delete só para membros autenticados da casa e URL assinada temporária para abrir/baixar; schema-supabase-documentos.sql idempotente em uma única execução ativa documents_state + bucket/políticas, sem presumir que o SQL da fase 1 já foi rodado. Offline/sem bucket/convidado: blob em IndexedDB separado para convidado, estado neste aparelho/aguardando sincronizar sem fingir upload, fila enviada ao voltar login/conexão/bucket, convidado nunca envia para a casa, remoção/exclusão definitiva coerentes com lixeira/restauração e fila de deletes remotos. Links externos múltiplos com título e URL http/https validada, selo claro de link externo, abrir/copiar/editar/remover com desfazer, sem buscar nem incorporar conteúdo externo. QR Code da NFC-e/NF-e pela câmera no campo da chave reutilizando BarcodeDetector nativo ou ZXing open source local em shared/vendor/, vídeo só no aparelho, permissão negada/sem suporte com aviso honesto e manual sempre disponível; preenche/valida os 44 dígitos e nunca salva sozinho. Duplicidade por hash SHA-256 avisa anexo repetido na mesma ficha/casa com conferência, nunca apaga/mescla automaticamente. Backup ZIP completo próprio sem CDN (documentos.json, indice.csv, links.csv, relatorio.txt e anexos disponíveis com nomes seguros; relatório do que ficou de fora), importar ZIP/JSON com prévia/conferência, restauração de fichas/anexos para IndexedDB/fila e desfazer importação inclusive arquivos locais, nunca sobrescrevendo em silêncio; CRC/tamanho/hash conferidos e caminho inseguro recusado. Busca/filtros também por ter anexo, ter link e aguardando sincronizar; histórico registra anexar/remover/renomear/link/QR/importação sem conteúdo sensível desnecessário. Interface zona do polegar, folhas inferiores, claro/escuro, desktop usável e controles de arquivo estilizados nos dois temas. Fase 3 (integrações visíveis com Finanças/Estoque, Saúde da casa e Prestadores) continua fora. Integrada sobre a Hub 3.49 paralela (saudação/widgets 3.47 e calçado do dia 3.48/3.49 preservados). Testado em Chrome celular claro/escuro + desktop: fase 2 com prévia imagem/PDF, duplicidade por hash, abrir/baixar/renomear/remover/desfazer, link inválido/válido/copiar/editar/remover, filtros novos, IndexedDB após recarregar, exportar ZIP com unzip -t/CRC e conteúdo, importar ZIP com prévia/desfazer, QR com câmera simulada/ZXing e permissão negada/manual, fila logada sem bucket aguardando sem fingir upload, zero erros; regressão fase 1 e hub/Saúde/Prestadores passando. Pendente: Fábio rodar o SQL único se ainda não rodou e teste real nos aparelhos dele/Bruna, incluindo câmera/QR e sincronização do anexo entre Android/iPhone. sw.js VERSION 3.50.
- **2026-12-30 — Hub 3.51:** Card Listas na inicial a pedido de Fábio (chat Brainstorming, 2026-12-30; nome confirmado em português, Listas, não Lists): descrição “Listas para tudo da casa”, padrão único dos cards (ícone/título/descrição à esquerda sem corte, estrela/alfinete discretos, Editar Áreas mostrar/ocultar/renomear, favorito/pin, arrastar/redimensionar, zona do polegar/dock). Abre tela honesta de área em desenvolvimento dizendo que o desenho — listas para tudo, reaproveitável (receitas, refeições, compras, livros, vídeos/músicas, lembretes, jogos, configurações, serviços) — está no chat Listas; sem gaveta Supabase, sem dado inventado e sem função prometida. Ordem salva preservada (nasce antes do Mais). sw.js VERSION 3.51.
- **2026-12-30 — Hub 3.52:** Fase 1 da área Listas (desenho aprovado por Fábio em 2026-12-30 no chat Listas; nome Listas em português, “tudo da melhor forma possível”): área real listas/ em zona do polegar (dock Listas/Favoritas/Adicionar/Arquivadas/Mais, topo só de leitura, busca com voz pt-BR e filtros modelo/dono/etiqueta/estado + ordenação acima da dock, folhas inferiores, claro/escuro, desktop), motor único listas+itens+modelos com os 10 modelos prontos (checklist, compras com quantidade/preço estimado/loja/link e total estimado, mantimentos, receita com ingredientes/passos/porções/tempo/fonte, refeições, livros, assistir/ouvir, lembretes com repetição/adiar, jogos, configurações/serviços), item feito/pendente com desfazer e data, prioridade, etiquetas, dono Casa/Fábio/Bruna só para filtrar, histórico, lixeira restaurável, feitos recolhíveis, captura rápida com caixa de entrada, duplicar lista e modelo (modelo próprio no modelo de dados; editar campos na tela é a fase 2), arquivar, exportar/importar JSON com prévia e desfazer, sem dado semeado. Sincronização na gaveta lists_state (schema-supabase-listas.sql para Fábio rodar uma vez; até lá funciona no aparelho avisando), mescla por entidade com lápides sem perda silenciosa, lembrete só dentro do app respeitando o modo quieto (nenhum aviso antes de 2027-01-14), links de integração previstos no modelo (fase 3). Card do hub (3.51, em desenvolvimento) agora abre a área real; VOLTAR_AREAS ganhou listas. Integrada sobre a Hub 3.51 sem tocar no trabalho paralelo do Estoque/Documentos. Testado em Chrome celular claro/escuro + desktop como convidado: 35/35 (lógica pura + criar lista/item, total, feito/desfazer, captura, busca, tema, persistência, duplicar, importar com prévia, receita) e regressão do hub. Pendente: Fábio rodar o SQL e teste real no Android dele e iPhone da Bruna. sw.js VERSION 3.52.
- **2026-12-30 — Hub 3.53:** Correção dos leitores por câmera após relato real de Fábio (2026-12-30 23:21: código de barras devolvendo número diferente a cada leitura; também QR do cupom nas Finanças e código de barras da NF): causa era aceitar a primeira leitura válida sem consenso entre quadros, escolher a primeira detecção do quadro e aceitar Code128/39 curto sem prioridade de GTIN. Agora Estoque (produto e chave) e Finanças (chave) só aceitam o mesmo código válido repetido em leituras seguidas e próximas — 3x para GTIN/QR/DANFE, 5x para código interno Code128/39 — com progresso 'Lendo… mantenha o código na moldura ●●○'; leitura divergente isolada não fecha o leitor. Formato x comprimento conferido (EAN-13=13, UPC-A=12, EAN-8/UPC-E=8, ITF=14), GTIN válido vence código interno no mesmo quadro e, entre GTINs, vence o mais central/maior; ZXing local com POSSIBLE_FORMATS restrito aos formatos esperados (TRY_HARDER fora: encerrava o stream em quadro sem código), câmera ideal 1920 e foco/exposição contínuos quando o aparelho oferece. Leitor de chave do Estoque e das Finanças virou 'Ler QR/código da nota': aceita QR NFC-e e Code128 da DANFE com os 44 dígitos, valida DV/modelo, preenche sem salvar e reconhece duplicidade; no leitor de produto, chave de 44 dígitos avisa que é código da nota e orienta o leitor de chave. Testado com base semeada e câmera falsa decodificando imagens geradas EAN-13/EAN-8/UPC-A/QR NFC-e/DANFE Code128 (35 verificações: divergentes não aceitam, consenso aceita, formato/comprimento, interno só na 5ª, central vence, borrado/pequeno/rotacionado certo ou nada, claro/escuro/desktop) + regressões fases 3 e 6 verdes. Pendente: reteste de Fábio no aparelho com produto, cupom e DANFE reais. sw.js VERSION 3.53.
- **2026-12-30 — Hub 3.54:** Área Documentos, fase 3 — integrações visíveis (Fábio mandou “Continue!” em 2026-12-30 após a fase 2; tudo junto, sem separar o pessoal, sem duplicar dados e sem salvar nada sozinho): a ficha vira a ponte entre as áreas com `relations[]` de IDs estáveis (área + recordId + título/resumo + chave), migrando os campos legados de ligação única e mantendo-os sincronizados; cada área continua dona dos seus dados e anexo continua abrindo só em Documentos. Módulo compartilhado `shared/document-links.js` (sem dependências, na casca offline) lê as gavetas locais respeitando o convidado — convidado só liga registros do convidado (Saúde/Prestadores) e nunca lê Finanças/Estoque da casa —, cria/liga/desliga com histórico, tenta sincronizar `documents_state` mesclando sem perda e, sem SQL/offline, fica local avisando sem fingir. Finanças/Estoque: detalhe do cupom ganha “Documentos deste cupom” (criar ficha ou ligar a uma ficha, prévia editável nome/loja/data/valor/chave e confirmação); ao salvar, sugestão discreta só para bem durável (palavras de eletro/móvel/eletrônico), NF-e modelo 55 ou valor relevante (≥ R$ 500; em mercado/atacadista só ≥ R$ 1.500 ou item durável — compra comum de mercado não sugere), dispensável com “Não sugerir para este cupom” sem repetir; mesma chave oferece ligar/abrir a ficha existente em vez de duplicar. Saúde da casa: equipamento mostra documentos ligados e cria/liga nota/garantia/manual com prévia; cuidado e cada manutenção feita ligam/criam comprovante sem duplicar custo/data já registrados. Prestadores: ficha do prestador mostra documentos ligados e “Adicionar documento” pré-preenchido para conferência, sem inventar histórico/garantia de serviço. Documentos como centro: seção Ligações com chips por área no cartão, adicionar por busca local nas outras gavetas (nome/loja/chave) com estado honesto quando a gaveta ainda não sincronizou neste aparelho, remover com confirmação e desfazer, filtro e busca por área ligada, histórico de ligar/desligar/criar a partir de outra área, ZIP/JSON/CSV incluindo ligações e importação preservando IDs e avisando ligação órfã sem apagar a ficha. Deep links bidirecionais: `documentos/?doc=`, `?view=vencimentos`, `?nova=1` com prévia vinda da outra área, `financas/?cupom=`, `estoque/?cupom=`, `saude-casa/?equipamento=|?cuidado=|?historico=` e `prestadores/?prestador=`, com aviso honesto se o registro ainda não sincronizou neste aparelho. Hub: selo discreto e somente leitura no card Documentos (“⏰ N vencimentos · em X dias”, vermelho se vencido) tocável para Vencimentos, respeitando os avisos 90/30/7 configuráveis e o modo quieto — nenhum push/chat/alerta externo novo antes de 2027-01-14 e nada de cobrança de uso. Integrada sobre a Hub 3.53 paralela (Listas fase 1 na 3.52 e correção dos leitores por câmera na 3.53 preservadas; mudanças nas outras áreas estreitas e aditivas). Testado em Chrome celular claro/escuro + desktop com dados semeados (35 verificações da fase 3: criar ficha de cupom Finanças e Estoque, mercado sem sugestão, dispensar sem repetir, duplicada ligando existente, equipamento/cuidado/manutenção e prestador criando/ligando e voltando por deep link, filtro por ligação, ligação manual/desligar/desfazer, ZIP exportado e importação com órfã avisada preservando IDs, selo do hub, convidado isolado, zero erros) + regressões fases 1 e 2 de Documentos e hub/Saúde/Prestadores verdes. A pedido de Fábio na mesma rodada (“Aplica o mesmo consenso no leitor QR de Documentos”), o leitor da ficha virou “Ler QR/código da nota”: aceita QR da NFC-e e Code 128 da DANFE (nativo qr_code+code_128 ou ZXing local restrito a QR_CODE/CODE_128), só aceita a mesma chave válida em 3 leituras seguidas com progresso “Lendo… mantenha o código na moldura ●●○”, leitura divergente reinicia, chave inválida não fecha nem preenche, manual sempre disponível e nada salvo sozinho. Pendente: Fábio rodar o SQL único de Documentos se ainda não rodou (sem presumir execução) e teste real breve nos aparelhos dele/Bruna. sw.js VERSION 3.54 (shared/document-links.js na casca offline).
- **2026-12-30 — Hub 3.55:** Fase 2 da área Listas (Fábio mandou “Continue! Pode fazer a fase 2” em 2026-12-30 após a fase 1 na Hub 3.52): modelos próprios editáveis na tela (criar do zero ou duplicando um pronto, nome/ícone/cor/descrição, campos texto/número/preço/data/sim-não/escolha com opções/estrelas/link/texto longo, adicionar/remover/reordenar campo, destaque no cartão do item; excluir o modelo não apaga as listas, que mantêm os campos pelo retrato do modelo guardado nelas), receita → lista de compras (ingredientes lidos com quantidade/unidade, prévia editável marcando/desmarcando e ajustando quantidade, destino lista de compras/mantimentos existente ou nova, ingrediente já pendente no destino avisado e desmarcado para não duplicar, desfazer a geração em lote), refeições por dia (semana seg–dom × café/almoço/lanche/janta, atribuir/trocar/tirar ideia, navegar semanas, ideia sem dia segue na coleção), avaliações consistentes (receita ganhou estrelas; média no cartão da lista, ordenar por avaliação, filtro bem avaliados 4★+), ações em lote em itens e listas (selecionar vários: duplicar, mover, feito/pendente, arquivar, excluir, tudo com desfazer), compartilhar lista em texto limpo com prévia (copiar ou compartilhamento do aparelho, feitos opcionais) e arrastar para reordenar itens e listas pela alça ⠿ (toque e mouse, ordem persiste e sincroniza; subir/descer continua). Sem SQL novo: a gaveta lists_state da fase 1 segue valendo (modelo próprio/retrato/campos vão no mesmo JSON). Integrada sobre a Hub 3.54 paralela (Documentos fase 3 + consenso no leitor da nota preservados; só listas/index.html, sw.js, DOSSIE.md e PROJETO.json nesta entrega). Testado em Chrome celular claro/escuro + desktop como convidado: 39/39 da fase 2 (lógica pura + modelo próprio usado de ponta a ponta, receita→compras com duplicado avisado e desfazer, semana de refeições atribuir/navegar/tirar, avaliação ordenar/filtrar/média, lote duplicar/mover/desfazer, compartilhar/copiar, arrastar e persistir, excluir modelo mantendo campos) + regressão fase 1 35/35 e hub. Pendente: teste real no Android de Fábio e iPhone de Bruna (arrastar com o dedo, compartilhar pelo aparelho, sincronização com o SQL já rodado). sw.js VERSION 3.55.
- **2026-12-30 — Hub 3.56:** Área Mais limpa e cards movíveis (Fábio, 2026-12-30 23:55, a partir de print): removidos o card tracejado “Em breve”, o texto das próximas áreas e o “+” grande decorativo da tela Mais. Em Editar áreas, cada card (menos o próprio Mais e o widget) ganhou “Mover para o Mais”: o card sai da grade principal da inicial — inclusive da busca e do filtro Favoritos, para não poluir — e aparece dentro do Mais no mesmo padrão visual (ícone/título/descrição à esquerda, nome/descrição editados valendo), tocando abre a área normalmente (Controle TV Box e Games, que são modais do hub, voltam ao hub e abrem o modal por `?abrir=`). Dentro do Mais, “Voltar p/ inicial” tira o card de lá e ele reaparece na inicial na posição guardada. Escolha por pessoa neste aparelho nas preferências de área existentes (`inMais`), entra no backup completo, sem gaveta Supabase nova; ordem salva de quem não mover nada fica intacta, e no Mais os cards seguem a ordem guardada. Selo “No Mais” no Editar áreas. sw.js VERSION 3.56.
- **2026-12-30 — Hub 3.57:** Fase 3 da área Listas — integrações visíveis (Fábio mandou “Continue! Pode fazer a fase 3” em 2026-12-30 após a fase 2 na Hub 3.55): módulo compartilhado `shared/list-links.js` (casca offline, padrão do document-links) com prévia + confirmação em tudo, nada salvo sozinho, nada duplicado, remoção de ligação com desfazer, convidado isolado (nunca lê/altera Estoque/Finanças da casa) e modo quieto respeitado. **Estoque:** marcar comprado oferece “Mandar para o Estoque”, botão “Comprados → Estoque” na lista/opções e “Para o Estoque” no lote, com prévia editável (nome, quantidade/unidade, destino reserva/em uso, local), somando no item existente de mesmo nome+unidade (reserva não definida só mexe no total, sem inventar divisão), movimentação de entrada datada e desfazer; caminho inverso na Lista de Compras do Estoque (“Mandar para Listas”, prévia com destino, duplicado pendente avisado/desmarcado, desfazer). **Finanças:** total estimado segue na lista; seção discreta na inicial das Finanças com total estimado das listas de compras/mantimentos pendentes e deep link; “Registrar compromisso previsto” cria nota de pagamento futuro único no ciclo do vencimento (nunca gasto à vista, sem dupla contagem; ao comprar, marca pago ou cancela), com bloqueio de duplicado por lista e desfazer cancelando. **Prestadores:** item de serviços liga a prestador existente por busca (selo nome/especialidade/situação, deep link, desligar com desfazer); “nunca mais chamar” fora das sugestões e só aparece em busca pelo nome, com aviso e motivo; ficha do prestador mostra itens de lista ligados. **Documentos:** item liga a ficha existente (equivalente por nome sugerida para não duplicar) ou cria ficha nova com prévia, ligação bidirecional (`relations[]` ganhou a área `listas`; seção Ligações de Documentos mostra e abre o item), desligar com desfazer dos dois lados. **Cronograma:** seção “Lembretes das Listas” com os lembretes ligados; concluir/adiar escreve no item da lista (fonte única, repetição gera a próxima data), sem outro sistema de lembretes e sem alarme antes de 2027-01-14. **Hub:** selo discreto no card Listas no padrão de Documentos (pendentes; lembretes para hoje só depois do modo quieto). Deep links novos `listas/?lista=` e `listas/?item=`. Escrita cruzada relê a gaveta remota e reaplica a mutação com trava otimista (house_state/finance_state/lists_state), com local + pendente de envio se estiver offline. Sem SQL novo. Integrada sobre a Hub 3.56 paralela (Mais limpa/cards movíveis preservada). Testado em Chrome celular claro/escuro + desktop com base semeada isolada: 39/39 da fase 3 (estoque somar/desfazer/oferta ao comprar, compromisso previsto/duplicidade/desfazer/seção nas Finanças, prestador ligar/nunca-mais/seção inversa, documento equivalente/bidirecional/desligar/desfazer, cronograma concluir repetindo/adiar, estoque→listas duplicado/desfazer, selo do hub no modo quieto, convidado isolado, zero erros) + regressões fase 1 35/35, fase 2 39/39 e hub 6/6. Pendente: teste real no Android de Fábio e iPhone de Bruna com login real. sw.js VERSION 3.57 (shared/list-links.js na casca offline).
- **2026-12-31 — Hub 3.58:** busca recolhível/minimizável em todas as áreas com busca+filtros, a pedido do Fábio (print de Documentos com 6 selects ocupando metade da tela): componente compartilhado `shared/search-collapse.js` (casca offline) — recolhido por padrão só lupa + campo + microfone onde já existe + seta para baixo; expandido mostra os filtros e a seta vira para cima; filtro ativo diferente do padrão ganha selo com contagem mesmo recolhido; preferência lembrada por área/pessoa no aparelho, sem Supabase novo, IDs/handlers intactos. Aplicado em Documentos, Listas, Prestadores e Saúde da casa (filterbar), inicial do Hub (Todas/Favoritos), Finanças (histórico recolhível; Relatórios/Notas/Vouchers já eram `<details>` Filtros e ganharam o selo) e Estoque (compras, cupons e movimentações; lista principal e Visualização rápida já eram recolhíveis). Prestadores e Saúde da casa ganharam microfone de ditado pt-BR na busca (reconhecimento do navegador, app não grava/envia áudio, aviso honesto sem suporte/permissão). Automações, Cabelo e Cronograma não têm bloco busca+filtros, nada inventado. `sw.js` VERSION 3.58.
- **2026-12-31 — Hub 3.59:** seta da busca recolhível invertida a pedido do Fábio (recolhido seta para cima, expandido para baixo), no componente compartilhado `shared/search-collapse.js` valendo para todas as áreas de uma vez; invertidas também as setas próprias de filtros fora do componente: `<details>` Filtros das Finanças (classe `emo-filtros`) e botões Filtros da lista principal e da Visualização rápida do Estoque. Comportamento, preferência lembrada, selo de filtro ativo e `aria-expanded` intactos — só o desenho da seta. `sw.js` VERSION 3.59.
- **2027-01-01 — Hub 3.60–3.65 (registro consolidado):** Prestadores fases 2/3 e Especialidades próprias (3.60/3.62); hierarquia e permissões da casa com SQL de ativação (3.61) e permissões dentro das áreas por papel (3.65); áreas Casa, Vida, Arquivos, Playlist e Acervo (3.63); Manutenção da casa + área Saúde pessoas e pets (3.64).
- **2027-01-01 — Hub 3.66:** pacote de correções e ideias de Fábio: confetes na receita guiada, ao fechar cuidado da Manutenção e ao zerar o Painel da casa (respeitando redução de movimento); categorias criáveis com seleção múltipla em Receitas (agrupáveis), Saúde, Documentos, Listas, Acervo e busca global/linha do tempo (personalizadas e configuráveis); Saúde com água/passos individuais por perfil, botões “bebi água” com medidas configuráveis, metas por perfil com parabéns/destaque/gráfico e calendário; topo padronizado em todas as áreas (logo, Hub, tema sol/lua, selo de sincronizado, foto por último); homepage sem seta Todas/Favoritos, selo de sincronizado, busca global na lupa (Áreas | Casa toda, parcial por CPF/CNPJ/Pix), captura rápida, widgets configuráveis (Comandos Favoritos acionáveis pelo cofre, Hoje na casa, Água, Passos); Caixa de entrada vira Painel da casa incluindo Cronograma do Fábio; CPF/CNPJ/chave Pix digitáveis em Prestadores, Finanças, Documentos e Manutenção, na busca e relatórios; gráficos SVG no Relatório da casa; metas/categorias no backup/exportação. Sem SQL novo (estados JSON existentes). Sem sequência/streak (decisão dele). `sw.js` VERSION 3.66.
- **2027-01-01 — Hub 3.68:** os 30 itens dos prints de teste de Fábio: modais/sheets opacos e categorias organizadas (busca global/Casa); homepage com páginas deslizantes configuráveis (quantas, nome, principal, widgets/áreas misturados) e busca posicionável/desativável; Saúde com criar salva na hora, água e passos em widgets separados (passos cinza escuro, só do perfil), sono e rastreadores criáveis, calendário/gráfico com período e compartilhar imagem/lista, só quantidades do próprio perfil, foto e card moderno de perfil, medidas corporais criáveis e lembrete com antecedência configurável; "captura" vira "anotação" (chaves de dados intactas); confetes mais devagar; receitas compartilhar texto/imagem/PDF, editar/compartilhar visíveis, categoria salva ao inserir, ícone/imagem e card recolhido só com nome; tipos de datas queridas criáveis com salvamento automático e horário opcional; sugestão manual de compras; calendário adiciona no dia, mostra Cronograma do Fábio, dias passados com opacidade e compartilhar dias selecionados; Estoque card corrigido, "Acabou" vira "Usou" e excesso minimizado com Ampliar. Itens 14, 15, 23 e 29 OK sem mudança. Sem SQL novo. `sw.js` VERSION 3.68.
- **2027-01-01 — Hub 3.69:** animação inteligente ao trocar de página da inicial: deslizar para a esquerda traz a página nova pela direita (conteúdo acompanha o dedo), deslizar para a direita traz pela esquerda; toque na aba segue a ordem das páginas, com aba ativa deslizando/destacando suave. Respeita `prefers-reduced-motion` (sem animação). Sem SQL novo. `sw.js` VERSION 3.69.
- **2027-01-01 — Hub 3.70:** animação de troca de página da inicial vira página de livro, a pedido de Fábio: retrato da página atual dobra em 3D (folha com sombra na dobra) sobre a nova — deslizar para a esquerda vira para a esquerda revelando a próxima, deslizar para a direita vira de volta, toque na aba segue a ordem das páginas. Sem rolagem lateral, temas Claro/Escuro, `prefers-reduced-motion` sem animação. Sem SQL novo. `sw.js` VERSION 3.70.
- **2027-01-01 — Hub 3.71:** tempo da virada de página de livro ajustável, a pedido de Fábio (estava rápida demais): padrão **2,0 s**, ajuste no painel ⚙ Páginas com slider e botões −/+, faixa de 0,1 a 10,0 s de 0,1 em 0,1, valor mostrado (ex.: 2,0 s) e salvo por pessoa neste aparelho. Direção inteligente, temas Claro/Escuro e `prefers-reduced-motion` sem animação mantidos. Sem SQL novo. `sw.js` VERSION 3.71.
