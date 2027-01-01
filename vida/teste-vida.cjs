'use strict';
/* Testes locais/mock da lógica pura da Vida (itens 8–16).
   Extrai o bloco VIDA PURE de index.html e exercita com dados de exemplo.
   Rodar: node vida/teste-vida.cjs */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const start = html.indexOf('/* === VIDA PURE START === */');
const end = html.indexOf('/* === VIDA PURE END === */');
if (start < 0 || end < 0) { console.error('Bloco puro não encontrado'); process.exit(1); }
/* OWNERS/DATE_TYPES vivem fora do bloco puro na página */
const OWNERS = {casa: 'Casa', fabio: 'Fábio', bruna: 'Bruna'};
const DATE_TYPES = ['Aniversário', 'Aniversário de namoro/casamento', 'Data querida', 'Lembrar de ligar', 'Outro'];
const pure = html.slice(start, end);
const api = new Function('OWNERS', 'DATE_TYPES', pure + `
  return {sanitizeVidaState, mergeVidaStates, validateVidaImport, vidaCounts,
    searchPlaces, shoppingSuggestions, consumptionForecastDays,
    aggregateCalendar, calendarByDay, recipeShoppingItems, recipeSteps,
    upcomingDates, nextOccurrence, toggleOutingCheck, resetOutingChecks,
    outingProgress, telHref, whatsappHref, wellnessByOwner, saudeLeveRecent,
    cleanRecipeCategories, recipeCategoryCatalog, recipeMatchesFilter,
    groupRecipesByCategory, RECIPE_CATEGORY_SUGGESTIONS};
`)(OWNERS, DATE_TYPES);

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('FALHA ' + name + (extra ? ' — ' + extra : '')); }
}
const TODAY = '2027-01-10';

/* 8. Onde está */
console.log('8. Onde está');
const places = [
  {id: '1', name: 'Carregador reserva do notebook', room: 'Escritório', detail: 'gaveta de cima, caixa azul', owner: 'fabio'},
  {id: '2', name: 'Certidão de nascimento', room: 'Quarto', detail: 'pasta de documentos', owner: 'casa'},
  {id: '3', name: 'Secador de cabelo', room: 'Banheiro', detail: 'armário espelhado', owner: 'bruna'},
  {id: '4', name: 'Apagado', room: 'Sala', detail: '', owner: 'casa', deleted: true}
];
check('busca sem acento acha certidão', api.searchPlaces(places, 'certidao', 'todos').length === 1);
check('busca por cômodo', api.searchPlaces(places, 'banheiro', 'todos')[0].name.includes('Secador'));
check('busca por duas palavras', api.searchPlaces(places, 'carregador gaveta', 'todos').length === 1);
check('filtro por dono', api.searchPlaces(places, '', 'bruna').length === 1);
check('apagado não aparece', api.searchPlaces(places, 'apagado', 'todos').length === 0);
check('sem busca lista todos vivos', api.searchPlaces(places, '', 'todos').length === 3);

/* 9. Compras pelo ritmo */
console.log('9. Compras pelo ritmo');
const estoque = {
  items: [
    {id: 'a', name: 'Arroz 5kg', qty: 1, unit: 'un', alertRed: 1, alertOrange: 2, reserveQty: 0, expiry: ''},
    {id: 'b', name: 'Leite', qty: 6, unit: 'un', alertRed: 1, alertOrange: 3, reserveQty: 4, expiry: '2027-01-15'},
    {id: 'c', name: 'Café', qty: 2, unit: 'un', alertRed: 0, alertOrange: 0, reserveQty: 2, expiry: ''},
    {id: 'd', name: 'Azeite', qty: 10, unit: 'un', alertRed: 1, alertOrange: 2, reserveQty: 8, expiry: '2028-01-01'},
    {id: 'e', name: 'Detergente', qty: 0, unit: 'un', alertRed: 1, alertOrange: 3}
  ],
  movements: [
    {itemId: 'c', type: 'acabou', date: '2026-12-01T10:00:00', qty: 1},
    {itemId: 'c', type: 'acabou', date: '2026-12-08T10:00:00', qty: 1},
    {itemId: 'c', type: 'acabou', date: '2026-12-15T10:00:00', qty: 1}
  ]
};
const listas = {
  lists: [{id: 'L1', name: 'Mantimentos', templateId: 'mantimentos'}],
  items: [{id: 'i1', listId: 'L1', title: 'Detergente', done: false},
          {id: 'i2', listId: 'L1', title: 'Arroz 5kg', done: true}]
};
const sugg = api.shoppingSuggestions(estoque, listas, TODAY);
const byName = Object.fromEntries(sugg.map(s => [s.name, s]));
check('crítico + sem reserva sugere', !!byName['Arroz 5kg'] &&
  byName['Arroz 5kg'].reasons.some(r => r.includes('crítico')) &&
  byName['Arroz 5kg'].reasons.some(r => r.includes('sem reserva')));
