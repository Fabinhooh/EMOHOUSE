# EMOHOUSE — Dossiê do hub unificado

## O que é

Hub único da casa de Fábio e Bruna: **Casa · Finanças · Estoque · Automações · Mais**.
Login único (Supabase, mesmo projeto/casa/usuários das áreas), PIN por pessoa,
foto/inicial única, e o hub **sempre mostra a escolha de área ao entrar**.

## Estrutura

```
index.html            hub/Casa (login, PIN, escolha de área, resumos)
financas/index.html   Finanças 1.1 (antigo Soberania Financeira) — Cupons só aqui
estoque/index.html    Estoque 1.0 (antigo Estoque_EMOHOUSE)
automacoes/index.html cômodos/dispositivos/favoritos (comandos em etapa protegida)
mais/index.html       Mais — Vouchers (dados nas Finanças) e Cabelo da Bruna
cabelo/index.html     Calendário do Cabelo da Bruna (lavagem a cada 4 dias, sem registro)
shared/hub.css        tema das telas novas do hub
shared/session-bridge.js  espelha sessão/PINs entre hub e áreas (mesma origem)
sw.js                 casca offline de todas as áreas; Supabase nunca cacheado
manifest.webmanifest  PWA do hub
emohouse-nfce.user.js script Tampermonkey (continua válido)
PLANO.md              plano completo de evolução, por fases
```

Arquitetura multi-arquivo por decisão registrada em PLANO.md: GitHub Pages
aceita muitos arquivos/pastas num repositório só.

## Dados

- Mesmo projeto Supabase, casa `EMOHOUSE`, mesmos usuários.
- Gavetas separadas: `house_state` (Estoque), `finance_state` (Finanças),
  `house_members` (perfil/foto), `house_invites` (convites).
- Automações, nesta etapa, guardam o cadastro no aparelho
  (`emohouse_automacoes`); gaveta própria entra com os comandos protegidos.
- `dados.json` do Estoque **não** é publicado aqui.
- Repositórios antigos continuam no ar como segurança; nada foi apagado.

## Sessão e PIN

Mesma origem (`fabinhooh.github.io`) compartilha `localStorage`.
`shared/session-bridge.js` espelha a sessão entre `emohouse_session`,
`inv_sync_session` e `sf_sync_session`, e os PINs entre `emohouse_people`,
`inv_people` e `sf_people` (hash com salt, nunca texto puro). Entrar pelo hub
e abrir uma área não pede login de novo no mesmo aparelho. Sair pelo hub
limpa sessão e PINs do aparelho, sem apagar dados da casa.

## Passo do Fábio no Supabase (uma vez)

Authentication → URL Configuration → **Redirect URLs**: adicionar, **sem
apagar as antigas**:

```
https://fabinhooh.github.io/EMOHOUSE/
https://fabinhooh.github.io/EMOHOUSE/index.html
```

Isso faz o link de recuperação de senha voltar para o hub. A senha é a mesma
para todas as áreas.

## Limitações honestas desta entrega

- Automações ainda não comandam aparelhos pela tela: webhook é segredo e não
  pode viver no site público. Comando real entra com função protegida ou
  Home Assistant (PLANO.md, Fase 6). Pelo chat, o Dollinho já comanda o ar.
- Resumos da Casa são somente leitura e aproximados (ciclo/orçamento das
  Finanças; críticos/vencendo do Estoque); a verdade completa fica em cada área.
- Testes automatizados com stubs; teste final é nos aparelhos reais.

## Histórico

- Finanças: Soberania Financeira v1.1–v1.4 (pré-lançamento) → Finanças 1.0 → 1.1 (tela inicial enxuta, foco em registrar, histórico de alterações 🕘; temas em Ajustes; blocos recolhidos lembram estado no aparelho).
- Estoque: v3.0–v5.3 (pré-lançamento) → Estoque 1.0.
- Hub EMOHOUSE 1.0: unificação das áreas neste repositório.
- Calendário do Cabelo da Bruna integrado de `Fabinhooh/Calendario-do-Cabelo` (repositório original intacto): mesma lógica (âncora 04/10/2025, a cada 4 dias), estética EMOHOUSE, próxima lavagem em destaque, ano atual por padrão, sem login próprio nem dados guardados.

## Estética única EMOHOUSE (Finanças 1.2)

