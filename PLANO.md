# EMOHOUSE — Plano completo do hub unificado

> Mantra: **Qualidade de vida = tempo livre + conforto = liberdade.**
> Como a homepage que o pai do Fábio fez no GeoCities em 2002/2004 com os sites
> que mais acessava, o EMOHOUSE reúne o que a casa mais usa na vida real —
> tudo num só lugar, uma coisa de cada vez.

## Arquitetura (decisão registrada)

**Vários arquivos/pastas por área, conversando entre si — não um arquivo único gigante.**

- GitHub Pages aceita muitos arquivos e pastas num repositório só; não há
  limite de um arquivo por repositório. Cada área é uma pasta com seu
  `index.html`; o hub é o `index.html` da raiz.
- `shared/` guarda o que é comum (tema do hub, ponte de sessão).
- Vantagens: cada área evolui sem quebrar as outras, o navegador só baixa a
  área aberta, e futuramente tudo pode morar no mini servidor de casa do
  mesmo jeito — pastas por área, um armazenamento só.
- **Uma gaveta de dados por área** no mesmo projeto Supabase, mesma casa e
  mesmos usuários: `house_state` (Estoque), `finance_state` (Finanças) e,
  quando nascerem, gavetas próprias para Automações e demais áreas. Nenhuma
  área sobrescreve a outra.
- **Login único + PIN por pessoa + foto/inicial única.** O hub sempre mostra
  a escolha de área ao entrar; nunca volta direto à última área.
- **Segredos fora do frontend, sempre.** Endereço de webhook é segredo: nunca
  entra no site público. Comando real só por função protegida no servidor ou
  pelo mini servidor/Home Assistant.
- Cupom fiscal guarda a **chave de acesso de 44 dígitos** + link de consulta
  da NFC-e do estado; foto é opcional e temporária.
- Offline/PWA com `sw.js` único do hub; Supabase nunca é cacheado;
  exportação JSON/CSV continua como rede de segurança.
- Repositórios antigos (Estoque_EMOHOUSE, Soberania-Financeira) ficam no ar
  como segurança durante a transição. Nada é apagado sem decisão do Fábio.

## Fase 0 — Núcleo unificado (esta entrega)

- [x] Hub/Casa: login único (e-mail/senha sempre como alternativa ao PIN),
      escolha de área sempre, inicial minimalista só com botões, busca,
      favoritos fixados, ajustes ⚙️, tema claro/escuro e instalar app.
- [x] Finanças 1.0 em `financas/` (Cupons moram só aqui dentro).
- [x] Estoque 1.0 em `estoque/` (nome da área: Estoque, pendendo confirmação
      final do Fábio entre Estoque/Mantimentos).
- [x] Automações em `automacoes/`: cômodos, dispositivos, categorias e
      favoritos cadastráveis; comandos reais aguardando etapa protegida.
- [x] Mais em `mais/`: entrada **+** para áreas secundárias/futuras; Vouchers moram só nas Finanças.
- [ ] Fábio adiciona as Redirect URLs do hub no Supabase (ver DOSSIE.md).
- [ ] Teste real nos aparelhos de Fábio e Bruna; só então os endereços
      antigos viram reserva oficial.

## Fase 1 — Organizar a página inicial do hub (decidir com o Fábio)

- Como montar todas as áreas na página inicial: ordem, tamanhos, o que é
  atalho, o que fica em Mais, cartões da Casa reordenáveis/ocultáveis por pessoa.
- Busca global da casa (item, cupom, voucher, dispositivo, documento).
- Ações rápidas: lançar cupom, registrar gasto, lista de compras, ar ligado/desligado.

## Fase 2 — Áreas pessoais e da Bruna (em andamento; ordem combinada: Cabelo da Bruna → Cronograma do Fábio com Supabase/JSON → Automações → organizar a Casa)

- [x] **Cronograma do Fábio** em `cronograma/` (de `Fabinhooh/Cronograma-do-Fabio`): tarefas distribuídas pelos dias do mês, estética EMOHOUSE, sincronização automática **por usuário** na gaveta `schedule_state`, JSON local com importar/exportar (prévia, mesclar/substituir, desfazer). Aprimorar depois, com as sugestões do Fábio.
- [x] **Calendário do Cabelo da Bruna** em `cabelo/` (de `Fabinhooh/Calendario-do-Cabelo`): lavagem a cada 4 dias; calendário geral da casa, observações/seleções/config sincronizadas na gaveta `hair_state` para todos os usuários, importar/exportar JSON com controle.
- **Lembretes** da casa e pessoais, com alertas no chat sem repetição.
- **Listas** (Shopee e outras), compartilháveis.

## Fase 3 — Casa prática

- **Cofre de documentos** — garantias, manuais e notas, ligados ao cupom de compra.
- **Saúde/manutenção da casa** — revisões e trocas com lembretes (filtro, pilhas, ar).
- **Rastreio de pedidos online**.
- **Sites/favoritos e salvos** — a aba de favoritos do hub, homenagem direta
  à homepage do pai.
- **Pesquisa de preço em supermercados** cadastrados pelo Fábio, ligada à
  lista de compras do Estoque.

## Fase 4 — Dinheiro além do ciclo

- **Investimentos** — acompanhamento simples, sem virar aplicativo de banco.
- Alertas financeiros no chat (vencimentos, vouchers, orçamento) — já
  agendados; refinar com o uso real.

## Fase 5 — Jogos, homepage e projetos

- **Jogos de Fábio** — SongGuess, MarketGuessr (adivinhar preço dos itens da
  despensa) e os próximos que ele desenvolver.
- **Homepage de Fábio** — estilo blog, acessível dentro e fora do hub.
- **Projetos de Fábio** — vitrine e andamento dos projetos.
- **Sobre** — linha do tempo do EMOHOUSE, do GeoCities do pai até aqui.

## Fase 6 — Casa inteligente de verdade

- Alexa integrada (rotinas, voz, lista) — versão futura, por decisão do Fábio.
- Comandos das Automações por função protegida (webhooks SEQUEmatic sem
  segredo no navegador), cenas (Dormir, Acordar, Cheguei, Sair, Cinema),
  estado honesto do dispositivo e histórico de quem comandou.
- Mini servidor caseiro com **Home Assistant** como cérebro local; ESP32,
  ZigBee para sensores a bateria, Wi-Fi onde precisa de banda, rede cabeada
  na infraestrutura fixa.
- Controle termostático do ar por sensor — só com decisão expressa do Fábio.

## Fase 7 — Soberania completa

- Migrar o Supabase para dentro de casa (mesmo desenho, endereço novo),
  backups locais e, mais adiante, IA local para resumos e anomalias com os
  dados ficando em casa.
- Revisão final de acessibilidade, desempenho e documentação: o EMOHOUSE
  finalizado como o site definitivo da casa.

## Regras permanentes

1. Uma coisa de cada vez, por partes, com teste e aprovação do Fábio.
2. Nada de pendência vaga: passo de painel é descrito clique a clique.
3. Dados da casa são da casa: exportação sempre disponível, sem aprisionamento.
4. Segredo nunca no frontend nem no chat.
5. Cada área nova nasce com gaveta própria, interruptores para comportamento
   opinativo e entrada no plano acima.
