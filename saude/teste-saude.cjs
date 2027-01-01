'use strict';
/* Testes locais da lógica pura de Saúde (node teste-saude.cjs). */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log('  ok - ' + label); }
  else { failed++; console.log('  FALHOU - ' + label); }
}

const script = html.split('<script>\n')[1].split('</script>')[0];
try { new vm.Script(script); ok(true, 'script principal compila'); }
catch (e) { ok(false, 'script principal compila: ' + e.message); }

const pure = html.split('/* === SAUDE PURE START === */')[1]
  .split('/* === SAUDE PURE END === */')[0];
const api = new Function(pure + `
  return {sanitizeSaudeState, mergeSaudeStates, validateSaudeImport,
    saudeCounts, dueDateOf, upcomingRecords, searchRecords, profileMatches,
    weightHistory, profileSummary, ageLabel, leveFromVidaWellness,
    numOrNull, categoryNamesOf, addWaterToLeve, leveDayTotals,
    leveEntriesOn, monthCells, sanitizeSettings, goalFor, goalStatus,
    dayGoalMarks, crossedGoals, recentDaysSeries, mergeSettings};`)();

const now = 1700000000000;
const today = '2026-12-31';
let state = api.sanitizeSaudeState({format: 'emohouse-saude',
  profiles: [
    {id: 'p1', kind: 'pessoa', name: 'Fábio', birth: '1990-05-10',
     createdAt: now, updatedAt: now},
    {id: 'p2', kind: 'pet', name: 'Bidu', species: 'cachorro', breed: 'vira-lata',
     birth: '2024-06-15', createdAt: now, updatedAt: now},
    {id: 'p3', kind: 'alien', name: 'Estranho', createdAt: now, updatedAt: now},
    {id: 'p4', kind: 'pet', name: 'Sumido', deleted: true,
     createdAt: now, updatedAt: now},
    {id: 'p5', kind: 'pessoa', name: '   ', createdAt: now, updatedAt: now}
  ],
  records: [
    {id: 'r1', profileId: 'p1', type: 'consulta', title: 'Dentista',
     date: '2026-12-01', nextDate: '2027-01-10', notes: 'limpeza',
     createdAt: now, updatedAt: now},
    {id: 'r2', profileId: 'p1', type: 'remedio', title: 'Vitamina D',
     date: '2026-11-01', nextDate: '2026-12-20', dose: '1 cápsula',
     schedule: 'de manhã', createdAt: now, updatedAt: now},
    {id: 'r3', profileId: 'p2', type: 'vacina', title: 'Antirrábica',
     date: '2026-06-01', nextDate: '2027-06-01',
     createdAt: now, updatedAt: now},
    {id: 'r4', profileId: 'p1', type: 'medida', title: '',
     date: '2026-12-01', weightKg: '80,5', heightCm: 172,
     createdAt: now, updatedAt: now},
    {id: 'r5', profileId: 'p1', type: 'medida', title: 'Medida',
     date: '2026-12-20', weightKg: 79.8, createdAt: now, updatedAt: now},
    {id: 'r6', profileId: 'p1', type: 'consulta', title: 'Oftalmo',
     date: '2027-01-05', createdAt: now, updatedAt: now},
    {id: 'r7', profileId: 'p1', type: 'exame', title: 'Sangue',
     date: '2026-10-01', docTitle: 'Hemograma',
     docLink: 'javascript:alert(1)', createdAt: now, updatedAt: now},
    {id: 'r8', profileId: 'p4', type: 'vacina', title: 'Do perfil excluído',
     date: '2026-12-01', nextDate: '2027-01-02',
     createdAt: now, updatedAt: now},
    {id: 'r9', profileId: 'p1', type: 'tipo-estranho', title: 'Coisa',
     date: '31/12/2026', nextDate: 'ontem', weightKg: 99999,
     createdAt: now, updatedAt: now},
    {id: 'r10', profileId: '', type: 'consulta', title: 'Sem perfil',
     createdAt: now, updatedAt: now},
    {id: 'r11', profileId: 'p1', type: 'consulta', title: '',
     createdAt: now, updatedAt: now}
  ],
  leve: [
    {id: 'l1', owner: 'fabio', date: '2026-12-30', mood: 'tranquilo',
     energy: 'boa', sleep: '7h', createdAt: now, updatedAt: now},
    {id: 'l2', owner: 'vizinho', date: '2026-12-30', mood: 'x',
     createdAt: now, updatedAt: now},
    {id: 'l3', owner: 'bruna', date: 'sem-data', mood: 'x',
     createdAt: now, updatedAt: now}
  ]});