Todas as áreas usam os mesmos tokens do Estoque: fundo gradiente
índigo/creme (`#eef2ff → #f7f5ff → #faf9fc`), cartões brancos
arredondados (1.5rem), índigo `#4f46e5` principal, fonte arredondada do
sistema, botões/campos 1rem, modais bottom-sheet no celular, modo escuro
índigo profundo. Hub/Automações/Mais compartilham `shared/hub.css`;
Finanças aplica os mesmos tokens no seu CSS (verde só como acento
financeiro discreto); Estoque é a referência e não regrediu.
Regra de tela inicial: foco na ação principal e **um card minimizado**
para detalhes/ferramentas, recolhido por padrão.

## Finanças 1.3 — temas corrigidos

Só três temas, sem falhas: **Claro** (primeiro, padrão, estética EMOHOUSE índigo/creme), **Azul** (variação azul clara coerente) e **Escuro** (fundo escuro com texto claro legível em cartões, botões, navegação, modais, campos e linhas recolhidas). O tema preto quebrado foi removido; quem estava nele (`bw`) migra automaticamente para o Escuro, e o antigo verde vira Claro. Escolha lembrada no aparelho (`sf_theme`).

Na tela inicial, **Detalhes** e **Ferramentas** são dois cards minimizados separados, recolhidos por padrão e com estado lembrado no aparelho: Detalhes reúne resumo, compromissos, caixinhas, atenção, entradas, fechamentos, assinaturas e custo da despensa; Ferramentas reúne Consultar, Organizar e Ajustes (relatórios, CSV, simulador e histórico dentro).

## Refinamentos do hub (1.5)

- **Acesso sempre com alternativa:** na tela de PIN há “Outro usuário” e
  “Entrar com e-mail e senha”, sem apagar dados. **Memorizar PIN** é
  interruptor explícito por aparelho: guarda só o nome da pessoa
  (`emohouse_pin_remembered`), nunca o PIN; com ele ligado, o aparelho
  entra direto como aquela pessoa. Desliga em Ajustes ou ao sair.
- **Inicial minimalista:** saudação discreta com foto/nome, busca de
  áreas, botões das áreas (📌 fixa favorito no topo, ordem lembrada por
  pessoa neste aparelho), Mais como **+** e resumo “Casa hoje” recolhido.
  Vouchers saíram do Mais e moram só nas Finanças.
- **⚙️ Ajustes no hub:** nome de exibição e foto em `house_members`
  (foto quadrada 256×256 reduzida no aparelho, original não guardada),
  alterar senha da conta, alterar/remover PIN, memorizar PIN, tema e sair.
- **Tema:** claro EMOHOUSE por padrão; lua/sol alterna claro/escuro no
  hub e nas áreas, escolha lembrada (`emohouse_theme`) e sincronizada
  com Finanças (`sf_theme`) e Estoque (`theme`). Escuro legível.
- **Instalar app:** botão usa `beforeinstallprompt` quando o navegador
  oferece; sem ele, mostra instruções curtas (menu ⋮ / Compartilhar).
- **Cabelo da Bruna:** ano atual sempre por padrão (outro ano só nas
  configurações); checkbox para selecionar mês/data nas três visões;
  tocar numa data grava observação com balão de texto; meses passados
  com opacidade reduzida; seta ➜ leva ao mês atual (grifado); próxima
  lavagem diferenciada de hoje; ⚙️ altera intervalo e data de
  referência, com restaurar padrão 4 dias/04-10-2025. Calendário
  geral da casa: observações, seleções e configuração são de todos os
  usuários e sincronizam na gaveta `hair_state` (rodar
  `schema-supabase-cabelo.sql` uma vez; enquanto a tabela não existe,
  funciona neste aparelho e avisa discretamente). Exportar/importar
  JSON com prévia, mesclar ou substituir e desfazer. **Relatório por período:** de/até, total de lavagens,
  observações e seleções; CSV com BOM e PDF via impressão formatada.

## Dossiê vivo — tudo configurado até 19/12/2026

> Documento vivo: atualizar a cada entrega e periodicamente, junto do
> backup JSON completo (Ajustes ⚙️ → Backup completo). Sem segredos:
> senha, PIN, token e webhook nunca entram aqui nem no backup.

### Repositórios e endereços