check('item feito na lista não conta como já listado', byName['Arroz 5kg'].alreadyListed === false);
check('validade próxima sugere', !!byName['Leite'] &&
  byName['Leite'].reasons.some(r => r.includes('validade em 5 dias')));
check('ritmo: café dura ~14 dias e sugere', !!byName['Café'] &&
  byName['Café'].forecastDays === 14 &&
  byName['Café'].reasons.some(r => r.includes('ritmo')));
check('em uso acabou + reserva sugere abrir', !!byName['Café'] &&
  byName['Café'].reasons.some(r => r.includes('abrir a reserva')));
check('item abastecido não sugere', !byName['Azeite']);
check('acabou sugere e marca já na lista', !!byName['Detergente'] &&
  byName['Detergente'].alreadyListed === true);
check('mais urgente primeiro', sugg[0].name === 'Detergente');
check('sem estoque, sem sugestão', api.shoppingSuggestions(null, null, TODAY).length === 0);
check('forecast sem eventos é null',
  api.consumptionForecastDays({id: 'x', name: 'X', qty: 3}, []) === null);

/* 10. Calendário unificado */
console.log('10. Calendário unificado');
const sources = {
  cronograma: {
    customTasks: [{id: 't1', name: 'Trocar areia', start: '2027-01-08', freq: 3}],
    completedTasks: {'2027-01-11': {t1: {status: 'done', note: ''}}},
    generalReminders: [{id: 'r1', text: 'Ligar para a mãe', date: '2027-01-12'}]
  },
  cabelo: {config: {interval: 4, anchor: '2027-01-09'}, notas: {'2027-01-13': 'cortar as pontas'}},
  documentos: {documents: [
    {name: 'Seguro do carro', expiresAt: '2027-01-20', warrantyEnd: ''},
    {name: 'Geladeira', expiresAt: '', warrantyEnd: '2027-01-25'},
    {name: 'Apagado', expiresAt: '2027-01-20', deleted: true}]},
  financas: {
    notes: [{name: 'Notebook', installments: {kind: 'cartao', count: 3,
      firstDue: '2027-01-15', amounts: [100, 100, 100], paid: [0], cancelledFrom: null}}],
    fixedExpenses: [{name: 'Internet', day: 10, val: 99.9}]
  },
  saudeCasa: {
    cares: [{name: 'Caixa de gordura', nextDate: '2027-01-18', room: 'Cozinha'}],
    equipments: [{name: 'Ar-condicionado', warrantyUntil: '2027-01-22'}]
  },
  saude: {
    profiles: [{id: 'pf1', kind: 'pessoa', name: 'Bruna'},
               {id: 'pf2', kind: 'pet', name: 'Mingau'}],
    records: [
      {id: 'r1', profileId: 'pf1', type: 'consulta', title: 'Dentista',
       date: '2027-01-19', nextDate: '2027-01-26'},
      {id: 'r2', profileId: 'pf2', type: 'vacina', title: 'V4 felina',
       date: '2027-01-21', nextDate: ''},
      {id: 'r3', profileId: 'pf1', type: 'remedio', title: 'Vitamina D',
       date: '2027-01-15', nextDate: '2027-02-15', dose: '1 cápsula',
       schedule: 'de manhã'},
      {id: 'r4', profileId: 'pf1', type: 'consulta', title: 'Apagada',
       date: '2027-01-19', deleted: true},
      {id: 'r5', profileId: 'pf1', type: 'medida', title: 'Peso',
       date: '2027-01-19'}],
    leve: [
      {id: 'l1', owner: 'bruna', date: '2027-01-09', mood: 'bem'},
      {id: 'l2', owner: 'bruna', date: '2027-01-10', mood: 'ótima'},
      {id: 'l3', owner: 'fabio', date: '2027-01-10', mood: 'ok'},
      {id: 'l4', owner: 'bruna', date: '2027-01-08', deleted: true}]
  },
  listas: {
    lists: [{id: 'L2', name: 'Lembretes'}],
    items: [{listId: 'L2', title: 'Renovar receita', fields: {due: '2027-01-14T09:00'}},
            {listId: 'L2', title: 'Feito', done: true, fields: {due: '2027-01-14'}}]
  },
  estoque: {items: [{name: 'Iogurte', expiry: '2027-01-16'}]},
  dates: [{person: 'Bruna', type: 'Aniversário', month: 1, day: 20, year: 1995}]
};
const events = api.aggregateCalendar(sources, '2027-01-10', '2027-01-31');
const titles = events.map(e => e.date + ' ' + e.title);
check('cronograma recorrente entra (11,14,17…)', titles.some(t => t.startsWith('2027-01-11 Trocar')) &&
  titles.some(t => t.startsWith('2027-01-14 Trocar')));