/* Sanitize */
ok(state.profiles.length === 4, 'perfil sem nome é descartado');
ok(state.profiles.find(p => p.id === 'p3').kind === 'pessoa',
  'kind estranho cai em pessoa');
ok(state.records.length === 9, 'registro sem perfil ou sem título é descartado');
ok(state.records.find(r => r.id === 'r4').title === 'Medida',
  'medida sem título ganha título padrão');
ok(state.records.find(r => r.id === 'r4').weightKg === 80.5,
  'peso com vírgula brasileira é lido');
ok(state.records.find(r => r.id === 'r7').docLink === '',
  'docLink javascript: é recusado');
const r9 = state.records.find(r => r.id === 'r9');
ok(r9.type === 'observacao' && r9.date === '' && r9.nextDate === '' &&
   r9.weightKg === null, 'tipo/data/peso estranhos caem no padrão seguro');
ok(state.leve.length === 2 &&
   state.leve.find(w => w.id === 'l2').owner === 'casa',
  'leve sem data é descartado e dono estranho vira casa');
ok(api.numOrNull('', 0, 10) === null && api.numOrNull('1,25', 0, 10) === 1.25 &&
   api.numOrNull(-1, 0, 10) === null, 'numOrNull trata vazio, vírgula e faixa');
const dup = api.sanitizeSaudeState({profiles: [
  {id: 'p1', name: 'Antigo', updatedAt: now},
  {id: 'p1', name: 'Novo', updatedAt: now + 5}]});
ok(dup.profiles.length === 1 && dup.profiles[0].name === 'Novo',
  'sanitize deduplica id ficando com o mais novo');

/* Vencimentos */
ok(api.dueDateOf(state.records.find(r => r.id === 'r1'), today) === '2027-01-10',
  'dueDateOf prefere a próxima data');
ok(api.dueDateOf(state.records.find(r => r.id === 'r6'), today) === '2027-01-05',
  'consulta futura sem retorno conta como compromisso');
ok(api.dueDateOf(state.records.find(r => r.id === 'r7'), today) === '',
  'data passada sem próxima data não vira vencimento');
const upcoming = api.upcomingRecords(state, today, 30);
ok(upcoming.map(x => x.record.id).join(',') === 'r2,r6,r1',
  'chegando: vencido, compromisso e retorno em ordem; vacina distante e perfil excluído fora');
ok(upcoming[0].inDays === -11 && upcoming[0].profile.name === 'Fábio',
  'vencido traz dias negativos e o perfil');

/* Resumo e peso */
const summary = api.profileSummary(state, 'p1', today);
ok(summary.next.consulta.record.id === 'r6' && summary.next.consulta.inDays === 5,
  'resumo: próxima consulta é a mais perto');
ok(summary.next.remedio.record.id === 'r2' && summary.next.remedio.inDays === -11,
  'resumo: remédio vencido não some');
ok(summary.next.vacina === null, 'resumo: sem vacina, null');
ok(summary.lastWeight.kg === 79.8 && summary.lastWeight.delta === -0.7,
  'resumo: último peso com variação desde o anterior');
const weights = api.weightHistory(state, 'p1');
ok(weights.length === 2 && weights[0].delta === null && weights[1].delta === -0.7,
  'histórico de peso ordenado com variação simples');
ok(api.ageLabel('2024-06-15', today) === '2 anos' &&
   api.ageLabel('2026-10-31', today) === '2 meses' &&
   api.ageLabel('', today) === '' && api.ageLabel('2027-01-01', today) === '',
  'idade em anos/meses, vazia sem nascimento ou no futuro');