| O quê | Repositório | Endereço |
|---|---|---|
| Hub unificado | `Fabinhooh/EMOHOUSE` | https://fabinhooh.github.io/EMOHOUSE/ |
| Finanças (reserva) | `Fabinhooh/Soberania-Financeira` | https://fabinhooh.github.io/Soberania-Financeira/ |
| Estoque (reserva) | `Fabinhooh/Estoque_EMOHOUSE` | https://fabinhooh.github.io/Estoque_EMOHOUSE/ |
| Cabelo (origem) | `Fabinhooh/Calendario-do-Cabelo` | intacto, só origem |

Arquitetura multi-arquivo por área (hub na raiz, `financas/`, `estoque/`,
`automacoes/`, `cabelo/`, `mais/`, `shared/`), PWA offline com `sw.js`
único; Supabase nunca cacheado. Tampermonkey `emohouse-nfce.user.js`
continua válido para colar cupom em Finanças/Estoque.

### Supabase (sem segredos)

- Mesmo projeto, casa `EMOHOUSE`, mesmos usuários para todas as áreas:
  Fábio, Bruna e Dollinho (`dollinho@emohouse.local`, senha só no cofre).
- Tabelas/gavetas: `house_state` (Estoque), `finance_state` (Finanças),
  `house_members` (nome/foto `avatar_data`), `house_invites` (convites de
  7 dias; RPCs `create_house_invite`/`redeem_house_invite`).
- RLS: só membros da casa leem/escrevem as gavetas. Chave publishable é
  pública por desenho; senha do banco e `service_role` nunca foram
  compartilhadas.
- Redirect URLs configuradas para Estoque e Finanças; adicionar as do hub
  sem apagar as antigas (seção acima).

### Acesso e perfil

- Login único e-mail/senha sempre disponível; PIN por pessoa neste
  aparelho (hash com salt, nunca texto puro, não sincroniza); “Quem está
  acessando?” com “Outro usuário”; memorizar PIN é interruptor explícito
  que guarda só o nome. Sair limpa sessão e PINs do aparelho.
- Foto única da casa (256×256 reduzida, original não guardada) ou inicial
  do nome; nome/foto/senha/PIN/tema nos Ajustes ⚙️ do hub.
- Convites para novos usuários nas áreas; remover membro ainda não tem
  caminho seguro implementado.

### Áreas

- **Casa/hub:** inicial minimalista só com botões, busca, favoritos 📌,
  saudação discreta, resumo “Casa hoje” recolhido, instalar app, tema
  claro padrão com lua/sol. Sempre mostra a escolha de área.
- **Finanças 1.3:** ciclo configurável, entradas, compromissos sem dupla
  contagem (fixas + parcelas cartão/carnê + pagamentos futuros),
  caixinhas, categorias nome+cor, âmbito casa/pessoal, lançamento
  rápido texto/voz, cupons só aqui com destino Finanças/Estoque/Ambos e
  chave de 44 dígitos barrando duplicidade, fechamento de ciclo,
  simulador, detector de assinaturas, relatórios com filtros, CSV de
  fatura com modelo, histórico 🕘, Detalhes e Ferramentas separados,
  temas Claro/Azul/Escuro.
- **Estoque 1.0:** despensa, código de barras, cupons, validade, preço
  sob vigilância, lista de compras/modo mercado, visualização rápida,
  notas do produto, voz, desfazer; `dados.json` do repositório antigo
  intacto e não publicado no hub.
- **Cabelo da Bruna:** lavagem a cada 4 dias (âncora 04/10/2025,
  configurável), ano atual automático, checkbox mês/data, observação
  com balão, meses passados com sombra, seta ao mês atual, relatório
  PDF/CSV por período, observações/seleções/config sincronizadas na
  gaveta `hair_state` para todos os usuários, JSON importar/exportar
  com prévia/mescla/substituir/desfazer.
- **Automações:** cômodos/dispositivos/categorias/favoritos neste
  aparelho; comando real só em etapa protegida/Home Assistant (webhook
  é segredo, fora do frontend). Pelo chat, Dollinho comanda o ar
  cozinha/sala via SEQUEmatic (liga/desliga explícitos, testado).
- **Mais (+):** entrada para áreas secundárias/futuras; Vouchers moram
  só nas Finanças.

### Estética

Tokens do Estoque em tudo: gradiente índigo/creme, cartões brancos
arredondados, índigo `#4f46e5`, fonte arredondada, modais bottom-sheet,
escuro legível. Regra: foco na ação principal, detalhes recolhidos.

