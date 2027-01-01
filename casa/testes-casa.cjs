/* Testes locais da Casa (LEVA 1) — lógica pura, sem rede.
   Rodar: node casa/testes-casa.cjs */
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('./casa-core.js');

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

/* Estados de exemplo no formato real das gavetas das áreas. */
const HOJE = '2027-01-15';
const src = {
  estoque: {
    items: [
      { id: 'i1', name: 'Arroz integral', qty: 2, unit: 'kg', cat: 'Alimentos',
        expiry: '2027-01-18', establishment: 'Mercado Bom', price: 21.9,
        tags: ['Despensa'], barcode: '7891234567890', location: 'Despensa' },
      { id: 'i2', name: 'Detergente', qty: 1, unit: 'un', cat: 'Limpeza', price: 3.5 }
    ],
    receipts: [
      { id: 'r1', establishment: 'Mercado Bom', date: '2027-01-10', total: 150.25,
        discount: 5, accessKey: '4'.repeat(44), items: [{ name: 'Arroz' }], notes: '' }
    ],
    movements: [
      { id: 'm1', date: '2027-01-11T10:00:00', type: 'entrada', itemName: 'Arroz integral', qty: 2, source: 'cupom', user: 'Fábio' }
    ]
  },
  financas: {
    notes: [
      { id: 'n1', date: '2027-01-10', store: 'Mercado Bom', val: 150.25,
        key: '4'.repeat(44), method: 'Pix', user: 'Fábio', scope: 'Casa',
        notes: 'webhook https://exemplo.test/webhook?token=segredo123 não pode sair',
        items: [] },
      { id: 'n2', date: '2026-12-20', store: 'Loja de eletros', val: 900,
        method: 'Cartão', user: 'Bruna',
        installments: { kind: 'cartao', count: 3, total: 900, firstDue: '2027-01-16',
          amounts: [300, 300, 300], paid: [0], cancelledFrom: null }, items: [] }
    ],
    vouchers: [
      { id: 'v1', store: 'Farmácia', val: 20, code: 'ABC123', dateGen: '2027-01-02',
        dateExp: '2027-01-20', used: false }
    ],
    fixedExpenses: [{ id: 'f1', name: 'Internet fibra', day: 15, val: 99.9 }],
    reserves: [{ id: 'c1', name: 'Emergência', goal: 5000,
      entries: [{ type: 'guardar', amount: 500 }, { type: 'retirar', amount: 100 }] }],
    reminders: [{ id: 'rem1', text: 'Pagar a fatura', date: HOJE }]
  },
  documentos: {
    categories: [{ id: 'cat-outros', name: 'Outros' }, { id: 'cat-bens', name: 'Bens e garantias' }],
    documents: [
      { id: 'd1', name: 'Garantia da geladeira', categoryId: 'cat-bens',
        type: 'garantia', tags: ['cozinha'], brandModel: 'Geladeira X',
        purchaseDate: '2026-02-01', value: 3200, warrantyEnd: '2027-02-01',
        expiresAt: '', notes: '', createdAt: 1700000000000, updatedAt: 1700000000000 },
      { id: 'd2', name: 'Contrato de internet', categoryId: 'cat-outros',
        type: 'contrato', expiresAt: '2027-01-14', notes: '' }
    ],
    history: [{ id: 'h1', documentId: 'd1', documentName: 'Garantia da geladeira',
      kind: 'criado', label: 'Ficha criada', date: '2027-01-05' }],
    inbox: []
  },
  prestadores: {
    providers: [
      { id: 'p1', name: 'Seu Zé Eletricista', specialties: ['Eletricista'],
        status: 'testado', stars: 5, badges: ['Pontual'], whatsapp: '48999998888',
        notes: '', history: [
          { id: 's1', date: '2027-01-08', description: 'Troca do disjuntor',
            cost: 180, payment: 'Pix', warrantyUntil: '2027-04-08', stars: 5 }
        ] },
      { id: 'p2', name: 'Indicado do vizinho', specialties: ['Encanador'],
        status: 'indicado', stars: null, badges: [], history: [] }
    ]
  },
  listas: {
    lists: [{ id: 'l1', name: 'Compras da semana', templateId: 'compras',
      owner: 'casa', tags: [], favorite: true, archived: false }],
    items: [
      { id: 'li1', listId: 'l1', title: 'Café em grãos', done: false,
        priority: 2, owner: 'fabio', tags: [], note: '', link: '',
        fields: { qty: 1, due: HOJE }, createdAt: 1700000000000 },
      { id: 'li2', listId: 'l1', title: 'Leite', done: true, doneAt: Date.parse('2027-01-12'),
        priority: 0, owner: 'casa', tags: [], fields: {}, createdAt: 1700000000000 }
    ],
    templates: []
  },
  manutencao: {
    cares: [{ id: 'cu1', name: 'Limpeza da caixa de gordura', type: 'Limpeza',
      room: 'Cozinha', lastDone: '2026-07-15', nextDate: HOJE,
      recurrence: { kind: 'intervalo', every: 6, unit: 'meses' }, notes: '' }],
    equipments: [{ id: 'e1', name: 'Ar-condicionado da sala', room: 'Sala',
      brandModel: 'Split 12000', purchaseDate: '2025-01-10',
      warrantyUntil: '2027-01-25', notes: '' }],
    history: [{ id: 'sh1', careId: 'cu1', careName: 'Filtro do ar', kind: 'feito',
      date: '2027-01-03', who: 'Fábio', cost: 0 }],
    inbox: [], rooms: []
  },
  saude: {
    profiles: [
      { id: 'pf1', kind: 'pessoa', name: 'Bruna', species: '', breed: '',
        birth: '1995-01-20', notes: '' },
      { id: 'pf2', kind: 'pet', name: 'Mingau', species: 'Gato',
        breed: 'SRD', birth: '2022-05-01', notes: 'manso' }
    ],
    records: [
      { id: 'sr1', profileId: 'pf1', type: 'consulta', title: 'Dentista',
        date: '2027-01-05', nextDate: '2027-01-17', notes: 'retorno' },
      { id: 'sr2', profileId: 'pf2', type: 'vacina', title: 'V4 felina',
        date: '2026-01-12', nextDate: '2027-01-12', notes: '' },
      { id: 'sr3', profileId: 'pf1', type: 'remedio', title: 'Vitamina D',
        date: '2027-01-01', nextDate: '', dose: '1 cápsula',
        schedule: 'de manhã', notes: '' },
      { id: 'sr4', profileId: 'pf1', type: 'medida', title: 'Peso',
        date: '2027-01-14', weightKg: 62.5, heightCm: 165, notes: '' },
      { id: 'sr5', profileId: 'pf2', type: 'sintoma', title: 'Espirrou',
        date: '2027-01-13', notes: 'só uma vez' },
      { id: 'sr6', profileId: 'pf1', type: 'exame', title: 'Sangue',
        date: '2027-01-09', nextDate: '2027-07-09', notes: '',
        docTitle: 'Resultado', docLink: 'https://exemplo.test/exame' },
      { id: 'sr7', profileId: 'pf1', type: 'observacao', title: 'Apagada',
        date: '2027-01-14', notes: '', deleted: true }
    ],
    leve: [
      { id: 'sl1', owner: 'bruna', date: HOJE, mood: 'tranquila',
        energy: 'boa', sleep: 'dormiu bem', note: '' }
    ]
  },
  cronograma: {
    customTasks: [{ id: 't1', name: 'Regar as plantas', start: '2027-01-13', freq: 2, color: '#4f46e5', icon: 'star' }],
    completedTasks: { '2027-01-15': { t1: { status: 'done', note: '' } },
      '2027-01-14': { academia: { status: 'done', note: 'cedo' } } },
    generalReminders: [{ id: 'g1', text: 'Ligar para a mãe', date: HOJE }]
  },
  cabelo: {
    config: { interval: 4, anchor: '2027-01-15' },
    notas: { '2027-01-15': 'Corte caprichado hoje', '2027-01-11': 'Hidratação' },
    selecao: ['2027-01-11', '2027-01-15']
  },
  casa: Core.sanitizeCasaState({
    capturas: [{ id: 'cap1', text: 'Trocar o filtro do ar', status: 'pendente',
      createdAt: Date.parse('2027-01-14'), updatedAt: Date.parse('2027-01-14') }],
    eventos: [{ id: 'ev1', date: '2027-01-01', title: 'Ano novo em casa',
      area: 'casa', note: '', createdAt: 1, updatedAt: 1 }],
    backups: [{ id: 'b1', at: Date.parse('2027-01-13T09:00:00'), kind: 'manual',
      createdAt: 1, updatedAt: 1 }]
  })
};