/* Busca e filtros */
ok(api.searchRecords(state, {query: 'vitamina manha'}).length === 1,
  'busca sem acento em título + horários');
ok(api.searchRecords(state, {type: 'medida'}).length === 2, 'filtro por tipo');
ok(api.searchRecords(state, {profileId: 'p2'})[0].record.id === 'r3',
  'filtro por perfil');
ok(!api.searchRecords(state, {}).some(x => x.record.id === 'r8'),
  'registro de perfil excluído fora da busca');
ok(api.profileMatches(state.profiles[1], 'cachorro vira') &&
   !api.profileMatches(state.profiles[0], 'cachorro'),
  'busca de perfil por espécie/raça');

/* Saúde leve antiga da Vida */
const imported = api.leveFromVidaWellness([
  {id: 'w1', date: '2026-12-29', owner: 'bruna', sleep: 'dormi bem',
   water: 'uns 2 litros', walk: '40 min', mood: 'animada', note: 'dia bom',
   createdAt: now, updatedAt: now + 1},
  {id: 'w2', date: '2026-12-28', owner: 'fabio', sleep: '', water: '',
   walk: '', mood: 'cansado', note: '', createdAt: now, updatedAt: now},
  {id: 'w3', date: '2026-12-27', owner: 'fabio', mood: 'apagado',
   deleted: true, createdAt: now, updatedAt: now},
  {id: 'w4', date: 'quebrada', owner: 'fabio', mood: 'x'},
  null, 'lixo'
]);
ok(imported.length === 2, 'importação da Vida ignora apagado e quebrado');
ok(imported[0].id === 'w1' && imported[0].owner === 'bruna' &&
   imported[0].mood === 'animada' && imported[0].sleep === 'dormi bem' &&
   imported[0].energy === '' && imported[0].createdAt === now,
  'importação preserva id, dona, humor, sono e criação; energia fica vazia');
ok(imported[0].note === 'Água: uns 2 litros · Caminhada: 40 min · dia bom',
  'água e caminhada antigas entram na anotação, nada se perde');
ok(api.leveFromVidaWellness(null).length === 0 &&
   api.leveFromVidaWellness(undefined).length === 0,
  'importação sem dado antigo devolve vazio');

/* Merge + export/import */
const outro = api.sanitizeSaudeState({
  profiles: [{id: 'p1', kind: 'pessoa', name: 'Fábio S.',
    birth: '1990-05-10', createdAt: now, updatedAt: now + 200}],
  records: [{id: 'r1', profileId: 'p1', type: 'consulta', title: 'Dentista',
    date: '2026-12-01', nextDate: '', deleted: true,
    createdAt: now, updatedAt: now + 200}],
  leve: imported});
const merged = api.mergeSaudeStates(state, outro);
ok(merged.profiles.find(p => p.id === 'p1').name === 'Fábio S.',
  'merge: edição mais nova vence');
ok(merged.records.find(r => r.id === 'r1').deleted,
  'merge: lápide do outro aparelho exclui aqui');
ok(merged.profiles.some(p => p.id === 'p2') &&
   merged.leve.some(w => w.id === 'w1') && merged.leve.some(w => w.id === 'l1'),
  'merge: o que só existe de um lado entra');
const counts = api.saudeCounts(state);
ok(counts.profiles === 3 && counts.records === 9 && counts.leve === 2 &&
   counts.trashed === 1, 'contagens de perfis, registros, leve e lixeira');
const exported = JSON.stringify(state);
ok(api.validateSaudeImport(JSON.parse(exported)) === '',
  'import aceita o próprio export');
ok(api.validateSaudeImport({format: 'emohouse-acervo', items: []}) !== '',
  'import recusa formato de outra área');
ok(api.validateSaudeImport({profiles: [], records: [], leve: []}) === '',
  'import aceita o contrato puro {profiles, records, leve}');