### Alertas e rotinas agendadas conhecidas

- Alertas do Estoque: diário de manhã, validade ≤7 dias/estoque crítico,
  silêncio se estiver tudo bem, sem repetir o mesmo alerta.
- Pulso anti-pausa + backup JSON semanal do Estoque (segundas de manhã,
  mantém 8, silêncio se der certo).
- Relatório mensal da casa: dia 13 de manhã.
- Alertas das Finanças: diário de manhã, vencimentos/vouchers/orçamento,
  sem repetição. Silêncio significa que está tudo em ordem.
- Backup completo do EMOHOUSE e este dossiê: atualizar periodicamente
  (agendamento do agente principal) e a cada entrega grande.

### Backup completo (JSON)

Ajustes ⚙️ → **Backup completo**: baixa
`emohouse-backup-AAAA-MM-DD.json` com formato/versão, data, casa,
gavetas `house_state`/`finance_state`/`hair_state` e configurações do aparelho
(tema, favoritos, pessoa memorizada, Cabelo, Automações). Nunca senha,
PIN, token ou segredo. Restaurar mostra prévia, escolha por área,
confirmação do que substitui e baixa cópia de segurança do estado atual
antes; arquivo inválido não altera nada. O arquivo contém dados da
casa: guardar com cuidado.

### Decisões de Fábio registradas

- Mantra: qualidade de vida = tempo livre + conforto = liberdade.
- Uma coisa de cada vez, por partes, com teste e aprovação.
- Hub sempre escolha de área; nome Estoque pendendo confirmação final.
- Cupons só nas Finanças; Mais só com + por enquanto.
- Prioridade: Cabelo da Bruna → Cronograma do Fábio (JSON local +
  sincronização na nuvem, importar/exportar JSON) → Automações →
  organizar a Casa. Restante anotado no PLANO.md para outro momento.
- Foto de cupom opcional/temporária; chave de 44 dígitos é o registro.
- Alexa e termostato por sensor: só quando ele decidir.

### Limitações honestas

- Testes automatizados com stubs; prova final nos aparelhos reais.
- Automações ainda guardam cadastro neste aparelho (JSON é a ponte).
- Cabelo sincroniza depois de rodar `schema-supabase-cabelo.sql` uma
  vez; antes disso, fica neste aparelho com aviso discreto.
- Resumos da Casa são somente leitura e aproximados.
- PDF do Cabelo é a impressão do navegador (“Salvar como PDF”).
- Memorizar PIN: quem pegar o aparelho desbloqueado entra como a pessoa.

- 19/12/2026: Cabelo enxugado a pedido de Fábio — sem emojis laranja/rosa/verde, paleta índigo/creme, seleção de data individual e por mês, observação e ajustes em modal, relatório como ícone discreto; tema claro/escuro corrigido com delegação de clique e service worker network-first para arquivos do hub.


## Entrada: usuário existente, convite e solicitação de acesso (19/12/2026)

- **Entrar com usuário já existente**: e-mail/senha no hub. Erro é genérico
  (“usuário não encontrado ou senha incorreta”), sem revelar se o e-mail
  existe. Entrando, volta para a seleção de pessoa/área (“Quem está
  acessando?” → escolha de área), como sempre.
- **Criar conta** (modal, duas vias):
  - **Com convite**: nome/e-mail/senha/código; cria a conta e resgata o
    convite (`redeem_house_invite`), entrando na casa. Com confirmação de
    e-mail ligada, o convite fica guardado neste aparelho e é resgatado
    logo após o login. Conta logada ainda fora da casa vê o painel
    “Quase lá: entrar na casa” para usar o código.
  - **Pedir acesso**: nome/e-mail geram uma solicitação e um código de
    acompanhamento mostrado uma vez (salvo neste aparelho; no banco fica
    só o resumo). Quem já é da casa vê as solicitações pendentes em
    Ajustes ⚙️ → **Pessoas e acesso** e aprova/recusa. Aprovar gera um
    convite de uso único (7 dias), que a pessoa pega em “Já pedi acesso”
    com o código de acompanhamento e usa em “Com convite”. Ninguém entra
    sem aprovação de um membro; a lista de usuários nunca é exposta.
- Ajustes → Pessoas e acesso também gera convite direto
  (`create_house_invite`) com texto pronto para copiar.