/* Leitor de zip STORE para conferir estrutura e CRC do que foi gerado. */
function unzipStore(bytes) {
  const buf = Buffer.from(bytes);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, 'EOCD não encontrado');
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    assert.strictEqual(buf.readUInt32LE(pos), 0x02014b50, 'assinatura central');
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const size = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localPos = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    assert.strictEqual(method, 0, 'método STORE');
    assert.strictEqual(buf.readUInt32LE(localPos), 0x04034b50, 'assinatura local');
    const lNameLen = buf.readUInt16LE(localPos + 26);
    const lExtraLen = buf.readUInt16LE(localPos + 28);
    const dataStart = localPos + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(dataStart, dataStart + size);
    assert.strictEqual(Core.crc32(new Uint8Array(data)), crc, 'CRC de ' + name);
    files[name] = data;
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

ok('busca global acha em várias áreas, sem acento e com filtro', () => {
  const geladeira = Core.searchHouse(src, 'geladeira');
  assert.ok(geladeira.some(r => r.area === 'documentos'));
  const eletricista = Core.searchHouse(src, 'eletricista');
  assert.ok(eletricista.some(r => r.area === 'prestadores'));
  const cafe = Core.searchHouse(src, 'cafe graos');
  assert.ok(cafe.some(r => r.area === 'listas' && r.title.includes('Café')));
  const cupom = Core.searchHouse(src, 'mercado bom', { area: 'estoque' });
  assert.ok(cupom.length && cupom.every(r => r.area === 'estoque'));
  assert.strictEqual(Core.searchHouse(src, 'xyzzy-inexistente').length, 0);
});