check('cronograma feito marcado', events.find(e => e.date === '2027-01-11').detail === 'feito');
check('lembrete do cronograma', titles.some(t => t.includes('Ligar para a mãe')));
check('cabelo a cada 4 dias (13,17…)', titles.some(t => t.startsWith('2027-01-13 Dia de lavar')));
check('observação do cabelo', titles.some(t => t.includes('cortar as pontas')));
check('documento vencimento + garantia, apagado fora',
  titles.some(t => t.includes('Seguro do carro')) &&
  titles.some(t => t.includes('Geladeira')) &&
  !titles.some(t => t.includes('Apagado')));
check('parcela do mês com pago', events.some(e => e.title === 'Notebook (1/3)' &&
  e.detail.includes('pago')));
check('despesa fixa no dia 10', titles.some(t => t.startsWith('2027-01-10 Internet')));
check('manutenção da casa cuidado + garantia', titles.some(t => t.includes('Caixa de gordura')) &&
  titles.some(t => t.includes('Ar-condicionado')));
check('manutenção com label novo e rota antiga',
  events.find(e => e.title.includes('Caixa de gordura')).areaLabel === 'Manutenção da casa' &&
  events.find(e => e.title.includes('Caixa de gordura')).href === '../saude-casa/');
check('saúde consulta + retorno no calendário',
  titles.some(t => t.startsWith('2027-01-19 Dentista')) &&
  events.some(e => e.date === '2027-01-26' && e.title === 'Dentista' &&
    e.detail.includes('retorno')));
check('saúde vacina do pet e remédio com dose',
  events.some(e => e.title === 'V4 felina' && e.detail.includes('Mingau')) &&
  events.some(e => e.title === 'Vitamina D' && e.detail.includes('1 cápsula')));
check('saúde label/href próprios, apagado e medida fora do calendário',
  events.filter(e => e.area === 'saude').every(e =>
    e.areaLabel === 'Saúde' && e.href === '../saude/') &&
  !titles.some(t => t.includes('Apagada')) &&
  !titles.some(t => t.includes('Peso')));
check('lista com data, feito fora', titles.some(t => t.includes('Renovar receita')) &&
  !titles.some(t => t.includes('Feito')));
check('validade do estoque', titles.some(t => t.includes('Iogurte')));
check('data querida com idade', events.some(e => e.title === 'Bruna' && e.detail.includes('faz 32')));
check('ordenado por data', events.every((e, i) => i === 0 || events[i - 1].date <= e.date));
check('fora do período não entra',
  api.aggregateCalendar(sources, '2027-02-01', '2027-02-28')
    .every(e => e.date >= '2027-02-01'));