- **Passo único do Fábio**: rodar `schema-supabase-solicitacoes-acesso.sql`
  no Supabase (SQL Editor → Run). Requer convites já ativados. Enquanto
  não rodar, solicitação/consulta/aprovação avisam que ainda não foram
  ativadas, sem quebrar login, convite nem sincronização.
- `sw.js` 1.9. Testes com stubs; prova final nos aparelhos reais.


## Correção visual 2.0 (19/12/2026)

Ícones de interface em SVG consistente (sem emoji), lua/sol e engrenagem circulares no topo direito, estrela de favorito dentro do cartão de área, cartões com hierarquia nos temas claro/escuro e **tudo em modal/bottom-sheet** com X e Fechar: ajustes do hub, configurações/observação/relatório do Cabelo, criar conta/pedir acesso e backup/restaurar. Campo de arquivo estilizado em português (“Escolher arquivo”).

## Hub 2.1 — arrastar áreas e Casa hoje configurável

- **Segurar e arrastar:** na inicial, segurar um cartão de área (toque
  longo no celular, segurar com o mouse no computador) e arrastar
  reordena a grade, com cartão elevado/sombra durante o arrasto e
  vibração curta no celular. A ordem fica lembrada por pessoa neste
  aparelho (`emohouse_hub_order_<nome>`); favoritos com estrela
  continuam no topo sem apagar a ordem manual; buscar uma área não
  muda a ordem guardada (arrastar fica desligado durante a busca).
  Teclado: Alt + setas move o cartão focado. Ajustes → Ordem das
  áreas restaura o padrão.
- **Casa hoje:** card moderno de resumo na inicial, **desativado por
  padrão** para a inicial seguir minimalista. Liga e escolhe os itens
  em Ajustes ⚙️ → Casa hoje: saudação/data, Finanças (disponível e
  compromissos do ciclo), Estoque (críticos e vencendo), Cabelo da
  Bruna (próxima lavagem) e Automações (favoritos). Só busca/mostra o
  que estiver ligado; falha de uma área vira um bloco “não consegui
  ler agora” sem quebrar o card; sem cupons em Casa. Escolha lembrada
  por pessoa neste aparelho (`emohouse_hub_casa_hoje_<nome>`) e
  incluída no backup completo, junto da ordem das áreas.

## Hub 2.2 — observação sob demanda e ícones certos (19/12/2026)

- **Cabelo:** tocar numa data só seleciona; com data selecionada aparece
  **Adicionar observação** (ou **Editar observação**) na barra de ações.
  Modal de observação **centrado e responsivo**, sem “Aplicar a um
  período” e sem “Ver outro ano” — sempre o ano atual.
- **Ícones:** engrenagem é engrenagem (não sol); lua/sol é só tema.
  Tema **claro por padrão**, seguindo o padrão do hub em todas as
  áreas; alternar continua lembrado no aparelho.
- **Importar/exportar JSON nos dois lugares:** observações sozinhas e
  Cabelo completo, ambos com importar e exportar, prévia,
  mesclar/substituir e desfazer.
- **Quem está logado:** foto/inicial + nome discretos no topo do
  Cabelo, Mais e Automações (hub já saúda; Finanças/Estoque já
  mostram a pessoa).

## Hub 2.9 — tema único Claro/Escuro (19/12/2026)

- Escolha de tema nas **Configurações do perfil do hub**: **Tema
  Claro** e **Tema Escuro**, valendo para todas as áreas (hub,
  Finanças, Estoque, Cabelo, Automações e Mais).
- **Claro por padrão** antes da primeira seleção; só muda quando a
  pessoa escolher. Escolha lembrada no aparelho
  (`emohouse_theme`, espelhada nas chaves históricas `theme` e
  `sf_theme` sempre com o mesmo valor). Lua/sol continua como
  atalho da mesma escolha, sem estado separado.
- **Mesma paleta em tudo** (índigo/creme no claro, escuro legível):
  as Finanças perderam as variações azul/verde/preto (Finanças 1.4).
  Migração: azul/verde/claro → **Claro**; escuro/preto (`bw`/
  `black`) → **Escuro**.

## Hub 3.0 — Editar Áreas em grade (19/12/2026)

Editar Áreas virou uma **grade de cartões iguais aos da inicial**
(ícone, nome e descrição, selo “Oculta da inicial” quando oculta).
Tocar num cartão abre a edição daquela área em modal
(mostrar/ocultar, nome, descrição, Salvar/Cancelar). Restaurar
padrão e escolhas lembradas por pessoa neste aparelho, como antes.