const roundTrip = api.sanitizeSaudeState(JSON.parse(exported));
ok(roundTrip.profiles.length === state.profiles.length &&
   roundTrip.records.length === state.records.length &&
   roundTrip.leve.length === state.leve.length,
  'ida e volta preserva perfis, registros e leve');

/* Categorias criáveis, várias por registro (2027-01-01) */
const comCats = api.sanitizeSaudeState({format: 'emohouse-saude',
  profiles: [{id: 'p1', kind: 'pessoa', name: 'Fábio', createdAt: now, updatedAt: now}],
  categories: [
    {id: 'c1', name: 'Dentista', createdAt: now, updatedAt: now},
    {id: 'c2', name: 'Alergia', createdAt: now, updatedAt: now},
    {id: 'c3', name: '  ', createdAt: now, updatedAt: now},
    {id: 'c4', name: 'Apagada', deleted: true, createdAt: now, updatedAt: now}],
  records: [
    {id: 'r1', profileId: 'p1', type: 'consulta', title: 'Limpeza',
     categories: ['c1', 'c2', 'c1', 'c4', 'sumida', 42, ''],
     createdAt: now, updatedAt: now},
    {id: 'r2', profileId: 'p1', type: 'observacao', title: 'Sem categoria',
     createdAt: now, updatedAt: now}],
  leve: []});
ok(comCats.categories.length === 3, 'categoria sem nome é descartada, lápide fica');
ok(comCats.records[0].categories.join(',') === 'c1,c2,c4,sumida',
  'registro guarda várias categorias, sem repetir nem lixo');
ok(comCats.records[1].categories.length === 0,
  'registro antigo sem categorias continua válido');
ok(api.categoryNamesOf(comCats, comCats.records[0]).join(',') === 'Dentista,Alergia',
  'nomes das categorias ignoram apagada e desconhecida');
ok(api.searchRecords(comCats, {categoryId: 'c2'}).length === 1 &&
   api.searchRecords(comCats, {categoryId: 'c1'})[0].record.id === 'r1',
  'filtro por categoria');
ok(api.searchRecords(comCats, {query: 'alergia'}).length === 1,
  'busca por texto encontra a categoria');
ok(api.saudeCounts(comCats).categories === 2 &&
   api.saudeCounts(comCats).trashed === 1,
  'contagens incluem categorias e sua lixeira');

/* Água e passos no registro leve */
const leveAgua = api.sanitizeSaudeState({leve: [
  {id: 'l1', owner: 'fabio', date: '2027-01-01', waterMl: '1500', steps: 6000,
   createdAt: now, updatedAt: now},
  {id: 'l2', owner: 'fabio', date: '2026-12-31', waterMl: 99999, steps: -5,
   createdAt: now, updatedAt: now},
  {id: 'l3', owner: 'bruna', date: '2027-01-01', mood: 'bem',
   createdAt: now, updatedAt: now}]});
ok(leveAgua.leve[0].waterMl === 1500 && leveAgua.leve[0].steps === 6000,
  'água (ml) e passos são guardados');
ok(leveAgua.leve[1].waterMl === null && leveAgua.leve[1].steps === null,
  'água/passos fora da faixa viram null, sem quebrar o registro');
ok(leveAgua.leve[2].waterMl === null && leveAgua.leve[2].steps === null,
  'registro leve antigo sem água/passos continua válido');
const soma = api.addWaterToLeve(leveAgua, 'fabio', '2027-01-01', 200, now + 10);
ok(soma.waterMl === 1700 && soma.id === 'l1',
  'botão bebi água soma no registro do dia que já existe');
const novoDia = api.addWaterToLeve(leveAgua, 'bruna', '2027-01-02', 500, now + 11);
ok(novoDia.waterMl === 500 && novoDia.owner === 'bruna' &&
   leveAgua.leve.filter(w => !w.deleted).length === 4,
  'bebi água cria o registro do dia quando ainda não há');
ok(api.addWaterToLeve(leveAgua, 'fabio', '2027-01-01', 0, now) === null &&
   api.addWaterToLeve(leveAgua, 'fabio', 'quebrada', 200, now) === null,
  'medida inválida não mexe em nada');