const byDay = api.calendarByDay(events);
check('agrupa por dia', (byDay['2027-01-20'] || []).length >= 2);
check('fontes vazias não quebram', api.aggregateCalendar({}, '2027-01-01', '2027-01-31').length === 0);

/* 12. Receitas -> compras */
console.log('12. Receitas');
const recipe = {title: 'Bolo de banana',
  ingredients: '3 bananas maduras\n2 ovos\n1 xícara de aveia\n200 g de farinha\ncanela a gosto\n- 1 colher de sopa de mel',
  steps: '1. Amassar as bananas\nMisturar tudo\n\nAssar por 30 min'};
const items = api.recipeShoppingItems(recipe);
check('ingredientes viram itens', items.length === 6);
check('quantidade e nome lidos', items[0].qty === '3' && items[0].name === 'bananas maduras');
check('xícara lida como unidade', items[2].unit === 'xícara' && items[2].name === 'aveia');
check('gramas lidas', items[3].qty === '200' && items[3].unit === 'g');
check('sem quantidade mantém o texto', items[4].name === 'canela a gosto' && items[4].qty === '');
check('passos numerados limpos', api.recipeSteps(recipe).length === 3 &&
  api.recipeSteps(recipe)[0] === 'Amassar as bananas');

/* 12b. Categorias de receita (criáveis, várias por receita) */
console.log('12b. Categorias de receita');
check('sugestões iniciais presentes',
  ['Café da manhã', 'Almoço', 'Café da tarde', 'Janta', 'Lanche prático',
   'Sem glúten', 'Proteína'].every(c => api.RECIPE_CATEGORY_SUGGESTIONS.includes(c)));
check('limpa, apara e deduplica sem acento/caixa',
  JSON.stringify(api.cleanRecipeCategories(
    [' Janta ', 'janta', 'Sem  Glúten', '', 42, 'Proteína'])) ===
  JSON.stringify(['Janta', 'Sem Glúten', 'Proteína']));
check('categoria em texto (import) vira lista',
  JSON.stringify(api.cleanRecipeCategories('Almoço, Proteína; Janta')) ===
  JSON.stringify(['Almoço', 'Proteína', 'Janta']));
const catState = api.sanitizeVidaState({recipes: [
  {id: 'r1', title: 'Omelete', categories: ['Café da manhã', 'Proteína', 'proteina']},
  {id: 'r2', title: 'Bolo antigo'},
  {id: 'r3', title: 'Salada', categories: ['Almoço', 'Sem glúten', 'Da Bruna']},
  {id: 'r4', title: 'Apagada', categories: ['Fantasma'], deleted: true}],
  recipeCategories: ['Sem lactose']});
check('receita antiga sem categorias continua válida',
  catState.recipes.find(r => r.id === 'r2').categories.length === 0);
check('várias categorias por receita, sem repetir',
  JSON.stringify(catState.recipes[0].categories) ===
  JSON.stringify(['Café da manhã', 'Proteína']));
check('catálogo da casa guarda criada + usadas, não a de apagada',
  catState.recipeCategories.includes('Sem lactose') &&
  catState.recipeCategories.includes('Da Bruna') &&
  !catState.recipeCategories.includes('Fantasma'));
const catalog = api.recipeCategoryCatalog(catState.recipeCategories, catState.recipes);
check('catálogo: sugestões primeiro, criadas depois, sem duplicar',
  catalog[0] === 'Café da manhã' &&
  catalog.indexOf('Da Bruna') > catalog.indexOf('Sobremesa') &&
  catalog.filter(c => c.toLowerCase() === 'proteína').length === 1);
check('filtro por categoria sem acento',
  api.recipeMatchesFilter(catState.recipes[2], 'cat:sem gluten') === true &&
  api.recipeMatchesFilter(catState.recipes[2], 'cat:janta') === false);