## Hub 3.3 — favoritos × pin, modal por cima e Informações importantes (19/12/2026)

- **Favoritos e Pin separados:** a **estrela** marca a área favorita e
  o filtro **Todas / Favoritos** na inicial mostra só as favoritas; o
  **alfinete** fixa a área no topo, independente de favoritar. Ordem
  manual/arrastar continua valendo dentro de fixadas e não fixadas
  (arrastar desligado durante busca ou filtro Favoritos). Escolhas
  lembradas por pessoa neste aparelho
  (`emohouse_hub_favorites_<nome>`, `emohouse_hub_pinned_<nome>`,
  `emohouse_hub_fav_filter_<nome>`) e incluídas no backup completo
  (exportar e restaurar). Migração: quem já tinha estrela — que antes
  fixava no topo — nasce também fixado, para a inicial não mudar sem
  a pessoa pedir; desfixar é tocar no alfinete.
- **Pilha de modais:** todo modal abre por cima dos que já estão
  abertos (z-index pela ordem de abertura). Editar Áreas a partir das
  Configurações aparece **sobre** os Ajustes; fechar volta aos
  Ajustes. Esc fecha só o modal do topo.
- **“Casa hoje” virou “Informações importantes”** (título padrão novo,
  editável), totalmente configurável em Ajustes: título e texto
  pequeno, posição na inicial (topo/meio/fim), quais informações
  aparecem com rótulo editável de cada uma, tamanho da fonte
  (pequena/normal/grande) e cada informação em bloco separado ou tudo
  junto. Continua **desativado por padrão**, sem cupons em Casa;
  configuração antiga é aproveitada na mesma chave interna
  (`emohouse_hub_casa_hoje_<nome>`), no backup como antes.
- `sw.js` 3.3.

## Hub 3.4 — nunca controle cru (19/12/2026)

- Correção do print em que **Todas/Favoritos** e as **estrelas**
  apareceram como quadradinhos brancos crus fora dos cartões: o HTML
  novo chegou ao aparelho antes do `hub.css` novo (cache desencontrado).
  Filtro virou pílulas modernas da paleta EMOHOUSE e estrela/alfinete
  discretos dentro do cartão, alinhados, sem quebrar a grade — com o
  estilo crítico desses controles também embutido no `index.html` e
  `hub.css?v=3.4` para o cache não desencontrar de novo.
- **Regra permanente (pedido de Fábio): nunca entregar controle sem
  estilo ou quadrado branco cru.** Todo controle novo nasce no padrão
  visual EMOHOUSE (paleta índigo/creme, cantos arredondados, ícones
  SVG consistentes) e é conferido nos temas claro e escuro antes de
  publicar. Se um controle depende de CSS novo, o HTML e o CSS sobem
  juntos e com quebra de cache.
- `sw.js` 3.4.

## Hub 3.5 — widget arrastável e redimensionável (19/12/2026)

- **Grade unificada:** “Informações importantes” entrou na mesma grade
  das áreas. Segurar e arrastar move o widget entre os cartões com a
  mesma transição suave das áreas; a posição fica lembrada por pessoa
  neste aparelho na ordem unificada (`emohouse_hub_order_<nome>`, com
  o item interno `informacoes`) e entra no backup completo. A escolha
  antiga topo/meio/fim migra para a posição correspondente e continua
  nos Ajustes como atalho para mover o widget.
- **Redimensionar:** widget e áreas têm alça discreta no canto
  (arrastar muda o tamanho com encaixe; tocar gira o tamanho) e opção
  simples de tamanho — **pequeno** (1 coluna), **médio** (2 colunas)
  ou **grande** (largura toda). Áreas nascem pequenas, o widget nasce
  grande; tamanhos lembrados por pessoa neste aparelho
  (`emohouse_hub_sizes_<nome>` para áreas e `size` na configuração do
  card), incluídos no backup. Editar uma área também permite escolher
  o tamanho dela em modal.
- O widget também aparece como cartão no **Editar Áreas**, editável
  por lá: mostrar/ocultar, título, descrição, tamanho, posição, fonte,
  blocos e quais informações aparecem (rótulos seguem nos Ajustes).