ok('resumo de hoje reúne vencimentos, compromissos, cuidados e cabelo', () => {
  const summary = Core.todaySummary(src, HOJE);
  const ids = summary.sections.map(s => s.id);
  ['vencimentos', 'compromissos', 'cuidados', 'cronograma', 'cabelo', 'listas', 'capturas']
    .forEach(id => assert.ok(ids.includes(id), 'seção ' + id));
  const venc = summary.sections.find(s => s.id === 'vencimentos');
  assert.ok(venc.items.some(i => i.title.includes('Contrato') && i.urgent));
  const cabelo = summary.sections.find(s => s.id === 'cabelo');
  assert.ok(cabelo.items[0].title.includes('Hoje é dia do cabelo'));
});

ok('linha do tempo deriva das áreas e filtra por área/data', () => {
  const all = Core.timelineEvents(src, {});
  assert.ok(all.some(e => e.area === 'prestadores' && e.date === '2027-01-08'));
  assert.ok(all.some(e => e.title === 'Ano novo em casa'));
  assert.ok(all[0].date >= all[all.length - 1].date, 'ordenada da mais nova');
  const soManutencao = Core.timelineEvents(src, { area: 'manutencao' });
  assert.ok(soManutencao.length &&
    soManutencao.every(e => e.area === 'manutencao'));
  const soSaude = Core.timelineEvents(src, { area: 'saude' });
  assert.ok(soSaude.length && soSaude.every(e => e.area === 'saude'));
  assert.ok(soSaude.some(e => e.title.includes('Dentista')));
  const periodo = Core.timelineEvents(src, { from: '2027-01-10', to: '2027-01-12' });
  assert.ok(periodo.every(e => e.date >= '2027-01-10' && e.date <= '2027-01-12'));
});

ok('prévia e filtro por período, com e sem registros sem data', () => {
  const counts = Core.previewCounts(src, { from: '2027-01-01', to: '2027-01-31', includeUndated: true });
  assert.strictEqual(counts['financas-lancamentos'], 1);
  assert.strictEqual(counts['estoque-itens'], 2, 'item sem validade entra como sem data');
  const semSemData = Core.previewCounts(src, { from: '2027-01-01', to: '2027-01-31', includeUndated: false });
  assert.strictEqual(semSemData['estoque-itens'], 1);
  const report = Core.buildReport(src, { from: '2027-01-01', to: '2027-01-31' });
  assert.ok(report.total > 10);
  assert.ok(report.categorias.every(c => c.count === c.rows.length));
});

const report = Core.buildReport(src, {
  from: '2027-01-01', to: '2027-01-31', includeUndated: true,
  now: '2027-01-15T12:00:00.000Z'
});
const reportTextAll = JSON.stringify(report);

ok('relatório não carrega segredo nem webhook', () => {
  assert.ok(!reportTextAll.includes('segredo123'));
  assert.ok(!reportTextAll.includes('webhook?token'));
  assert.ok(reportTextAll.includes('[link sigiloso removido]'));
  assert.ok(reportTextAll.includes('4'.repeat(44)), 'chave NFC-e fica (é dado do cupom)');
});

ok('CSV: um por categoria, ponto e vírgula, BOM e zip válido', () => {
  const files = Core.reportCsvFiles(report);
  assert.strictEqual(files.length, report.categorias.length);
  assert.ok(files[0].data.startsWith('\uFEFF'));
  assert.ok(files[0].data.split('\r\n')[0].includes(';'));
  const resolved = Core.resolveDownload(report, ['csv']);
  assert.strictEqual(resolved.kind, 'zip');
  const entries = unzipStore(resolved.data);
  assert.strictEqual(Object.keys(entries).length, report.categorias.length);
  assert.ok(Object.keys(entries).every(n => n.endsWith('.csv')));
});

ok('XLSX: zip OOXML válido, uma aba por categoria', () => {
  const resolved = Core.resolveDownload(report, ['xlsx']);
  assert.strictEqual(resolved.kind, 'single');
  assert.ok(resolved.filename.endsWith('.xlsx'));
  const entries = unzipStore(resolved.data);
  ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml',
   'xl/_rels/workbook.xml.rels', 'xl/styles.xml']
    .forEach(n => assert.ok(entries[n], n));
  const sheets = Object.keys(entries).filter(n => n.startsWith('xl/worksheets/'));
  assert.strictEqual(sheets.length, report.categorias.length);
  const workbook = entries['xl/workbook.xml'].toString('utf8');
  assert.strictEqual((workbook.match(/<sheet /g) || []).length, report.categorias.length);
  const firstSheet = entries[sheets[0]].toString('utf8');
  assert.ok(firstSheet.includes('<autoFilter'));
  assert.ok(firstSheet.includes('state="frozen"'));
});

ok('DOCX: zip OOXML válido com seção e tabela por categoria', () => {
  const resolved = Core.resolveDownload(report, ['docx']);
  assert.strictEqual(resolved.kind, 'single');
  const entries = unzipStore(resolved.data);
  ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']
    .forEach(n => assert.ok(entries[n], n));
  const doc = entries['word/document.xml'].toString('utf8');
  assert.ok(doc.includes('Relatório da casa'));
  assert.strictEqual((doc.match(/<w:tbl>/g) || []).length,
    report.categorias.filter(c => c.count > 0).length);
  assert.strictEqual((doc.match(/<\/w:tbl>/g) || []).length,
    (doc.match(/<w:tbl>/g) || []).length, 'toda tabela fecha');
  assert.ok(doc.includes('Garantia da geladeira'));
});