check('filtro sem categoria e favoritas',
  api.recipeMatchesFilter(catState.recipes[1], 'sem-categoria') === true &&
  api.recipeMatchesFilter({favorite: true, categories: []}, 'favoritas') === true &&
  api.recipeMatchesFilter(catState.recipes[0], 'todas') === true);
const groups = api.groupRecipesByCategory(catState.recipes, catalog);
const groupOf = name => groups.find(g => g.category === name);
check('agrupa e receita aparece em cada grupo dela',
  groupOf('Café da manhã').recipes[0].title === 'Omelete' &&
  groupOf('Proteína').recipes[0].title === 'Omelete' &&
  groupOf('Sem glúten').recipes[0].title === 'Salada' &&
  groupOf('Da Bruna').recipes[0].title === 'Salada');
check('sem categoria por último e grupo vazio fora',
  groups[groups.length - 1].category === 'Sem categoria' &&
  groups[groups.length - 1].recipes[0].title === 'Bolo antigo' &&
  !groupOf('Janta'));
const mergedCats = api.mergeVidaStates(
  {recipes: [{id: 'r1', title: 'Omelete', categories: ['Proteína'], updatedAt: 10}],
   recipeCategories: ['Sem lactose']},
  {recipes: [{id: 'r9', title: 'Sopa', categories: ['Janta'], updatedAt: 1}],
   recipeCategories: ['Da Bruna']});
check('mescla/sync preserva categorias das receitas e do catálogo',
  mergedCats.recipes.find(r => r.id === 'r1').categories.includes('Proteína') &&
  mergedCats.recipeCategories.includes('Sem lactose') &&
  mergedCats.recipeCategories.includes('Da Bruna') &&
  mergedCats.recipeCategories.includes('Janta'));
check('export/import (sanitize) preserva categorias',
  JSON.stringify(api.sanitizeVidaState(JSON.parse(JSON.stringify(catState)))
    .recipes[2].categories) ===
  JSON.stringify(['Almoço', 'Sem glúten', 'Da Bruna']));

/* 12c. Confete da etapa final (presença no HTML; visual é teste no aparelho) */
console.log('12c. Confete do modo cozinha');
check('confete sem biblioteca externa, com reduced-motion respeitado',
  html.includes('launchConfetti') &&
  html.includes("matchMedia('(prefers-reduced-motion: reduce)')") &&
  html.includes('@media (prefers-reduced-motion: reduce)') &&
  html.includes('confetti-layer') && html.includes('cook-done-badge'));
check('celebra uma vez por chegada ao final',
  html.includes('cookState.celebrated'));

/* 15. Datas próximas */
console.log('15. Datas queridas');
const dates = [
  {id: '1', person: 'Bruna', type: 'Aniversário', month: 1, day: 20, year: 1995, remindDays: 14},
  {id: '2', person: 'Fábio', type: 'Aniversário', month: 1, day: 5, year: null, remindDays: 7},
  {id: '3', person: 'Hoje', type: 'Data querida', month: 1, day: 10, year: null, remindDays: 0},
  {id: '4', person: 'Bissexto', type: 'Aniversário', month: 2, day: 29, year: 2000, remindDays: 7}
];
const up = api.upcomingDates(dates, TODAY, null);
check('hoje vem primeiro', up[0].rec.person === 'Hoje' && up[0].inDays === 0);
check('próxima em 10 dias com idade', up[1].rec.person === 'Bruna' && up[1].inDays === 10 && up[1].turning === 32);
check('já passou vai para o ano que vem', up.find(u => u.rec.person === 'Fábio').date === '2028-01-05');
check('lembrete gentil dentro da janela', up[1].remind === true && up[0].remind === true);
check('29/02 em ano comum vira 28/02', api.nextOccurrence(dates[3], TODAY) === '2027-02-28');
check('janela de 30 dias filtra', api.upcomingDates(dates, TODAY, 30).length === 2 &&
  api.upcomingDates(dates, TODAY, 60).length === 3);

