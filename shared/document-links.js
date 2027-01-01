/* EMOHOUSE — ligações com Documentos (Hub fase 3 de Documentos)
   Módulo compartilhado, sem dependências. Cada área continua dona dos
   seus dados: a ligação mora na ficha de Documentos (relations[]) e
   guarda só área + id estável + título/resumo necessário. Nada é salvo
   sem confirmação da pessoa. Convidado só lê chaves convidado_ das
   áreas novas e nunca lê Finanças/Estoque da casa. */
(function () {
  'use strict';
  if (window.EMOHOUSE_DOC_LINKS) return;

  var AREA_LABELS = {
    financas: 'Finanças', estoque: 'Estoque',
    'saude-equipamento': 'Manutenção da casa · equipamento',
    'saude-cuidado': 'Manutenção da casa · cuidado',
    'saude-historico': 'Manutenção da casa · manutenção feita',
    prestadores: 'Prestadores de Serviço',
    'prestadores-servico': 'Prestadores · serviço feito', listas: 'Listas'
  };
  var AREA_SHORT = {
    financas: 'Finanças', estoque: 'Estoque',
    'saude-equipamento': 'Manutenção da casa', 'saude-cuidado': 'Manutenção da casa',
    'saude-historico': 'Manutenção da casa', prestadores: 'Prestadores',
    'prestadores-servico': 'Prestadores', listas: 'Listas'
  };
  var DOC_KEY = 'emohouse_documentos_state';
  var SUPABASE_URL = 'https://edjbkmygbmwgpzegwdvl.supabase.co';
  var SUPABASE_ANON = 'sb_publishable_z77XGpTHoXz8FkFANRYCtA_7A9DQ9fD';

  function isGuest() {
    try {
      return !!window.EMOHOUSE_GUEST ||
        new URLSearchParams(location.search).get('convidado') === '1' ||
        sessionStorage.getItem('emohouse_convidado') === '1';
    } catch (e) { return !!window.EMOHOUSE_GUEST; }
  }
  function keyFor(base) { return isGuest() ? 'convidado_' + base : base; }
  function readJSON(key) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
    catch (e) { return null; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function money(v) {
    var n = Number(v);
    if (!isFinite(n) || !n) return '';
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 9);
  }
  function nowISO() { return new Date().toISOString(); }

  /* ---------- estado de Documentos ---------- */
  function sanitizeRelation(r) {
    if (!r || typeof r !== 'object') return null;
    var area = String(r.area || '');
    if (!AREA_LABELS[area]) return null;
    var recordId = String(r.recordId || '');
    if (!recordId) return null;
    return {
      id: String(r.id || ('rel-' + area + '-' + recordId)),
      area: area, recordId: recordId, kind: String(r.kind || ''),
      title: String(r.title || '').slice(0, 160),
      key: digits(r.key).slice(0, 44),
      createdAt: String(r.createdAt || ''), updatedAt: String(r.updatedAt || ''),
      deleted: !!r.deleted
    };
  }
  function relationsOf(doc) {
    var out = [], seen = {};
    (Array.isArray(doc && doc.relations) ? doc.relations : []).forEach(function (r) {
      var s = sanitizeRelation(r);
      if (s && !seen[s.area + '|' + s.recordId]) { seen[s.area + '|' + s.recordId] = 1; out.push(s); }
    });
    // Migração dos campos legados de ligação única.
    var legacy = (doc && doc.links) || {};
    [['financas', legacy.financeId], ['estoque', legacy.stockId],
     ['saude-equipamento', legacy.homeCareId], ['prestadores', legacy.providerId]
    ].forEach(function (pair) {
      if (pair[1] && !seen[pair[0] + '|' + pair[1]]) {
        seen[pair[0] + '|' + pair[1]] = 1;
        out.push({ id: 'rel-' + pair[0] + '-' + pair[1], area: pair[0],
          recordId: String(pair[1]), kind: '', title: '',
          key: digits(legacy.couponKey).slice(0, 44),
          createdAt: '', updatedAt: '', deleted: false });
      }
    });
    return out;
  }
  function activeRelations(doc) {
    return relationsOf(doc).filter(function (r) { return !r.deleted; });
  }
  function syncLegacyLinks(doc) {
    var rels = activeRelations(doc);
    function first(area) {
      var r = rels.filter(function (x) { return x.area === area; })[0];
      return r ? r.recordId : '';
    }
    var coupon = rels.filter(function (x) { return x.key; })[0];
    doc.links = {
      financeId: first('financas'), stockId: first('estoque'),
      homeCareId: first('saude-equipamento') || first('saude-cuidado') || first('saude-historico'),
      providerId: first('prestadores') ||
        (first('prestadores-servico') || '').split(':')[0],
      couponKey: coupon ? coupon.key : digits(doc.nfceKey || doc.fiscalKey).slice(0, 44)
    };
    doc.relations = relationsOf(doc);
    return doc;
  }
  function docState() {
    var st = readJSON(keyFor(DOC_KEY));
    if (!st || typeof st !== 'object') {
      st = { format: 'emohouse-documentos', version: 3, documents: [], categories: [], inbox: [], history: [],
             settings: { alertDays: [90, 30, 7], dismissedSuggestions: [] }, updatedAt: 0 };
    }
    if (!Array.isArray(st.documents)) st.documents = [];
    if (!Array.isArray(st.history)) st.history = [];
    if (!st.settings || typeof st.settings !== 'object') st.settings = {};
    if (!Array.isArray(st.settings.dismissedSuggestions)) st.settings.dismissedSuggestions = [];
    return st;
  }
  function saveDocState(st) {
    st.version = Math.max(3, Number(st.version || 0));
    st.updatedAt = Date.now();
    writeJSON(keyFor(DOC_KEY), st);
    scheduleSync(st);
    return st;
  }
  function documents() {
    return docState().documents.filter(function (d) { return d && !d.deleted; });
  }
  function findByKey(key) {
    var k = digits(key);
    if (k.length !== 44) return null;
    return documents().filter(function (d) {
      return digits(d.nfceKey || d.fiscalKey) === k ||
        activeRelations(d).some(function (r) { return r.key === k; });
    })[0] || null;
  }
  function linkedDocuments(area, recordId) {
    return documents().filter(function (d) {
      return activeRelations(d).some(function (r) {
        return r.area === area && String(r.recordId) === String(recordId);
      });
    });
  }
  function pushHistory(st, kind, text, docId) {
    var doc = (st.documents || []).filter(function (d) { return d.id === docId; })[0];
    st.history.unshift({ id: uid('hist'), kind: kind, label: String(text || '').slice(0, 300),
      documentId: String(docId || ''), documentName: doc ? doc.name : '', details: '',
      date: new Date().toISOString().slice(0, 10), deleted: false,
      createdAt: Date.now(), updatedAt: Date.now() });
    if (st.history.length > 400) st.history = st.history.slice(0, 400);
  }

  /* ---------- sincronização honesta da gaveta documents_state ---------- */
  var syncTimer = null;
  function session() {
    var s = readJSON('emohouse_session');
    return s && s.access_token ? s : null;
  }
  function discoverSupabase() {
    // Reaproveita a configuração já publicada nas páginas da casa:
    // procura URL/chave no HTML atual sem inventar credencial nova.
    try {
      var html = document.documentElement.innerHTML;
      var url = /https:\/\/[a-z0-9]+\.supabase\.co/.exec(html);
      var anon = /(?:sb_publishable_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/.exec(html);
      if (url) SUPABASE_URL = url[0];
      if (anon) SUPABASE_ANON = anon[0];
    } catch (e) {}
  }
  function scheduleSync(st) {
    if (isGuest() || !session()) return;
    discoverSupabase();
    if (!SUPABASE_ANON) return; // fica local; Documentos mescla ao abrir
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncRemote(st); }, 600);
  }
  function api(path, opts) {
    var s = session();
    opts = opts || {};
    return fetch(SUPABASE_URL + path, {
      method: opts.method || 'GET',
      headers: {
        apikey: SUPABASE_ANON,
        Authorization: 'Bearer ' + (s ? s.access_token : SUPABASE_ANON),
        'Content-Type': 'application/json',
        Prefer: opts.prefer || 'return=representation'
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.status === 204 ? null : r.json().catch(function () { return null; });
    });
  }
  function mergeStates(local, remote) {
    if (!remote || typeof remote !== 'object') return local;
    var byId = {};
    function put(d) {
      if (!d || !d.id) return;
      var cur = byId[d.id];
      if (!cur || Number(d.updatedAt || 0) >= Number(cur.updatedAt || 0)) byId[d.id] = d;
    }
    (remote.documents || []).forEach(put);
    (local.documents || []).forEach(put);
    var hist = {}, history = [];
    (remote.history || []).concat(local.history || []).forEach(function (h) {
      if (h && h.id && !hist[h.id]) { hist[h.id] = 1; history.push(h); }
    });
    history.sort(function (a, b) { return Number(b.createdAt || 0) - Number(a.createdAt || 0); });
    var dismissed = {};
    ((remote.settings || {}).dismissedSuggestions || [])
      .concat((local.settings || {}).dismissedSuggestions || [])
      .forEach(function (x) { dismissed[String(x)] = 1; });
    var merged = Object.assign({}, remote, local, {
      version: 3,
      documents: Object.keys(byId).map(function (k) { return syncLegacyLinks(byId[k]); }),
      history: history.slice(0, 400),
      settings: Object.assign({}, remote.settings || {}, local.settings || {},
        { dismissedSuggestions: Object.keys(dismissed) }),
      updatedAt: Date.now()
    });
    if (!Array.isArray(merged.categories) || !merged.categories.length)
      merged.categories = remote.categories || local.categories || [];
    return merged;
  }
  function syncRemote(local) {
    var s = session();
    if (!s || isGuest()) return Promise.resolve(false);
    discoverSupabase();
    if (!SUPABASE_ANON) return Promise.resolve(false);
    return api('/rest/v1/house_members?select=house_id&user_id=eq.' +
        encodeURIComponent(s.user && s.user.id || ''))
      .then(function (rows) {
        if (!rows || !rows[0]) throw new Error('sem casa');
        var houseId = rows[0].house_id;
        return api('/rest/v1/documents_state?select=data&house_id=eq.' +
            encodeURIComponent(houseId))
          .then(function (found) {
            var remote = found && found[0] && found[0].data;
            var merged = mergeStates(local || docState(), remote);
            writeJSON(keyFor(DOC_KEY), merged);
            return api('/rest/v1/documents_state?on_conflict=house_id', {
              method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
              body: { house_id: houseId, data: merged, updated_at: nowISO() }
            }).then(function () { return true; });
          });
      })
      .catch(function () { return false; }); // offline/sem SQL: fica local, sem fingir
  }

  /* ---------- registros das outras áreas (somente leitura local) ---------- */
  function couponTitle(items, store) {
    var names = (items || []).map(function (i) {
      return String((i && (i.name || i.description || i.desc)) || '').trim();
    }).filter(Boolean);
    var durable = names.filter(function (n) { return isDurableName(n); })[0];
    if (durable) return durable.slice(0, 90);
    if (names.length === 1) return names[0].slice(0, 90);
    return store ? 'Compra em ' + store : 'Cupom fiscal';
  }
  function records(area) {
    var out = [];
    var want = function (a) { return !area || area === a; };
    if (!isGuest() && want('financas')) {
      var db = readJSON('sf_1000') || {};
      (db.notes || []).forEach(function (n) {
        if (!n || n.deleted) return;
        out.push({ area: 'financas', recordId: String(n.id), kind: 'cupom',
          title: couponTitle(n.items, n.store),
          subtitle: [n.store, fmtDate(n.date), money(n.val)].filter(Boolean).join(' · '),
          supplier: n.store || '', date: n.date || '', value: Number(n.val || 0),
          key: digits(n.key), items: n.items || [], categoryId: 'cat-bens-garantias',
          type: 'nota-fiscal' });
      });
    }
    if (!isGuest() && want('estoque')) {
      var inv = readJSON('inv_data') || {};
      (inv.receipts || []).forEach(function (r) {
        if (!r || r.deleted) return;
        out.push({ area: 'estoque', recordId: String(r.id), kind: 'cupom',
          title: couponTitle(r.items, r.establishment),
          subtitle: [r.establishment, fmtDate(r.date), money(r.total)].filter(Boolean).join(' · '),
          supplier: r.establishment || '', date: r.date || '', value: Number(r.total || 0),
          key: digits(r.accessKey), items: r.items || [], categoryId: 'cat-bens-garantias',
          type: 'nota-fiscal' });
      });
    }
    var saude = readJSON(keyFor('emohouse_saude_casa_state')) || {};
    if (want('saude-equipamento')) (saude.equipments || []).forEach(function (e) {
      if (!e || e.deleted) return;
      out.push({ area: 'saude-equipamento', recordId: String(e.id), kind: 'equipamento',
        title: e.name || 'Equipamento',
        subtitle: [e.room, e.brandModel, e.warrantyUntil ? 'garantia até ' + fmtDate(e.warrantyUntil) : '']
          .filter(Boolean).join(' · '),
        supplier: '', date: e.purchaseDate || '', value: 0, key: '',
        relatedItem: e.name || '', brandModel: e.brandModel || '',
        warrantyEnd: e.warrantyUntil || '', categoryId: 'cat-bens-garantias', type: 'garantia' });
    });
    if (want('saude-cuidado')) (saude.cares || []).forEach(function (c) {
      if (!c || c.deleted) return;
      out.push({ area: 'saude-cuidado', recordId: String(c.id), kind: 'cuidado',
        title: c.name || 'Cuidado da casa',
        subtitle: [c.room, c.lastDone ? 'feito em ' + fmtDate(c.lastDone) : ''].filter(Boolean).join(' · '),
        supplier: c.usualWho || '', date: c.lastDone || '', value: Number(c.estimatedCost || 0),
        key: '', relatedItem: c.name || '', categoryId: 'cat-servicos-manutencoes', type: 'comprovante' });
    });
    if (want('saude-historico')) (saude.history || []).forEach(function (h) {
      if (!h || h.deleted || h.kind !== 'feito') return;
      out.push({ area: 'saude-historico', recordId: String(h.id), kind: 'manutencao',
        title: 'Comprovante — ' + (h.careName || 'manutenção'),
        subtitle: [fmtDate(h.date), h.who || h.provider, money(h.cost)].filter(Boolean).join(' · '),
        supplier: h.provider || h.who || '', date: h.date || '', value: Number(h.cost || 0),
        key: '', relatedItem: h.careName || '', categoryId: 'cat-servicos-manutencoes',
        type: 'comprovante' });
    });
    if (want('prestadores')) {
      var prov = readJSON(keyFor('emohouse_prestadores_state')) || {};
      (prov.providers || []).forEach(function (p) {
        if (!p || p.deleted) return;
        out.push({ area: 'prestadores', recordId: String(p.id), kind: 'prestador',
          title: p.name || 'Prestador',
          subtitle: [(p.specialties || []).join(', '), p.region].filter(Boolean).join(' · '),
          supplier: p.name || '', date: '', value: 0, key: '',
          relatedItem: p.name || '', categoryId: 'cat-servicos-manutencoes', type: 'comprovante' });
      });
    }
    if (want('prestadores-servico')) {
      var provSvc = readJSON(keyFor('emohouse_prestadores_state')) || {};
      (provSvc.providers || []).forEach(function (p) {
        if (!p || p.deleted) return;
        (p.history || []).forEach(function (h) {
          if (!h || h.deleted) return;
          out.push({ area: 'prestadores-servico',
            recordId: String(p.id) + ':' + String(h.id), kind: 'servico-prestador',
            title: (h.description || 'Serviço') + ' — ' + (p.name || 'Prestador'),
            subtitle: [fmtDate(h.date), money(h.cost),
              h.warrantyUntil ? 'garantia até ' + fmtDate(h.warrantyUntil) : '']
              .filter(Boolean).join(' · '),
            supplier: p.name || '', date: h.date || '', value: Number(h.cost || 0),
            key: '', relatedItem: h.description || '',
            warrantyEnd: h.warrantyUntil || '',
            categoryId: 'cat-servicos-manutencoes', type: 'garantia' });
        });
      });
    }
    if (want('listas')) {
      var listas = readJSON(keyFor('emohouse_listas_state')) || {};
      var listNames = {};
      (listas.lists || []).forEach(function (l) {
        if (l && !l.deleted) listNames[l.id] = (l.icon || '📋') + ' ' + l.name;
      });
      (listas.items || []).forEach(function (i) {
        if (!i || i.deleted) return;
        out.push({ area: 'listas', recordId: String(i.id), kind: 'item-lista',
          title: i.title || 'Item de lista',
          subtitle: [listNames[i.listId] || 'Caixa de entrada',
                     i.done ? 'feito' : 'pendente'].join(' · '),
          supplier: (i.fields && i.fields.store) || '', date: '',
          value: Number(i.fields && i.fields.price) || 0, key: '',
          relatedItem: i.title || '', categoryId: 'cat-bens-garantias',
          type: 'garantia' });
      });
    }
    return out;
  }
  function recordById(area, recordId) {
    return records(area).filter(function (r) {
      return String(r.recordId) === String(recordId);
    })[0] || null;
  }
  function availableAreas() {
    // Honestidade: diz se a gaveta local da área existe neste aparelho.
    var checks = {
      financas: !isGuest() && !!localStorage.getItem('sf_1000'),
      estoque: !isGuest() && !!localStorage.getItem('inv_data'),
      'saude-equipamento': !!localStorage.getItem(keyFor('emohouse_saude_casa_state')),
      prestadores: !!localStorage.getItem(keyFor('emohouse_prestadores_state')),
      listas: !!localStorage.getItem(keyFor('emohouse_listas_state'))
    };
    checks['saude-cuidado'] = checks['saude-equipamento'];
    checks['saude-historico'] = checks['saude-equipamento'];
    checks['prestadores-servico'] = checks.prestadores;
    return checks;
  }

  /* ---------- sugestão conservadora para cupom ---------- */
  var DURABLE = ['geladeira','refrigerador','freezer','fogao','cooktop','forno','microondas',
    'micro-ondas','maquina de lavar','lava e seca','secadora','ar-condicionado','ar condicionado',
    'split','televisao','smart tv',' tv ','celular','smartphone','iphone','notebook','computador',
    'monitor','impressora','tablet','sofa','colchao','cama box','guarda-roupa','guarda roupa',
    'armario','bicicleta','furadeira','parafusadeira','aspirador','ventilador','aquecedor',
    'liquidificador','batedeira','cafeteira','air fryer','fritadeira','panela eletrica',
    'chuveiro','torneira','relogio','joia','anel','brinco','camera','drone','console',
    'playstation','xbox','nintendo','echo dot','alexa','roteador','modem','nobreak','gerador',
    'motosserra','cortador de grama','lavadora de alta pressao','serra','esmerilhadeira'];
  var GROCERY_STORE = ['mercado','supermercado','atacad','hipermercado','mercearia','hortifruti','acougue','padaria'];
  function isDurableName(name) {
    var n = ' ' + norm(name) + ' ';
    return DURABLE.some(function (w) { return n.indexOf(w) >= 0; });
  }
  function suggestionKey(area, record) {
    return area + '|' + (record.key && record.key.length === 44 ? record.key : record.recordId);
  }
  function couponSuggestion(area, record) {
    if (!record) return { eligible: false };
    var st = docState();
    var dismissed = st.settings.dismissedSuggestions.indexOf(suggestionKey(area, record)) >= 0;
    var existing = record.key ? findByKey(record.key) : null;
    var linked = linkedDocuments(area, record.recordId)[0] || null;
    var names = (record.items || []).map(function (i) {
      return String((i && (i.name || i.description || i.desc)) || '');
    });
    var durable = names.some(isDurableName) || isDurableName(record.title);
    var model = record.key && record.key.length === 44 ? record.key.slice(20, 22) : '';
    var grocery = GROCERY_STORE.some(function (w) { return norm(record.supplier).indexOf(w) >= 0; });
    var value = Number(record.value || 0);
    var eligible = durable || model === '55' ||
      (grocery ? value >= 1500 : value >= 500);
    return { eligible: eligible && !dismissed && !linked, dismissed: dismissed,
             existing: existing, linked: linked, durable: durable };
  }
  function dismissSuggestion(area, record) {
    var st = docState();
    var k = suggestionKey(area, record);
    if (st.settings.dismissedSuggestions.indexOf(k) < 0)
      st.settings.dismissedSuggestions.push(k);
    saveDocState(st);
  }

  /* ---------- criar / ligar / desligar ---------- */
  function makeRelation(record, title) {
    return { id: uid('rel'), area: record.area, recordId: String(record.recordId),
      kind: record.kind || '', title: String(title || record.title || '').slice(0, 160),
      key: digits(record.key).slice(0, 44), createdAt: nowISO(), updatedAt: nowISO(),
      deleted: false };
  }
  function createDocument(prefill, record) {
    var st = docState();
    var ts = Date.now();
    var doc = {
      id: uid('doc'), name: String(prefill.name || 'Documento').trim(),
      categoryId: prefill.categoryId || 'cat-bens-garantias',
      type: prefill.type || 'documento',
      supplier: String(prefill.supplier || '').trim(),
      relatedItem: String(prefill.relatedItem || '').trim(),
      brandModel: String(prefill.brandModel || '').trim(),
      serialNumber: String(prefill.serial || prefill.serialNumber || '').trim(),
      purchaseDate: prefill.purchaseDate || '',
      value: Number(prefill.value || 0) || null,
      warrantyStart: prefill.warrantyStart || '',
      warrantyEnd: prefill.warrantyEnd || '',
      warrantyCoverage: String(prefill.warrantyCoverage || '').trim(),
      expiresAt: prefill.expiresAt || prefill.expiryDate || '',
      physicalLocation: String(prefill.physicalLocation || '').trim(),
      nfceKey: digits(prefill.fiscalKey || prefill.nfceKey).slice(0, 44),
      tags: Array.isArray(prefill.tags) ? prefill.tags : [],
      notes: String(prefill.notes || '').trim(),
      attachments: [], externalLinks: [],
      relations: record ? [makeRelation(record, prefill.name)] : [],
      links: {}, deleted: false, trashedAt: 0,
      createdAt: ts, updatedAt: ts
    };
    syncLegacyLinks(doc);
    st.documents.unshift(doc);
    pushHistory(st, 'ligacao',
      'Ficha criada a partir de ' + (AREA_SHORT[record && record.area] || 'outra área') +
      ': ' + doc.name, doc.id);
    saveDocState(st);
    return doc;
  }
  function linkDocument(docId, record) {
    var st = docState();
    var doc = st.documents.filter(function (d) { return d.id === docId; })[0];
    if (!doc) return null;
    doc.relations = relationsOf(doc);
    var found = doc.relations.filter(function (r) {
      return r.area === record.area && String(r.recordId) === String(record.recordId);
    })[0];
    if (found) { found.deleted = false; found.updatedAt = nowISO(); found.title = record.title || found.title; }
    else doc.relations.push(makeRelation(record));
    if (record.key && !doc.nfceKey) doc.nfceKey = digits(record.key).slice(0, 44);
    doc.updatedAt = Date.now();
    syncLegacyLinks(doc);
    pushHistory(st, 'ligacao',
      'Ligada a ' + AREA_LABELS[record.area] + ': ' + doc.name, doc.id);
    saveDocState(st);
    return doc;
  }
  function unlinkDocument(docId, relationId) {
    var st = docState();
    var doc = st.documents.filter(function (d) { return d.id === docId; })[0];
    if (!doc) return null;
    doc.relations = relationsOf(doc);
    var rel = doc.relations.filter(function (r) { return r.id === relationId; })[0];
    if (rel) { rel.deleted = true; rel.updatedAt = nowISO(); }
    doc.updatedAt = Date.now();
    syncLegacyLinks(doc);
    pushHistory(st, 'ligacao',
      'Ligação removida de ' + (rel ? AREA_LABELS[rel.area] : 'outra área') + ': ' + doc.name, doc.id);
    saveDocState(st);
    return { doc: doc, relation: rel };
  }
  function relinkDocument(docId, relationId) {
    var st = docState();
    var doc = st.documents.filter(function (d) { return d.id === docId; })[0];
    if (!doc) return null;
    doc.relations = relationsOf(doc);
    var rel = doc.relations.filter(function (r) { return r.id === relationId; })[0];
    if (rel) { rel.deleted = false; rel.updatedAt = nowISO(); }
    doc.updatedAt = Date.now();
    syncLegacyLinks(doc);
    saveDocState(st);
    return doc;
  }

  /* ---------- navegação ---------- */
  function basePath() {
    // Áreas vivem em /<area>/ e o hub na raiz do site publicado.
    var parts = location.pathname.split('/').filter(Boolean);
    var last = parts[parts.length - 1] || '';
    var inArea = /^(financas|estoque|saude-casa|prestadores|documentos|listas|cronograma)$/.test(last) ||
      /^(financas|estoque|saude-casa|prestadores|documentos|listas|cronograma)$/.test(parts[parts.length - 2] || '');
    return inArea ? '../' : './';
  }
  function recordUrl(record) {
    var b = basePath(), id = encodeURIComponent(record.recordId);
    if (record.area === 'financas') return b + 'financas/?cupom=' + id;
    if (record.area === 'estoque') return b + 'estoque/?cupom=' + id;
    if (record.area === 'saude-equipamento') return b + 'saude-casa/?equipamento=' + id;
    if (record.area === 'saude-cuidado') return b + 'saude-casa/?cuidado=' + id;
    if (record.area === 'saude-historico') return b + 'saude-casa/?historico=' + id;
    if (record.area === 'prestadores') return b + 'prestadores/?prestador=' + id;
    if (record.area === 'prestadores-servico')
      return b + 'prestadores/?prestador=' + encodeURIComponent(String(record.recordId).split(':')[0]);
    if (record.area === 'listas') return b + 'listas/?item=' + id;
    return b;
  }
  function documentUrl(docId) {
    return basePath() + 'documentos/?doc=' + encodeURIComponent(docId);
  }
  function goCreateInDocuments(prefill, record) {
    try {
      sessionStorage.setItem('emohouse_documentos_prefill', JSON.stringify(
        { prefill: prefill, record: record }));
    } catch (e) {}
    location.href = basePath() + 'documentos/?nova=1';
  }

  /* ---------- vencimentos para o hub (somente leitura) ---------- */
  function expirySummary(fromState) {
    var st = fromState || docState();
    var settings = st.settings || {};
    var warnDays = Array.isArray(settings.alertDays) && settings.alertDays.length
      ? settings.alertDays.map(Number) : [90, 30, 7];
    var maxWarn = Math.max.apply(null, warnDays.concat([0]));
    var today = new Date(); today.setHours(12, 0, 0, 0);
    var items = [];
    (st.documents || []).forEach(function (d) {
      if (!d || d.deleted) return;
      [['garantia', d.warrantyEnd], ['vencimento', d.expiresAt || d.expiryDate]].forEach(function (pair) {
        if (!pair[1]) return;
        var t = new Date(pair[1] + 'T12:00:00');
        if (isNaN(t)) return;
        var days = Math.round((t - today) / 86400000);
        if (days <= maxWarn) items.push({ doc: d, kind: pair[0], date: pair[1], days: days });
      });
    });
    items.sort(function (a, b) { return a.days - b.days; });
    return { items: items, overdue: items.filter(function (i) { return i.days < 0; }).length,
             soon: items.filter(function (i) { return i.days >= 0 && i.days <= 30; }).length,
             total: items.length };
  }

  function expirySummaryRemote() {
    var local = docState();
    if (isGuest() || !session()) return Promise.resolve(expirySummary(local));
    discoverSupabase();
    var s = session();
    return api('/rest/v1/house_members?select=house_id&user_id=eq.' +
        encodeURIComponent(s.user && s.user.id || ''))
      .then(function (rows) {
        if (!rows || !rows[0]) return expirySummary(local);
        return api('/rest/v1/documents_state?select=data&house_id=eq.' +
            encodeURIComponent(rows[0].house_id))
          .then(function (found) {
            var remote = found && found[0] && found[0].data;
            return expirySummary(remote ? mergeStates(local, remote) : local);
          });
      })
      .catch(function () { return expirySummary(local); });
  }

  /* ---------- interface compartilhada ---------- */
  var CATEGORIES = [
    ['cat-bens-garantias', 'Bens e garantias'], ['cat-casa-contratos', 'Casa e contratos'],
    ['cat-servicos-manutencoes', 'Serviços e manutenções'], ['cat-pessoais', 'Pessoais'],
    ['cat-outros', 'Outros']
  ];
  var TYPES = [
    ['nota-fiscal', 'Nota fiscal'], ['garantia', 'Garantia'], ['manual', 'Manual'],
    ['contrato', 'Contrato'], ['comprovante', 'Comprovante'], ['documento', 'Documento']
  ];
  function injectStyles() {
    if (document.getElementById('docLinksStyle')) return;
    var css = [
      '.doc-links-box{margin:14px 0;padding:14px;border:1px solid var(--border,#e5e0f5);border-radius:16px;background:var(--card,#fff);color:inherit}',
      '.doc-links-box h4{margin:0 0 4px;font-size:15px}',
      '.doc-links-box p{margin:0 0 10px;font-size:13px;opacity:.75}',
      '.doc-links-list{display:grid;gap:8px;margin:0 0 10px}',
      '.doc-link-row{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--border,#e5e0f5);border-radius:12px}',
      '.doc-link-row b{display:block;font-size:14px}.doc-link-row span{font-size:12px;opacity:.7}',
      '.doc-links-actions{display:flex;flex-wrap:wrap;gap:8px}',
      '.doc-links-btn{appearance:none;border:1px solid var(--border,#ddd6fe);background:var(--card,#fff);color:inherit;border-radius:999px;padding:9px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;min-height:40px}',
      '.doc-links-btn.primary{background:#6d28d9;border-color:#6d28d9;color:#fff}',
      '.doc-links-btn.ghost{border-color:transparent;opacity:.8}',
      '.doc-links-overlay{position:fixed;inset:0;z-index:99990;background:rgba(20,16,40,.5);display:flex;align-items:flex-end;justify-content:center}',
      '.doc-links-sheet{background:var(--card,#fff);color:var(--text,#1f2430);width:100%;max-width:560px;max-height:92dvh;overflow:auto;border-radius:22px 22px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -12px 40px rgba(0,0,0,.25)}',
      '@media(min-width:700px){.doc-links-overlay{align-items:center}.doc-links-sheet{border-radius:22px}}',
      '.doc-links-sheet h3{margin:0 0 6px;font-size:18px}.doc-links-sheet .sub{margin:0 0 14px;font-size:13px;opacity:.75}',
      '.doc-links-field{display:block;margin:0 0 12px;font-size:13px;font-weight:600}',
      '.doc-links-field input,.doc-links-field select,.doc-links-field textarea{width:100%;box-sizing:border-box;margin-top:5px;padding:11px 12px;border:1px solid var(--border,#ddd6fe);border-radius:12px;background:var(--bg,#fff);color:inherit;font:inherit;font-weight:400}',
      '.doc-links-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.doc-links-note{padding:11px 12px;border-radius:12px;background:rgba(109,40,217,.09);font-size:13px;margin:0 0 12px}',
      '.doc-links-banner{position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:99980;max-width:560px;margin:0 auto;background:var(--card,#fff);color:var(--text,#1f2430);border:1px solid var(--border,#ddd6fe);border-radius:18px;padding:14px;box-shadow:0 16px 44px rgba(30,20,80,.28)}',
      '.doc-links-banner b{display:block;margin-bottom:3px}.doc-links-banner p{margin:0 0 10px;font-size:13px;opacity:.78}',
      'body.dark .doc-links-sheet,body.dark .doc-links-banner,html[data-theme="dark"] .doc-links-sheet,html[data-theme="dark"] .doc-links-banner{--card:#211d33;--text:#f3f0ff;--bg:#17142a;--border:#3d3663}',
      '@media(prefers-color-scheme:dark){.doc-links-sheet,.doc-links-banner{--card:#211d33;--text:#f3f0ff;--bg:#17142a;--border:#3d3663}}'
    ].join('\n');
    var style = document.createElement('style');
    style.id = 'docLinksStyle'; style.textContent = css;
    document.head.appendChild(style);
  }
  function closeOverlay() {
    var o = document.getElementById('docLinksOverlay');
    if (o) o.remove();
  }
  function openSheet(html) {
    injectStyles(); closeOverlay();
    var overlay = document.createElement('div');
    overlay.className = 'doc-links-overlay'; overlay.id = 'docLinksOverlay';
    overlay.innerHTML = '<div class="doc-links-sheet" role="dialog" aria-modal="true">' + html + '</div>';
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOverlay(); });
    document.body.appendChild(overlay);
    var first = overlay.querySelector('input,select,textarea,button');
    if (first) setTimeout(function () { first.focus(); }, 60);
    return overlay;
  }
  function options(list, selected) {
    return list.map(function (pair) {
      return '<option value="' + pair[0] + '"' + (pair[0] === selected ? ' selected' : '') +
        '>' + esc(pair[1]) + '</option>';
    }).join('');
  }
  function prefillFor(record) {
    return {
      name: record.title || '', categoryId: record.categoryId || 'cat-bens-garantias',
      type: record.type || 'documento', supplier: record.supplier || '',
      relatedItem: record.relatedItem || '', brandModel: record.brandModel || '',
      purchaseDate: record.area === 'financas' || record.area === 'estoque' ||
        record.area === 'saude-equipamento' ? (record.date || '') : '',
      issueDate: record.date || '', warrantyEnd: record.warrantyEnd || '',
      value: record.value || '', fiscalKey: record.key || '', notes: ''
    };
  }
  function openCreate(record, opts) {
    opts = opts || {};
    var existing = record.key ? findByKey(record.key) : null;
    var p = Object.assign(prefillFor(record), opts.prefill || {});
    var overlay = openSheet(
      '<h3>Criar ficha em Documentos</h3>' +
      '<p class="sub">Confira antes de salvar. A ficha fica ligada a ' +
        esc(AREA_LABELS[record.area] || 'esta área') + '; nada é duplicado.</p>' +
      (existing
        ? '<div class="doc-links-note">Já existe uma ficha com esta chave: <b>' +
          esc(existing.name) + '</b>. Para não duplicar, ligue o cupom a ela.</div>' +
          '<div class="doc-links-actions" style="margin-bottom:14px">' +
          '<button type="button" class="doc-links-btn primary" data-dl="link-existing">Ligar à ficha existente</button>' +
          '<button type="button" class="doc-links-btn" data-dl="open-existing">Abrir ficha existente</button></div>'
        : '') +
      '<label class="doc-links-field">Nome da ficha<input id="dlName" value="' + esc(p.name) + '"></label>' +
      '<div class="doc-links-grid">' +
      '<label class="doc-links-field">Categoria<select id="dlCategory">' + options(CATEGORIES, p.categoryId) + '</select></label>' +
      '<label class="doc-links-field">Tipo<select id="dlType">' + options(TYPES, p.type) + '</select></label></div>' +
      '<label class="doc-links-field">Loja / fornecedor / prestador<input id="dlSupplier" value="' + esc(p.supplier) + '"></label>' +
      '<div class="doc-links-grid">' +
      '<label class="doc-links-field">Data<input id="dlDate" type="date" value="' + esc(p.issueDate || p.purchaseDate || '') + '"></label>' +
      '<label class="doc-links-field">Valor (R$)<input id="dlValue" type="number" min="0" step="0.01" value="' + esc(p.value || '') + '"></label></div>' +
      (p.fiscalKey
        ? '<label class="doc-links-field">Chave da nota/cupom<input id="dlKey" inputmode="numeric" value="' + esc(p.fiscalKey) + '"></label>'
        : '<input id="dlKey" type="hidden" value="">') +
      '<label class="doc-links-field">Bem ou assunto ligado<input id="dlRelated" value="' + esc(p.relatedItem || '') + '"></label>' +
      '<div class="doc-links-grid">' +
      '<label class="doc-links-field">Marca / modelo<input id="dlBrand" value="' + esc(p.brandModel || '') + '"></label>' +
      '<label class="doc-links-field">Garantia até<input id="dlWarranty" type="date" value="' + esc(p.warrantyEnd || '') + '"></label></div>' +
      '<div class="doc-links-actions">' +
      '<button type="button" class="doc-links-btn primary" data-dl="create">' +
        (existing ? 'Criar outra ficha mesmo assim' : 'Salvar ficha e ligar') + '</button>' +
      '<button type="button" class="doc-links-btn" data-dl="full">Abrir formulário completo</button>' +
      '<button type="button" class="doc-links-btn ghost" data-dl="cancel">Agora não</button></div>'
    );
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dl]');
      if (!btn) return;
      var action = btn.dataset.dl;
      if (action === 'cancel') { closeOverlay(); return; }
      if (action === 'open-existing' && existing) { location.href = documentUrl(existing.id); return; }
      if (action === 'link-existing' && existing) {
        linkDocument(existing.id, record);
        closeOverlay(); refreshSections();
        if (opts.onDone) opts.onDone(existing, 'linked');
        return;
      }
      var data = {
        name: overlay.querySelector('#dlName').value.trim(),
        categoryId: overlay.querySelector('#dlCategory').value,
        type: overlay.querySelector('#dlType').value,
        supplier: overlay.querySelector('#dlSupplier').value.trim(),
        issueDate: overlay.querySelector('#dlDate').value,
        purchaseDate: overlay.querySelector('#dlDate').value,
        value: Number(overlay.querySelector('#dlValue').value || 0),
        fiscalKey: digits(overlay.querySelector('#dlKey').value),
        relatedItem: overlay.querySelector('#dlRelated').value.trim(),
        brandModel: overlay.querySelector('#dlBrand').value.trim(),
        warrantyEnd: overlay.querySelector('#dlWarranty').value
      };
      if (!data.name) { overlay.querySelector('#dlName').focus(); return; }
      if (action === 'full') { goCreateInDocuments(data, record); return; }
      var doc = createDocument(data, record);
      closeOverlay(); refreshSections();
      if (opts.onDone) opts.onDone(doc, 'created');
      else showDone(doc);
    });
  }
  function showDone(doc) {
    var overlay = openSheet(
      '<h3>Ficha guardada</h3><p class="sub"><b>' + esc(doc.name) +
      '</b> já está em Documentos e ligada a este registro. ' +
      'Anexe foto/PDF da nota, garantia ou manual quando quiser.</p>' +
      '<div class="doc-links-actions">' +
      '<button type="button" class="doc-links-btn primary" data-dl="open">Abrir ficha para anexar</button>' +
      '<button type="button" class="doc-links-btn" data-dl="close">Continuar aqui</button></div>');
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dl]');
      if (!btn) return;
      if (btn.dataset.dl === 'open') location.href = documentUrl(doc.id);
      else closeOverlay();
    });
  }
  function openLinkExisting(record, opts) {
    opts = opts || {};
    var docs = documents();
    var overlay = openSheet(
      '<h3>Ligar a uma ficha</h3>' +
      '<p class="sub">Escolha a ficha de Documentos que corresponde a <b>' +
        esc(record.title) + '</b>. Só a ligação é criada; os dados continuam em cada área.</p>' +
      '<label class="doc-links-field">Buscar ficha<input id="dlSearch" placeholder="Nome, loja, chave…"></label>' +
      '<div class="doc-links-list" id="dlDocList"></div>' +
      '<div class="doc-links-actions"><button type="button" class="doc-links-btn ghost" data-dl="cancel">Cancelar</button></div>');
    var list = overlay.querySelector('#dlDocList');
    function render(q) {
      var nq = norm(q);
      var found = docs.filter(function (d) {
        if (!nq) return true;
        return norm([d.name, d.supplier, d.relatedItem, d.brandModel, d.nfceKey || d.fiscalKey]
          .join(' ')).indexOf(nq) >= 0;
      }).slice(0, 30);
      list.innerHTML = found.length ? found.map(function (d) {
        var already = activeRelations(d).some(function (r) {
          return r.area === record.area && String(r.recordId) === String(record.recordId);
        });
        return '<div class="doc-link-row"><span><b>' + esc(d.name) + '</b><span>' +
          esc([d.supplier, fmtDate(d.issueDate || d.purchaseDate), money(d.value)]
            .filter(Boolean).join(' · ') || 'Sem resumo') + '</span></span>' +
          '<button type="button" class="doc-links-btn' + (already ? '' : ' primary') +
          '" data-doc="' + esc(d.id) + '"' + (already ? ' disabled' : '') + '>' +
          (already ? 'Já ligada' : 'Ligar') + '</button></div>';
      }).join('')
      : '<p class="sub">Nenhuma ficha encontrada neste aparelho' +
        (isGuest() ? ' (modo convidado)' : '') +
        '. Se ela ainda não sincronizou aqui, abra Documentos uma vez ou crie uma nova.</p>';
    }
    render('');
    overlay.querySelector('#dlSearch').addEventListener('input', function (e) { render(e.target.value); });
    overlay.addEventListener('click', function (e) {
      if (e.target.closest('[data-dl="cancel"]')) { closeOverlay(); return; }
      var btn = e.target.closest('[data-doc]');
      if (!btn || btn.disabled) return;
      var doc = linkDocument(btn.dataset.doc, record);
      closeOverlay(); refreshSections();
      if (opts.onDone) opts.onDone(doc, 'linked');
      else showDone(doc);
    });
  }

  /* ---------- seção automática nos detalhes das áreas ---------- */
  function sectionHtml(area, recordId) {
    injectStyles();
    var record = recordById(area, recordId);
    var linked = linkedDocuments(area, recordId);
    var title = area === 'listas' ? 'Documentos deste item'
      : area === 'prestadores-servico' ? 'Orçamento, nota e garantia deste serviço'
      : area === 'prestadores' ? 'Documentos do prestador'
      : area.indexOf('saude') === 0 ? 'Documentos ligados'
      : 'Documentos deste cupom';
    var hint = area === 'listas'
      ? 'Manual, garantia ou nota ficam em Documentos, ligados a este item da lista.'
      : area === 'saude-equipamento'
      ? 'Nota, garantia e manual ficam em Documentos, ligados a este equipamento.'
      : area === 'prestadores-servico'
      ? 'Orçamento, nota e garantia ficam em Documentos, ligados a este serviço — e aparecem dos dois lados.'
      : area === 'prestadores'
      ? 'Contrato, comprovante ou garantia ficam em Documentos, ligados a este prestador.'
      : 'Guarde a ficha do bem com nota/garantia em Documentos, sem duplicar o cupom.';
    var rows = linked.map(function (d) {
      return '<div class="doc-link-row"><span><b>' + esc(d.name) + '</b><span>' +
        esc([d.supplier, fmtDate(d.warrantyEnd) ? 'garantia até ' + fmtDate(d.warrantyEnd) : '',
             money(d.value)].filter(Boolean).join(' · ') || 'Ficha em Documentos') +
        '</span></span><a class="doc-links-btn" href="' + documentUrl(d.id) + '">Abrir ficha</a></div>';
    }).join('');
    return '<div class="doc-links-box" data-doc-links-section="' + esc(area) +
      '" data-record-id="' + esc(recordId) + '">' +
      '<h4>' + title + '</h4><p>' + hint + '</p>' +
      (rows ? '<div class="doc-links-list">' + rows + '</div>' : '') +
      '<div class="doc-links-actions">' +
      '<button type="button" class="doc-links-btn primary" data-dl-act="create">' +
        (area.indexOf('prestadores') === 0 ? 'Adicionar documento' : 'Criar ficha em Documentos') + '</button>' +
      '<button type="button" class="doc-links-btn" data-dl-act="link">Ligar a uma ficha</button>' +
      '</div>' +
      (!record ? '<p style="margin-top:8px">Registro ainda não lido neste aparelho; a ligação usa o identificador guardado.</p>' : '') +
      '</div>';
  }
  function refreshSections() {
    document.querySelectorAll('[data-doc-links-placeholder]').forEach(function (ph) {
      ph.innerHTML = sectionHtml(ph.dataset.docLinksPlaceholder, ph.dataset.recordId);
    });
  }
  function placeholder(area, recordId) {
    return '<div data-doc-links-placeholder="' + esc(area) +
      '" data-record-id="' + esc(recordId) + '"></div>';
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-dl-act]');
    if (!btn) return;
    var box = btn.closest('[data-doc-links-section]');
    if (!box) return;
    var area = box.dataset.docLinksSection, recordId = box.dataset.recordId;
    var record = recordById(area, recordId) ||
      { area: area, recordId: recordId, title: '', categoryId: 'cat-outros', type: 'documento' };
    if (btn.dataset.dlAct === 'create') openCreate(record);
    if (btn.dataset.dlAct === 'link') openLinkExisting(record);
  }, true); // captura: modais das áreas usam stopPropagation no cartão
  var observer = null;
  function watchPlaceholders() {
    refreshSections();
    if (observer || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      var needs = mutations.some(function (m) {
        return Array.prototype.some.call(m.addedNodes || [], function (n) {
          return n.nodeType === 1 && (n.matches && n.matches('[data-doc-links-placeholder]') ||
            n.querySelector && n.querySelector('[data-doc-links-placeholder]'));
        });
      });
      if (needs) refreshSections();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', watchPlaceholders);
  else watchPlaceholders();

  /* ---------- sugestão discreta depois de salvar cupom ---------- */
  function maybeSuggestCoupon(area, record) {
    if (!record || isGuest()) return false;
    var sug = couponSuggestion(area, record);
    if (!sug.eligible) return false;
    injectStyles();
    var old = document.getElementById('docLinksBanner');
    if (old) old.remove();
    var banner = document.createElement('div');
    banner.className = 'doc-links-banner'; banner.id = 'docLinksBanner';
    banner.setAttribute('role', 'status');
    banner.innerHTML =
      '<b>' + (sug.existing ? 'Este cupom já tem ficha em Documentos'
                            : 'Guardar a ficha deste bem em Documentos?') + '</b>' +
      '<p>' + esc(record.title) +
        (record.value ? ' · ' + esc(money(record.value)) : '') +
        '. A ficha guarda nota, garantia e manual ligados ao cupom, sem duplicar valores.</p>' +
      '<div class="doc-links-actions">' +
      (sug.existing
        ? '<button type="button" class="doc-links-btn primary" data-dl-banner="link">Ligar à ficha existente</button>' +
          '<button type="button" class="doc-links-btn" data-dl-banner="open">Abrir ficha</button>'
        : '<button type="button" class="doc-links-btn primary" data-dl-banner="create">Criar ficha</button>' +
          '<button type="button" class="doc-links-btn" data-dl-banner="linklist">Ligar a uma ficha</button>') +
      '<button type="button" class="doc-links-btn ghost" data-dl-banner="dismiss">Não sugerir para este cupom</button>' +
      '<button type="button" class="doc-links-btn ghost" data-dl-banner="close">Agora não</button></div>';
    document.body.appendChild(banner);
    banner.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dl-banner]');
      if (!btn) return;
      var action = btn.dataset.dlBanner;
      banner.remove();
      if (action === 'dismiss') dismissSuggestion(area, record);
      if (action === 'create') openCreate(record);
      if (action === 'linklist') openLinkExisting(record);
      if (action === 'link' && sug.existing) { linkDocument(sug.existing.id, record); refreshSections(); }
      if (action === 'open' && sug.existing) location.href = documentUrl(sug.existing.id);
    });
    return true;
  }

  window.EMOHOUSE_DOC_LINKS = {
    AREA_LABELS: AREA_LABELS, AREA_SHORT: AREA_SHORT,
    isGuest: isGuest, records: records, recordById: recordById,
    availableAreas: availableAreas, documents: documents, docState: docState,
    saveDocState: saveDocState, findByKey: findByKey,
    linkedDocuments: linkedDocuments, relationsOf: relationsOf,
    activeRelations: activeRelations, syncLegacyLinks: syncLegacyLinks,
    sanitizeRelation: sanitizeRelation, couponSuggestion: couponSuggestion,
    dismissSuggestion: dismissSuggestion, maybeSuggestCoupon: maybeSuggestCoupon,
    createDocument: createDocument, linkDocument: linkDocument,
    unlinkDocument: unlinkDocument, relinkDocument: relinkDocument,
    openCreate: openCreate, openLinkExisting: openLinkExisting,
    sectionHtml: sectionHtml, placeholder: placeholder, refreshSections: refreshSections,
    recordUrl: recordUrl, documentUrl: documentUrl,
    goCreateInDocuments: goCreateInDocuments, expirySummary: expirySummary,
    expirySummaryRemote: expirySummaryRemote,
    syncRemote: syncRemote, mergeStates: mergeStates, prefillFor: prefillFor,
    esc: esc, norm: norm, digits: digits, money: money, fmtDate: fmtDate
  };
})();