const totais = api.leveDayTotals(leveAgua, '2027-01-01', 'fabio');
ok(totais.waterMl === 1700 && totais.steps === 6000 && totais.entries === 1,
  'somas do dia por dono');
ok(api.leveDayTotals(leveAgua, '2027-01-01', '').waterMl === 1700 &&
   api.leveDayTotals(leveAgua, '2026-01-01', '').entries === 0,
  'somas do dia de todos; dia vazio é zero, sem erro');
ok(api.leveEntriesOn(leveAgua, '2027-01-01', '').length === 2,
  'registros do dia para o calendário');

/* Calendário */
const jan27 = api.monthCells(2027, 0);
ok(jan27.length === 36 && jan27[5] === '2027-01-01' &&
   jan27[jan27.length - 1] === '2027-01-31',
  'grade de janeiro/2027 começa na sexta e tem 31 dias');
const fev28 = api.monthCells(2028, 1);
ok(fev28.includes('2028-02-29') && !fev28.includes('2028-02-30'),
  'fevereiro bissexto tem 29 dias');

/* Ajustes de medidas e metas por perfil (2027-01-01) */
const ajustesPadrao = api.sanitizeSettings(null);
ok(ajustesPadrao.waterPresets.map(p => p.ml).join(',') === '200,300,500,1000' &&
   ajustesPadrao.waterPresets[0].label === '1 copo' &&
   ajustesPadrao.waterPresets[2].label === '1 garrafa' &&
   ajustesPadrao.goals.fabio.waterGoalMl === null &&
   ajustesPadrao.goals.bruna.stepsGoal === null &&
   ajustesPadrao.goals.casa.waterGoalMl === null,
  'medidas padrão 200/300/500/1000, sem meta imposta a nenhum perfil');
const ajustes = api.sanitizeSettings({waterPresets: [
    {label: 'garrafinha', ml: 350}, {label: 'lixo', ml: 99999}, 'x'],
  goals: {fabio: {waterGoalMl: 3000, stepsGoal: '8000', updatedAt: now},
    bruna: {waterGoalMl: 2000, stepsGoal: null, updatedAt: now},
    casa: {waterGoalMl: 'lixo', stepsGoal: 5000, updatedAt: now},
    vizinho: {waterGoalMl: 9999}},
  updatedAt: now});
ok(ajustes.waterPresets.length === 1 && ajustes.waterPresets[0].ml === 350 &&
   ajustes.goals.fabio.waterGoalMl === 3000 &&
   ajustes.goals.fabio.stepsGoal === 8000 &&
   ajustes.goals.bruna.waterGoalMl === 2000 &&
   ajustes.goals.bruna.stepsGoal === null &&
   ajustes.goals.casa.waterGoalMl === null &&
   ajustes.goals.casa.stepsGoal === 5000 && !ajustes.goals.vizinho,
  'meta de cada perfil é saneada separada; dono estranho fora');
ok(api.sanitizeSettings({waterPresets: []}).waterPresets.length === 4,
  'lista de medidas vazia volta ao padrão, nunca fica sem botão');
ok(api.goalFor(ajustes, 'bruna').waterGoalMl === 2000 &&
   api.goalFor(ajustes, 'estranho').stepsGoal === 5000,
  'goalFor devolve a meta do perfil; estranho cai em Casa');

/* Migração da referência compartilhada antiga */
const migrado = api.sanitizeSettings({waterGoalMl: 2500, stepsGoal: 7000,
  updatedAt: now});
ok(migrado.goals.fabio.waterGoalMl === 2500 &&
   migrado.goals.bruna.waterGoalMl === 2500 &&
   migrado.goals.casa.stepsGoal === 7000 &&
   migrado.goals.fabio.updatedAt === now,
  'referência antiga compartilhada vira padrão inicial dos três, sem perder');