/* 16. Ao sair */
console.log('16. Não esquecer ao sair');
let outing = {id: 'o1', name: 'Mercado', icon: '🛒',
  items: [{id: 'a', text: 'Lista'}, {id: 'b', text: 'Sacolas'}, {id: 'c', text: 'Carteira'}],
  checks: {}, updatedAt: 1};
outing = api.toggleOutingCheck(outing, 'a', 100);
outing = api.toggleOutingCheck(outing, 'b', 101);
check('marcar conta progresso', api.outingProgress(outing).done === 2);
outing = api.toggleOutingCheck(outing, 'a', 102);
check('desmarcar volta', api.outingProgress(outing).done === 1);
outing = api.toggleOutingCheck(outing, 'a', 103);
outing = api.toggleOutingCheck(outing, 'c', 104);
check('completo quando marca tudo', api.outingProgress(outing).complete === true);
const reset = api.resetOutingChecks(outing, 200);
check('recomeçar limpa marcas e mantém modelo',
  api.outingProgress(reset).done === 0 && reset.items.length === 3 && reset.name === 'Mercado');
check('item inexistente não marca', api.outingProgress(
  api.toggleOutingCheck(outing, 'zzz', 300)).done === 3);

/* 14. Emergência + 13. Saúde leve + estado/mescla */
console.log('14/13/estado');
check('tel com DDD ganha +55', api.telHref('(48) 99999-1234') === 'tel:+5548999991234');
check('whatsapp wa.me', api.whatsappHref('48 99999-1234') === 'https://wa.me/5548999991234');
check('sem telefone, sem link', api.telHref('') === '' && api.whatsappHref('') === '');
const wellness = [
  {owner: 'bruna', date: '2027-01-09', sleep: 'bem'},
  {owner: 'fabio', date: '2027-01-10', sleep: 'ok'},
  {owner: 'bruna', date: '2027-01-10', sleep: 'ótimo'},
  {owner: 'bruna', date: '2027-01-08', deleted: true}
];
check('saúde leve por dono, recente primeiro',
  api.wellnessByOwner(wellness, 'bruna').length === 2 &&
  api.wellnessByOwner(wellness, 'bruna')[0].date === '2027-01-10');
check('espelho da saúde leve lê saude_state.leve por dono',
  api.saudeLeveRecent(sources.saude, 'bruna').length === 2 &&
  api.saudeLeveRecent(sources.saude, 'bruna')[0].date === '2027-01-10' &&
  api.saudeLeveRecent(sources.saude, 'casa').length === 0 &&
  api.saudeLeveRecent(null, 'bruna').length === 0);
const merged = api.mergeVidaStates(
  {places: [{id: 'p1', name: 'A', room: 'Sala', updatedAt: 10}],
   emergency: {address: 'velho', updatedAt: 5}},
  {places: [{id: 'p1', name: 'A', room: 'Quarto', updatedAt: 20},
            {id: 'p2', name: 'B', room: 'Sala', updatedAt: 1}],
   emergency: {address: 'novo', updatedAt: 9}});
check('mescla vale o mais novo por registro',
  merged.places.length === 2 &&
  merged.places.find(p => p.id === 'p1').room === 'Quarto' &&
  merged.emergency.address === 'novo');
check('import inválido recusado', api.validateVidaImport({foo: 1}) !== '' &&
  api.validateVidaImport(null) !== '');
check('import válido aceito', api.validateVidaImport({format: 'emohouse-vida'}) === '');
const sanitized = api.sanitizeVidaState({
  places: [{name: 'X', link: 'javascript:alert(1)', photo: 'data:text/html;base64,AAAA'}],
  dates: [{person: 'Y', month: 13, day: 40}]});
check('link/foto perigosos limpos', sanitized.places[0].link === '' && sanitized.places[0].photo === '');
check('data inválida descartada', sanitized.dates.length === 0);
check('contagens ignoram apagados',
  api.vidaCounts({places: [{name: 'A'}, {name: 'B', deleted: true}]}).places === 1);

console.log('\n' + passed + ' passaram, ' + failed + ' falharam');
process.exit(failed ? 1 : 0);