- Widget desligado continua fora da inicial; ligar mostra no lugar e
  tamanho guardados. Durante busca ou filtro Favoritos, o widget fica
  oculto e o arrastar desligado, como já valia para as áreas. Conteúdo
  do card se adapta à largura sem estourar no celular.
- Controle novo (alça) nasceu no padrão visual EMOHOUSE, com estilo
  crítico embutido no `index.html` e `hub.css?v=3.5`, nos dois temas.
- `sw.js` 3.5.

## Hub 3.6 — rodinha do Cabelo em 1 segundo (19/12/2026)

- Fábio adorou o Calendário da Bruna como está; só a rodinha de
  loading ao trocar o ano encurtou de 2 para **1 segundo**, no meio
  da tela, mantendo todo o resto.
- `sw.js` 3.6.

## Hub 3.7 — arrasto restaurado + redimensionar tipo Android (19/12/2026)

- Retorno de Fábio: o drag and drop bugou depois do widget/tamanhos na
  grade. Causa: o índice de inserção usava `getBoundingClientRect` dos
  cartões em transição FLIP, oscilando com tamanhos variáveis; e a alça
  de redimensionar sempre visível conflitada com o gesto de arrastar.
- Arrasto de volta ao comportamento que funcionava perfeitamente:
  segurar levanta, segue o dedo, outros trocam ao vivo com transição
  suave, soltar guarda a ordem. Índice calculado por retângulos de
  layout (offset), ignorando transform; widget participa sem quebrar.
- Redimensionar tipo widget do Android: ao segurar e soltar aparece a
  moldura com bolinhas na borda direita, embaixo e no canto; arrastar
  escolhe largura/altura com encaixe na grade (1×1, 2×1, 1×2, 2×2,
  largura toda ×1/×2), prévia ao vivo com rótulo do tamanho, soltar
  guarda; **Pronto**/tocar fora/Esc fecha a moldura. Moldura aberta não
  arrasta o cartão (gestos separados). Vale para áreas e widget,
  tamanhos lembrados por pessoa neste aparelho e no backup; tamanhos
  antigos migram (pequeno→1×1, médio→2×1, grande→largura toda ×1).
- Sem controle cru/branco; moldura na paleta EMOHOUSE nos dois temas.
- `sw.js` 3.7, `hub.css?v=3.7`.

## Hub 3.8 — Informações importantes comportado, widgets separados (19/12/2026)

- Retorno de Fábio: o card era tão grande que bugava a página inicial.
  Causa: nascia largura toda e a grade crescia com o conteúdo
  (`grid-auto-rows:minmax(150px,auto)`), empurrando a homepage.
- Contenção verificada antes de publicar: grade com linhas fixas de
  150px, card com altura máxima da célula e rolagem interna do que não
  cabe; nenhum widget estoura, empurra ou quebra a grade no celular,
  em qualquer tamanho (1×1 até largura toda ×2).
- Cada categoria/informação (saudação, Finanças, Estoque, Cabelo,
  Automações) pode ser um **widget separado** próprio na grade —
  padrão novo, 1×1 comportado — ou **unida** no card Informações
  importantes (padrão 2×1). Fábio escolhe quais juntar e quais
  separar em Ajustes → Informações importantes e no Editar Áreas
  (card do widget + um cartão por informação com o estado).
- Widgets separados arrastam e redimensionam tipo Android como as
  áreas, com ordem/tamanho lembrados por pessoa neste aparelho e no
  backup (mesmas chaves de ordem/tamanhos/casa_hoje; agrupamento vai
  dentro da configuração do card). Quem já tinha o card ligado migra
  para informações separadas; unir de novo é uma escolha nos Ajustes.
- Arrasto restaurado da 3.7 intacto; favoritos/pin/temas preservados;
  sem controle cru (estilo crítico embutido + `hub.css?v=3.8`).
- `sw.js` 3.8.

## Hub 3.9 — Cronograma do Fábio no hub (19/12/2026)

- Fábio aprovou a Hub 3.8 (“Ótimo!”) e pediu só isto agora; Automações
  (e os próximos webhooks) ficam para outro momento.
- Origem: `Fabinhooh/Cronograma-do-Fabio` (único candidato nas buscas
  cronograma/agenda/rotina; repositório original intacto, só origem).
  Nova área `cronograma/` com a mesma lógica dele: rotina base a cada
  4 dias do marco 13/02/2026 (Banheiro/Barba alternando, Filtro Ar,
  Umidificador, Secadora/Aspirador), checklist de 3 estados com notas,
  tarefas extras, diário/lembretes, relatório CSV e modos lista/calendário.