const limpo = api.sanitizeSettings({waterGoalMl: 2500, stepsGoal: 7000,
  goals: {fabio: {waterGoalMl: null, stepsGoal: null, updatedAt: now + 9},
    bruna: {waterGoalMl: 1800, stepsGoal: null, updatedAt: now + 9},
    casa: {waterGoalMl: null, stepsGoal: null, updatedAt: now + 9}},
  updatedAt: now + 9});
ok(limpo.goals.fabio.waterGoalMl === null &&
   limpo.goals.bruna.waterGoalMl === 1800,
  'com goals presente, campo antigo não ressuscita meta limpa');

/* Meta batida, destaque e cruzamento */
const comMetas = api.sanitizeSaudeState({settings: {goals: {
    fabio: {waterGoalMl: 2000, stepsGoal: 6000, updatedAt: now},
    bruna: {waterGoalMl: 1500, stepsGoal: null, updatedAt: now},
    casa: {waterGoalMl: null, stepsGoal: null, updatedAt: now}},
    updatedAt: now},
  leve: [
    {id: 'm1', owner: 'fabio', date: '2027-01-01', waterMl: 2100,
     steps: 5000, createdAt: now, updatedAt: now},
    {id: 'm2', owner: 'bruna', date: '2027-01-01', waterMl: 1000,
     steps: 9000, createdAt: now, updatedAt: now},
    {id: 'm3', owner: 'casa', date: '2027-01-01', waterMl: 5000,
     steps: 20000, createdAt: now, updatedAt: now},
    {id: 'm4', owner: 'fabio', date: '2026-12-31', waterMl: 2000,
     steps: 6000, createdAt: now, updatedAt: now}]});
const statusFabio = api.goalStatus(comMetas, 'fabio', '2027-01-01');
ok(statusFabio.waterMet && !statusFabio.stepsMet && statusFabio.anyMet,
  'Fábio bateu a água dele, não os passos dele');
ok(!api.goalStatus(comMetas, 'bruna', '2027-01-01').anyMet,
  'Bruna é medida pela meta dela, não pela do Fábio nem pela soma');
ok(!api.goalStatus(comMetas, 'casa', '2027-01-01').anyMet,
  'Casa sem meta nunca bate nem fica devendo, mesmo com muito registro');
ok(api.dayGoalMarks(comMetas, '2027-01-01', 'fabio').owners.join(',') === 'fabio' &&
   api.dayGoalMarks(comMetas, '2027-01-01', '').owners.join(',') === 'fabio' &&
   !api.dayGoalMarks(comMetas, '2027-01-01', 'bruna').any,
  'destaque do calendário: filtro por dono e Todos sem misturar perfis');
ok(api.goalStatus(comMetas, 'fabio', '2026-12-31').waterMet &&
   api.goalStatus(comMetas, 'fabio', '2026-12-31').stepsMet,
  'atingir exatamente a meta também conta como batida');
const cruzou = api.crossedGoals({waterMl: 1900, steps: 7000},
  {waterMl: 2100, steps: 7500}, {waterGoalMl: 2000, stepsGoal: 6000});
ok(cruzou.water && !cruzou.steps,
  'parabéns só no cruzamento; já estava acima não repete');
ok(!api.crossedGoals({waterMl: 0, steps: 0}, {waterMl: 5000, steps: 5000},
    {waterGoalMl: null, stepsGoal: null}).water,
  'sem meta escolhida, nada cruza e nada cobra');
const serie = api.recentDaysSeries(comMetas, 'fabio', '2027-01-01', 7);
ok(serie.length === 7 && serie[0].date === '2026-12-26' &&
   serie[6].date === '2027-01-01' && serie[6].waterMl === 2100 &&
   serie[6].waterGoalMl === 2000 && serie[6].waterMet &&
   serie[5].stepsMet && serie[0].waterMl === 0 && !serie[0].waterMet,
  'série de 7 dias do gráfico: total, meta do perfil e 🏆 por dia');