ok('JSON, XML, TXT e MD saem dos mesmos dados, com escape', () => {
  const json = JSON.parse(Core.reportToJson(report));
  assert.strictEqual(json.format, 'emohouse-relatorio-casa');
  assert.strictEqual(json.totalRegistros, report.total);
  const xml = Core.reportToXml(report);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<relatorioCasa'));
  assert.ok(!xml.includes('segredo123'));
  const tricky = Core.buildReport({
    listas: { lists: [{ id: 'l', name: 'A & B <teste> "aspas"', templateId: 'checklist' }], items: [] }
  }, { categoryIds: ['listas-listas'], now: report.geradoEm });
  assert.ok(Core.reportToXml(tricky).includes('A &amp; B &lt;teste&gt; &quot;aspas&quot;'));
  const txt = Core.reportToText(report);
  assert.ok(txt.includes('RELATÓRIO DA CASA'));
  assert.ok(txt.includes('Garantia da geladeira'));
  const md = Core.reportToMarkdown(report);
  assert.ok(md.includes('# Relatório da casa'));
  assert.ok(md.includes('| Documento |'));
});

ok('HTML autossuficiente com índice clicável e sem referência externa', () => {
  const html = Core.reportHtml(report);
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('href="#documentos-fichas"'));
  assert.ok(html.includes('id="documentos-fichas"'));
  assert.ok(!/<script|<link|src=|href="http/.test(html), 'sem referência externa');
  const print = Core.reportHtml(report, { print: true });
  assert.ok(print.includes('@media print'));
  assert.ok(print.includes('período:'));
});

ok('PDF real local: cabeçalho, xref e objetos conferem', () => {
  const pdf = Core.pdfFromReport(report);
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/WinAnsiEncoding'));
  assert.ok(text.includes('RELAT'));
  const startxref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.strictEqual(text.slice(startxref, startxref + 4), 'xref');
  const offsets = [...text.matchAll(/^(\d{10}) 00000 n/gm)].map(m => Number(m[1]));
  assert.ok(offsets.length >= 5);
  offsets.forEach((off, i) => {
    assert.ok(text.slice(off).startsWith((i + 1) + ' 0 obj'), 'offset do objeto ' + (i + 1));
  });
});

ok('seleção múltipla: único direto, vários num zip, pacote é tudo', () => {
  assert.strictEqual(Core.resolveDownload(report, ['pdf']).kind, 'print',
    'PDF avulso é a impressão do navegador');
  const multi = Core.resolveDownload(report, ['pdf', 'xlsx', 'json']);
  assert.strictEqual(multi.kind, 'zip');
  const names = Object.keys(unzipStore(multi.data));
  assert.strictEqual(names.length, 3);
  assert.ok(names.some(n => n.endsWith('.pdf')), 'PDF real dentro do zip');
  assert.ok(names.some(n => n.endsWith('.xlsx')));
  assert.ok(names.some(n => n.endsWith('.json')));
  const pacote = Core.resolveDownload(report, ['pacote']);
  assert.strictEqual(pacote.kind, 'zip');
  const pacoteNames = Object.keys(unzipStore(pacote.data));
  ['.pdf', '.html', '.docx', '.xlsx', '.json', '.xml', '.txt', '.md']
    .forEach(ext => assert.ok(pacoteNames.some(n => n.endsWith(ext)), 'pacote tem ' + ext));
  assert.ok(pacoteNames.some(n => n.startsWith('csvs/') && n.endsWith('.csv')),
    'pacote tem CSVs por categoria');
  assert.strictEqual(Core.resolveDownload(report, []), null);
});

ok('os 10 formatos existem, agrupados na ordem combinada', () => {
  assert.strictEqual(Core.REPORT_FORMATS.length, 10);
  assert.deepStrictEqual(Core.REPORT_FORMATS.map(f => f.id),
    ['pdf', 'html', 'docx', 'xlsx', 'csv', 'json', 'xml', 'txt', 'md', 'pacote']);
  assert.deepStrictEqual([...new Set(Core.REPORT_FORMATS.map(f => f.group))],
    ['Ler e compartilhar', 'Planilha', 'Dados', 'Texto simples', 'Tudo junto']);
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  ['Ler e compartilhar', 'Planilha', 'Dados', 'Texto simples', 'Tudo junto']
    .forEach(g => assert.ok(html.includes(g) || JSON.stringify(Core.REPORT_FORMATS).includes(g)));
  assert.ok(html.includes('search-collapse.js'));
  assert.ok(html.includes('data-area="casa"'));
});

ok('captura organiza para lista, documento, cuidado e arquivar', () => {
  const cap = src.casa.capturas[0];
  const paraLista = Core.organizeCapture(cap, 'lista', src, { listId: 'l1', now: 123 });
  assert.strictEqual(paraLista.area, 'listas');
  assert.strictEqual(paraLista.capture.status, 'organizada');
  assert.ok(paraLista.targetState.items.some(i => i.title === 'Trocar o filtro do ar' && i.listId === 'l1'));
  assert.strictEqual(src.listas.items.length, 2, 'estado original intacto');
  const paraDoc = Core.organizeCapture(
    { ...cap, link: 'https://exemplo.test/manual' }, 'documento', src, { now: 123 });
  assert.strictEqual(paraDoc.area, 'documentos');
  assert.ok(paraDoc.targetState.documents.some(d =>
    d.name === 'Trocar o filtro do ar' && d.externalLinks.length === 1));
  const paraCuidado = Core.organizeCapture(cap, 'cuidado', src, { room: 'Sala', now: 123 });
  assert.strictEqual(paraCuidado.area, 'manutencao');
  assert.ok(paraCuidado.targetState.cares.some(c => c.name === 'Trocar o filtro do ar' && c.room === 'Sala'));
  const arquivada = Core.organizeCapture(cap, 'arquivar', src, { now: 123 });
  assert.strictEqual(arquivada.capture.status, 'arquivada');
  assert.strictEqual(arquivada.targetState, null);
});