- No máximo sincronização + design, como combinado: estética EMOHOUSE
  (índigo/creme, Claro padrão/Escuro pelo tema do hub, sem tema próprio),
  botão Hub, usuário logado discreto, lua/sol, sem controle cru,
  sem diálogos nativos (toast e excluir em dois toques), texto do
  usuário escapado.
- **Sincronização automática por usuário**: gaveta `schedule_state`
  (house_id + user_id) no mesmo Supabase/casa — cada pessoa tem o seu
  Cronograma, ninguém vê o do outro. SQL pronto em
  `schema-supabase-cronograma.sql`, para Fábio rodar uma vez; enquanto a
  tabela não existir, funciona neste aparelho e avisa honestamente.
  Mescla registro a registro com carimbos e lápides (exclusão também
  sincroniza); relê e mescla sobre o mais novo, como no Cabelo.
- **JSON local mantido**: mesmas chaves `fabio_*` de sempre (dados de
  quem já usava o app original neste aparelho são aproveitados),
  exportar no mesmo formato de antes (com carimbos a mais, ignorados
  pelo app original) e importar com prévia, **Mesclar / Substituir
  tudo / Cancelar** e **Desfazer importação**. Arquivo antigo sem
  carimbos vale pela data de exportação dele.
- Cartão na inicial e no Editar Áreas (favoritar, fixar, arrastar,
  redimensionar, ocultar/renomear como as outras áreas). Backup
  completo inclui a gaveta `schedule_state` do usuário e as chaves
  locais do Cronograma, com prévia e escolha na restauração.
- `sw.js` 3.9 (área no cache offline; `unpkg.com` do Lucide no cache
  de CDN), `hub.css?v=3.9`.
- Melhorias futuras anotadas, sem implementar agora: aprimorar o
  Cronograma (o que Fábio sugerir), depois Automações com os próximos
  webhooks, e o restante do plano parte por parte.

## Hub 3.10 — Acesso direto ao Cronograma (19/12/2026)

- Abrir `/cronograma/` direto, fora do hub: **com sessão** no mesmo
  domínio abre direto e sincroniza; **sem sessão** (ou sessão inválida)
  não mostra os dados locais do aparelho — volta ao login do hub
  (`?voltar=cronograma`) e, depois de e-mail/senha + PIN, retorna ao
  Cronograma; **offline com sessão** abre local e sincroniza quando a
  internet voltar. Recuperação de senha continua só pelo hub, sem
  Redirect URL do Cronograma.

## Hub 3.11 — Acesso completo e convidado nas áreas diretas (19/12/2026)

- Abrir uma área direto sem login (Cronograma, Cabelo, Automações, Mais;
  Finanças/Estoque já tinham portão próprio) mostra a tela de acesso
  completa do hub: PIN de quem já tem sessão/pessoa, e-mail e senha,
  criar conta com convite, pedir acesso, esqueci minha senha, outro
  usuário e **entrar como convidado**. Depois de entrar, volta direto
  para a área pedida.
- Convidado/offline sem conta: abre só neste aparelho, com aviso
  permanente “não está sincronizando”, dados isolados em chaves
  `convidado_*` (não vê dados sincronizados de outra pessoa e nada
  sincroniza). Ao entrar de verdade, o Cronograma mescla o que foi
  feito como convidado, sem perder o local.
- Cronograma ganhou a seta flutuante igual à do Cabelo da Bruna para
  ir direto ao mês/data atual, com o mês atual destacado.

## Hub 3.12 — Cronograma acompanha o ano atual (19/12/2026)

- Ao abrir, o Cronograma nasce no ano/mês atuais; se a página ficar
  aberta na virada do ano, vira sozinho para o novo ano. Ano digitado
  manualmente para consultar continua respeitado.

## Hub 3.13 — Loading de 1s ao digitar o ano no Cronograma (19/12/2026)

- Digitar um ano válido no Cronograma mostra a mesma rodinha do
  Calendário da Bruna: overlay no meio da tela com “Carregando
  datas…” por 1 segundo antes de mostrar o novo ano. Ano incompleto
  ou inválido não recarrega; ano atual automático, seta de data
  atual, acesso e sincronização preservados.