/* Merge/export com o contrato novo */
const outroAparelho = api.sanitizeSaudeState({
  categories: [{id: 'c1', name: 'Dentista (renomeada)',
    createdAt: now, updatedAt: now + 500}],
  settings: {waterPresets: [{label: '1 copo', ml: 250}],
    goals: {fabio: {waterGoalMl: 2500, stepsGoal: null, updatedAt: now + 500},
      bruna: {waterGoalMl: null, stepsGoal: null, updatedAt: 0},
      casa: {waterGoalMl: null, stepsGoal: null, updatedAt: 0}},
    updatedAt: now + 500},
  leve: [{id: 'l9', owner: 'fabio', date: '2027-01-01', waterMl: 300,
    steps: 1000, createdAt: now, updatedAt: now + 500}]});
const mergedNovo = api.mergeSaudeStates(
  api.sanitizeSaudeState({...comCats, leve: leveAgua.leve,
    settings: {goals: {
      fabio: {waterGoalMl: 2000, stepsGoal: 6000, updatedAt: now},
      bruna: {waterGoalMl: 1800, stepsGoal: 7000, updatedAt: now + 900},
      casa: {waterGoalMl: null, stepsGoal: null, updatedAt: now}},
      updatedAt: now}}),
  outroAparelho);
ok(mergedNovo.categories.find(c => c.id === 'c1').name === 'Dentista (renomeada)' &&
   mergedNovo.categories.some(c => c.id === 'c2'),
  'merge: categoria renomeada vence e as outras ficam');
ok(mergedNovo.settings.waterPresets[0].ml === 250 &&
   mergedNovo.settings.goals.fabio.waterGoalMl === 2500 &&
   mergedNovo.settings.goals.bruna.waterGoalMl === 1800 &&
   mergedNovo.settings.goals.bruna.stepsGoal === 7000,
  'merge: medidas novas vencem e meta de cada perfil vence a sua, sem apagar a do outro');
const mergeLegado = api.mergeSettings(
  {goals: {fabio: {waterGoalMl: 3000, stepsGoal: null, updatedAt: now + 100},
     bruna: {waterGoalMl: null, stepsGoal: null, updatedAt: 0},
     casa: {waterGoalMl: null, stepsGoal: null, updatedAt: 0}},
   updatedAt: now + 100},
  {waterGoalMl: 2500, stepsGoal: 7000, updatedAt: now});
ok(mergeLegado.goals.fabio.waterGoalMl === 3000 &&
   mergeLegado.goals.bruna.stepsGoal === 7000,
  'merge com aparelho antigo: meta nova fica, referência antiga preenche o resto');
const exportNovo = JSON.stringify(mergedNovo);
const voltaNovo = api.sanitizeSaudeState(JSON.parse(exportNovo));
ok(api.validateSaudeImport(JSON.parse(exportNovo)) === '' &&
   voltaNovo.categories.length === mergedNovo.categories.length &&
   voltaNovo.records[0].categories.join(',') === 'c1,c2,c4,sumida' &&
   voltaNovo.settings.goals.fabio.waterGoalMl === 2500 &&
   voltaNovo.settings.goals.bruna.waterGoalMl === 1800 &&
   voltaNovo.settings.goals.bruna.stepsGoal === 7000 &&
   voltaNovo.leve.some(w => w.waterMl === 1700 && w.steps === 6000),
  'backup export/import preserva categorias criadas, água, passos e metas por perfil');
ok(api.validateSaudeImport({categories: []}) === '',
  'import aceita arquivo só com categorias');

/* HTML: controles novos presentes */
['categoryFilter', 'water-settings', 'add-water', 'cal-day',
 'form-new-category', 'fWater', 'fSteps',
 'fWaterGoal-', 'fStepsGoal-', "['fabio', 'bruna', 'casa']",
 'goal-chart', '.cal-day.goal', 'confettiLeve',
 'prefers-reduced-motion', '🏆'].forEach(marker =>
  ok(html.includes(marker), 'HTML tem ' + marker));
ok(!/streak|sequência de dias/i.test(html.replace(/sem sequência[^<]*/gi, '')),
  'sem sequência/streak de dias na meta (decisão de Fábio)');

console.log('\nSaúde: ' + passed + ' passaram, ' + failed + ' falharam.');
process.exit(failed ? 1 : 0);