ok('estado da Casa mescla sem perder foto e sincroniza sem foto/segredo', () => {
  const local = Core.sanitizeCasaState({ capturas: [{
    id: 'c1', text: 'Foto do vazamento', photoName: 'vazamento.jpg',
    photoData: 'data:image/jpeg;base64,AAAA', status: 'pendente',
    createdAt: 1, updatedAt: 10 }] });
  const remote = Core.sanitizeCasaState({ capturas: [{
    id: 'c1', text: 'Foto do vazamento', photoName: 'vazamento.jpg',
    status: 'organizada', destino: 'cuidado', createdAt: 1, updatedAt: 20 }] });
  const merged = Core.mergeCasaStates(remote, local);
  assert.strictEqual(merged.capturas[0].status, 'organizada');
  assert.ok(merged.capturas[0].photoData, 'foto local preservada');
  const payload = Core.casaSyncPayload(merged);
  assert.ok(!JSON.stringify(payload).includes('base64'), 'foto não sobe para a gaveta');
  assert.strictEqual(Core.validateCasaImport({ format: 'emohouse-casa', capturas: [] }), '');
  assert.ok(Core.validateCasaImport({ qualquer: 1 }).includes('inválido'));
});

ok('papéis: convidado somente leitura, supremo gerencia pessoas', () => {
  const convidado = Core.roleInfo('convidado', false);
  assert.strictEqual(convidado.readOnly, true);
  assert.strictEqual(convidado.can.buscar, true);
  assert.strictEqual(convidado.can.apagar, false);
  assert.strictEqual(convidado.can.gerenciarPessoas, false);
  const guest = Core.roleInfo('', true);
  assert.strictEqual(guest.readOnly, true);
  const supremo = Core.roleInfo('supremo', false);
  assert.strictEqual(supremo.can.gerenciarPessoas, true);
  assert.strictEqual(supremo.can.relatorio, true);
  const usuario = Core.roleInfo('usuario', false);
  assert.strictEqual(usuario.can.organizar, true);
  assert.strictEqual(usuario.can.gerenciarPessoas, false);
});

ok('selo de backup deriva do registro e do pulso das gavetas', () => {
  const seal = Core.backupSeal(src.casa, { listas: '2027-01-14T08:00:00.000Z' });
  assert.strictEqual(seal.known, true);
  assert.strictEqual(seal.last.kind, 'pulso');
  const vazio = Core.backupSeal(Core.sanitizeCasaState(null), {});
  assert.strictEqual(vazio.known, false);
  assert.ok(vazio.text.includes('nenhum registro conhecido'));
});

ok('Saúde nova: busca, hoje, relatório e leve sem confundir manutenção', () => {
  assert.strictEqual(Core.AREA_BY_ID.manutencao.label, 'Manutenção da casa');
  assert.strictEqual(Core.AREA_BY_ID.manutencao.path, '../saude-casa/');
  assert.strictEqual(Core.AREA_BY_ID.saude.label, 'Saúde');
  assert.strictEqual(Core.AREA_BY_ID.saude.path, '../saude/');
  const mingau = Core.searchHouse(src, 'mingau vacina');
  assert.ok(mingau.some(r => r.area === 'saude' &&
    r.categoryId === 'saude-vacinas' && r.path === '../saude/'));
  const gordura = Core.searchHouse(src, 'caixa de gordura');
  assert.ok(gordura.some(r => r.area === 'manutencao'));
  const summary = Core.todaySummary(src, HOJE);
  const saudeHoje = summary.sections.find(s => s.id === 'saude');
  assert.ok(saudeHoje, 'seção Saúde no hoje');
  assert.ok(saudeHoje.items.some(i => i.title.includes('Dentista') &&
    i.area === 'saude' && i.path === '../saude/'));
  assert.ok(saudeHoje.items.some(i => i.title.includes('V4 felina') &&
    i.urgent), 'vacina vencida aparece gentil');
  assert.ok(!saudeHoje.items.some(i => i.title.includes('Vitamina D')),
    'remédio passado sem próxima data não cobra');
  const counts = Core.previewCounts(src, {});
  assert.strictEqual(counts['saude-perfis'], 2);
  assert.strictEqual(counts['saude-consultas'], 1);
  assert.strictEqual(counts['saude-sintomas-observacoes'], 1,
    'apagado fora');
  assert.strictEqual(counts['saude-leve'], 1);
  assert.strictEqual(counts['manutencao-cuidados'], 1);
  const rel = Core.buildReport(src, {
    categoryIds: ['saude-perfis', 'saude-medidas', 'saude-leve'] });
  assert.ok(rel.categorias.every(c => c.area === 'saude' &&
    c.areaLabel === 'Saúde'));
  assert.strictEqual(rel.categorias[1].rows[0]['Peso (kg)'], 62.5);
  /* Formato antigo: manutenção em src.saude continua lida. */
  const legado = Core.searchHouse({ saude: src.manutencao }, 'gordura');
  assert.ok(legado.some(r => r.area === 'manutencao'));
  /* Captura antiga de cuidado migra o destino. */
  const capAntiga = Core.sanitizeCasaState({ capturas: [{
    id: 'cx', text: 'Filtro', status: 'organizada', destino: 'cuidado',
    destinoArea: 'saude', createdAt: 1, updatedAt: 1 }] });
  assert.strictEqual(capAntiga.capturas[0].destinoArea, 'manutencao');
});


