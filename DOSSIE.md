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
  referência, com restaurar padrão 4 dias/04-10-2025. Observações,
  seleções e configuração ficam neste aparelho, com exportar/importar
  JSON. **Relatório por período:** de/até, total de lavagens,
  observações e seleções; CSV com BOM e PDF via impressão formatada.