/* ---------- pacote 2027-01-01: áreas novas, categorias, Painel,
   CPF/CNPJ/Pix parcial, gráficos e backup das categorias ---------- */
const srcNovo = {
  vida: {
    places: [{ id: 'v1', name: 'Chave reserva', room: 'Gaveta da sala' }],
    recipes: [{ id: 'v2', title: 'Bolo de banana', categories: ['café da tarde'] }],
    photos: [{ id: 'v3', date: '2027-01-10', caption: 'Sala nova', room: 'Sala' }],
    dates: [{ id: 'v4', person: 'Bruna', type: 'aniversário', day: 20, month: 1 }]
  },
  arquivos: { files: [{ id: 'a1', name: 'Contrato aluguel.pdf',
    category: 'Casa', date: '2027-01-05', attachment: { name: 'contrato.pdf' } }] },
  playlist: {
    playlists: [{ id: 'pl1', name: 'Emo favoritas' }],
    tracks: [{ id: 't1', title: 'Helena', artist: 'My Chemical Romance',
      playlistId: 'pl1', createdAt: Date.parse('2027-01-09T12:00:00') }]
  },
  acervo: { items: [{ id: 'ac1', title: 'Dom Casmurro', type: 'livro',
    status: 'lendo', createdAt: Date.parse('2027-01-08T12:00:00') }] },
  automacoes: {
    rooms: [{ id: 'r1', name: 'Cozinha/sala' }],
    devices: [{ id: 'dv1', name: 'Ar-condicionado', last_command_name: 'Ligar ar',
      last_at: '2027-01-14T22:00:00', last_by: 'Fábio' }],
    deviceRooms: [{ device_id: 'dv1', room_id: 'r1' }],
    commands: [{ id: 'cmd1', device_id: 'dv1', name: 'Ligar ar', method: 'GET',
      favorite: true, has_secret: true,
      url: 'https://exemplo.test/webhook-secreto', webhook: 'segredo' }],
    scenes: [], sceneSteps: [], routines: [],
    history: [{ id: 'h1', device_name: 'Ar-condicionado',
      command_name: 'Ligar ar', actor_name: 'Fábio', success: true,
      created_at: '2027-01-14T22:00:00' }],
    changeHistory: []
  },
  tvbox: { address: '192.168.0.50' },
  games: { games: [{ id: 'g1', name: 'SongGuess', desc: 'Adivinhe a música' }] },
  prestadores: { providers: [{ id: 'p9', name: 'Prestador Teste',
    cpf: '123.456.789-09', chavePix: 'teste.exemplo@pix.local', history: [] }] },
  financas: { notes: [{ id: 'n9', date: '2027-01-10', store: 'Loja Teste',
    val: 100, scope: 'Casa', cnpj: '12.345.678/0001-90', pix: { chave: 'chave-pix-teste' } }] },
  saude: { leve: [
    { id: 'w1', owner: 'fabio', date: '2027-01-14', waterMl: 2000, steps: 7000 },
    { id: 'w2', owner: 'fabio', date: '2027-01-15', waterMl: 1500, steps: 6000 },
    { id: 'w3', owner: 'bruna', date: '2027-01-15', waterMl: 1000, steps: 9000 }
  ] },
  estoque: { items: [
    { id: 'i9', name: 'Arroz', qty: 1, unit: 'un', cat: 'Alimentos' },
    { id: 'i10', name: 'Feijão', qty: 5, unit: 'un', cat: 'Alimentos' }
  ] },
  cronograma: {
    customTasks: [], generalReminders: [{ id: 'lem1', text: 'Ligar para a mãe',
      date: '2027-01-02' }],
    completedTasks: { '2027-01-14': { a: { status: 'done' }, b: { status: 'skipped' } } }
  },
  casa: { capturas: [{ id: 'cap1', text: 'Ideia guardada', status: 'pendente',
    createdAt: 1, updatedAt: 1 }], eventos: [], backups: [] }
};

ok('áreas novas no catálogo, busca e vazio honesto', () => {
  ['vida', 'arquivos', 'playlist', 'acervo', 'automacoes', 'tvbox',
   'games', 'saude', 'manutencao'].forEach(id =>
    assert.ok(Core.AREA_BY_ID[id], id));
  assert.ok(Core.searchHouse(srcNovo, 'chave reserva')
    .some(r => r.area === 'vida'));
  assert.ok(Core.searchHouse(srcNovo, 'contrato aluguel')
    .some(r => r.area === 'arquivos'));
  assert.ok(Core.searchHouse(srcNovo, 'helena')
    .some(r => r.area === 'playlist'));
  assert.ok(Core.searchHouse(srcNovo, 'dom casmurro')
    .some(r => r.area === 'acervo'));
  assert.ok(Core.searchHouse(srcNovo, 'ligar ar')
    .some(r => r.area === 'automacoes'));
  assert.ok(Core.searchHouse(srcNovo, 'songguess')
    .some(r => r.area === 'games'));
  assert.deepStrictEqual(Core.searchHouse({}, 'qualquer coisa'), []);
  const rel = Core.buildReport(srcNovo, {});
  assert.ok(rel.categorias.some(c => c.area === 'vida' && c.count > 0));
  assert.ok(rel.categorias.some(c => c.area === 'automacoes'));
});

ok('automações: webhook nunca aparece em busca/relatório/tempo', () => {
  const busca = JSON.stringify(Core.searchHouse(srcNovo, 'ligar ar'));
  assert.ok(!busca.includes('webhook-secreto'));
  const rel = Core.buildReport(srcNovo, { categoryIds: ['automacoes-comandos'] });
  assert.ok(!JSON.stringify(rel).includes('webhook-secreto'));
  assert.ok(rel.categorias[0].rows[0]['Webhook'] ||
    JSON.stringify(rel.categorias[0].rows).includes('cofre'));
  const tempo = Core.timelineEvents(srcNovo, {});
  assert.ok(tempo.some(e => e.area === 'automacoes'));
  assert.ok(tempo.some(e => e.area === 'vida'));
  assert.ok(tempo.some(e => e.area === 'arquivos'));
});

ok('seleção múltipla, Todas/Nenhuma e categorias personalizadas', () => {
  const so = Core.searchHouse(srcNovo, 'a', { areas: ['vida', 'acervo'] });
  assert.ok(so.length && so.every(r => ['vida', 'acervo'].includes(r.area)));
  assert.deepStrictEqual(Core.searchHouse(srcNovo, 'arroz', { areas: [] }), []);
  assert.ok(Core.searchHouse(srcNovo, 'arroz', { area: 'estoque' }).length);
  const prefs = Core.sanitizeCategoryPrefs({
    visible: ['estoque', 'vida', 'invalida'],
    selected: null,
    custom: [
      { id: 'cozinha', label: 'Cozinha', areas: ['estoque', 'manutencao'] },
      { id: 'pix', label: 'Pix', terms: 'pix' },
      { id: 'quebrada', label: '', areas: [] },
      { id: 'cozinha', label: 'Duplicada', areas: ['vida'] }
    ]
  });
  assert.deepStrictEqual(prefs.visible, ['estoque', 'vida']);
  assert.strictEqual(prefs.custom.length, 2);
  const chips = Core.categoryChips(prefs, {});
  assert.ok(chips.every(c => c.selected));
  assert.ok(chips.some(c => c.id === 'custom:cozinha'));
  const nenhuma = Core.resolveSelection(
    Core.sanitizeCategoryPrefs({ selected: [] }), {});
  assert.deepStrictEqual(nenhuma.areas, []);
  const comCustom = Core.resolveSelection(
    Core.sanitizeCategoryPrefs({ selected: ['custom:cozinha'],
      custom: [{ id: 'cozinha', label: 'Cozinha',
        areas: ['estoque', 'manutencao'] }] }), {});
  assert.deepStrictEqual(comCustom.areas, []);
  assert.strictEqual(comCustom.customCategories.length, 1);
  const achou = Core.searchHouse(srcNovo, 'arroz',
    { areas: [], customCategories: comCustom.customCategories });
  assert.ok(achou.some(r => r.area === 'estoque'));
  const tempo = Core.timelineEvents(srcNovo, { areas: ['vida', 'arquivos'] });
  assert.ok(tempo.length &&
    tempo.every(e => ['vida', 'arquivos'].includes(e.area)));
});

ok('Painel da casa: Cronograma do Fábio sem vazar para a Bruna', () => {
  const next = Core.nextCronograma({}, '2027-01-01', true);
  assert.strictEqual(next.date, '2027-01-03');
  assert.ok(next.tasks.includes('Barba'));
  const fabio = Core.todaySummary(srcNovo, '2027-01-01',
    { personName: 'Fábio' });
  const cronF = fabio.sections.find(s => s.id === 'cronograma');
  assert.strictEqual(cronF.title, 'Cronograma do Fábio');
  assert.ok(JSON.stringify(cronF).includes('Barba'));
  assert.ok(JSON.stringify(cronF).includes('Ligar para a mãe'));
  const bruna = Core.todaySummary({}, '2027-01-01', { personName: 'Bruna' });
  const cronB = bruna.sections.find(s => s.id === 'cronograma');
  assert.ok(cronB, 'seção Cronograma sempre aparece');
  assert.ok(!JSON.stringify(cronB).includes('Barba'),
    'rotina base não vaza');
  const painel = fabio.sections.find(s => s.id === 'capturas');
  assert.strictEqual(painel.title, 'Painel da casa');
  const estoque = Core.todaySummary(srcNovo, '2027-01-15', {})
    .sections.find(s => s.id === 'estoque');
  assert.ok(estoque && JSON.stringify(estoque).includes('crítico'));
});

ok('CPF/CNPJ/Pix: parcial, formatado e colunas só quando presentes', () => {
  assert.ok(Core.searchHouse(srcNovo, '123456')
    .some(r => r.area === 'prestadores'), 'pedaço do CPF');
  assert.ok(Core.searchHouse(srcNovo, '456.789')
    .some(r => r.area === 'prestadores'), 'CPF formatado parcial');
  assert.ok(Core.searchHouse(srcNovo, '123456780001')
    .some(r => r.area === 'financas'), 'pedaço do CNPJ');
  assert.ok(Core.searchHouse(srcNovo, 'teste.exemplo')
    .some(r => r.area === 'prestadores'), 'pedaço da chave Pix');
  assert.ok(Core.searchHouse(srcNovo, 'chave-pix')
    .some(r => r.area === 'financas'), 'Pix aninhado parcial');
  const rel = Core.buildReport(srcNovo,
    { categoryIds: ['prestadores-prestadores', 'financas-lancamentos'] });
  assert.ok(rel.categorias[0].columns.includes('CPF'));
  assert.ok(rel.categorias[0].columns.includes('Chave Pix'));
  assert.ok(rel.categorias[1].columns.includes('CNPJ'));
  const sem = Core.buildReport({ estoque: srcNovo.estoque },
    { categoryIds: ['estoque-itens'] });
  assert.ok(!sem.categorias[0].columns.includes('CPF'));
});

ok('gráficos do relatório: água/passos por perfil e demais', () => {
  const charts = Core.reportCharts(srcNovo, {
    categoryIds: ['saude-leve', 'financas-lancamentos', 'estoque-itens',
      'cronograma-historico'] });
  const titles = charts.map(c => c.title);
  assert.ok(titles.some(x => x.includes('Água — Fábio')));
  assert.ok(titles.some(x => x.includes('Passos — Bruna')));
  assert.ok(titles.some(x => x.includes('Gastos por categoria')));
  assert.ok(titles.some(x => x.includes('estoque por categoria')));
  assert.ok(titles.some(x => x.includes('Tarefas')));
  const svg = Core.chartSvg(charts[0]);
  assert.ok(svg.includes('<svg') && svg.includes('currentColor'));
  const rel = Core.buildReport(srcNovo, { categoryIds: ['saude-leve'] });
  assert.ok(rel.graficos.length >= 2);
  assert.ok(Core.reportHtml(rel).includes('<svg'));
  assert.strictEqual(rel.categorias[0].rows[0]['Água (ml)'], 2000);
  /* Sem a categoria selecionada, sem gráfico dela. */
  assert.deepStrictEqual(Core.reportCharts(srcNovo,
    { categoryIds: ['estoque-itens'] })
    .filter(c => c.title.includes('Água')), []);
});

ok('categorias no backup da Casa, fora da gaveta', () => {
  const prefs = Core.sanitizeCategoryPrefs({
    visible: ['estoque', 'vida'], selected: ['estoque', 'custom:cozinha'],
    custom: [{ id: 'cozinha', label: 'Cozinha', areas: ['estoque'] }],
    updatedAt: 2000 });
  const comPrefs = Core.sanitizeCasaState({ capturas: [], eventos: [],
    categoryPrefs: prefs });
  assert.strictEqual(comPrefs.categoryPrefs.custom[0].label, 'Cozinha');
  const payload = Core.casaSyncPayload(comPrefs);
  assert.ok(!('categoryPrefs' in payload), 'não sobe para a gaveta');
  const antiga = Core.sanitizeCasaState({ capturas: [], eventos: [],
    categoryPrefs: Object.assign({}, prefs, { updatedAt: 1000,
      custom: [{ id: 'x', label: 'Antiga', areas: ['vida'] }] }) });
  const merged = Core.mergeCasaStates(antiga, comPrefs);
  assert.strictEqual(merged.categoryPrefs.custom[0].label, 'Cozinha',
    'mais nova vence na mescla/importação');
  assert.strictEqual(Core.validateCasaImport(
    { categoryPrefs: prefs }), '');
});

ok('telas: Painel, topo, busca Casa toda, widgets e captura', () => {
  const casaHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const hubHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(casaHtml.includes('Painel da casa'));
  assert.ok(!casaHtml.includes('Caixa de entrada'));
  const topo = casaHtml.slice(casaHtml.indexOf('topbar'),
    casaHtml.indexOf('topbar') + 2500);
  assert.ok(topo.indexOf('brand-mark') < topo.indexOf('hub-back-btn'));
  assert.ok(topo.indexOf('data-theme-toggle') < topo.indexOf('syncSeal'));
  assert.ok(topo.indexOf('syncSeal') < topo.indexOf('data-user-chip'),
    'foto por último');
  assert.ok(casaHtml.includes('celebratePainelZerado'));
  assert.ok(casaHtml.includes('prefers-reduced-motion'));
  assert.ok(casaHtml.includes('repCharts'));
  assert.ok(casaHtml.includes('undo-import'));
  assert.ok(!hubHtml.includes('data-emo-search="hub-areas"'),
    'sem seta de recolher na inicial');
  ['filterAllBtn', 'filterFavsBtn', 'syncSeal', 'searchModeAreas',
   'searchModeCasa', 'houseCats', 'info-comandos', 'info-hoje',
   'info-agua', 'info-passos', 'hubCaptureModal', 'dockCaptureBtn',
   'emohouse-automacoes', 'casa/casa-core.js'].forEach(id =>
    assert.ok(hubHtml.includes(id), id));
  assert.ok(!/webhook[^<]{0,40}https?:/.test(hubHtml),
    'nenhum endereço de webhook no Hub');
  assert.ok(!hubHtml.includes('streak'), 'sem sequência/streak');
});

console.log('\n' + passed + ' testes passaram.');
