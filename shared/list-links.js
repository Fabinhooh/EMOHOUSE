/* EMOHOUSE — integrações das Listas (fase 3 de Listas)
   Módulo compartilhado, sem dependências, no mesmo padrão do
   document-links.js. Cada área continua dona dos seus dados:
   - a lista guarda a intenção; o Estoque guarda o que tem;
   - Finanças só recebe compromisso previsto com prévia+confirmação;
   - prestador/documento são ligados por id, sem duplicar cadastro;
   - lembrete mora na lista; o Cronograma só mostra e reflete.
   Nada é salvo sem confirmação. Remoção de ligação tem desfazer.
   Convidado só lê/escreve chaves convidado_ das áreas novas e nunca
   lê nem altera Estoque/Finanças da casa. Modo quieto: nenhum aviso
   antes de 2027-01-14 (só selos discretos dentro do app). */
(function () {
  'use strict';
  if (window.EMOHOUSE_LIST_LINKS) return;

  var QUIET_UNTIL = '2027-01-14';
  var SUPABASE_URL = 'https://edjbkmygbmwgpzegwdvl.supabase.co';
  var SUPABASE_ANON = 'sb_publishable_z77XGpTHoXz8FkFANRYCtA_7A9DQ9fD';
  var LISTAS_KEY = 'emohouse_listas_state';
  var PROVIDERS_KEY = 'emohouse_prestadores_state';
  var DOC_KEY = 'emohouse_documentos_state';
  var SHOPPING_TEMPLATES = { compras: 1, mantimentos: 1 };
  var STOCK_LOCATIONS = ['Despensa', 'Geladeira', 'Freezer', 'Banheiro', 'Lavanderia'];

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
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim().replace(/\s+/g, ' ');
  }
  function money(v) {
    var n = Number(v) || 0;
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v || '').trim().replace(/[R$\s]/g, '');
    if (!s) return 0;
    var n = Number(s.indexOf(',') >= 0 ? s.replace(/\./g, '').replace(',', '.') : s);
    return isFinite(n) ? n : 0;
  }
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 9);
  }
  function todayIso() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    return m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' às ' + m[4] + ':' + m[5] : '');
  }
  function basePath() {
    var parts = location.pathname.split('/').filter(Boolean);
    var areas = /^(financas|estoque|saude-casa|prestadores|documentos|listas|cronograma|automacoes|cabelo|mais)$/;
    var inArea = areas.test(parts[parts.length - 1] || '') ||
      areas.test(parts[parts.length - 2] || '');
    return inArea ? '../' : './';
  }
  function announce(area) {
    try {
      window.dispatchEvent(new CustomEvent('emohouse-' + area + '-changed'));
    } catch (e) {}
  }

  /* ---------- sessão / gavetas remotas ---------- */
  function session() {
    var s = readJSON('emohouse_session');
    return s && s.access_token ? s : null;
  }
  function ensureSession() {
    var s = session();
    if (!s || !s.refresh_token) return Promise.resolve(null);
    if (s.expires_at && s.expires_at * 1000 > Date.now() + 60000)
      return Promise.resolve(s);
    return fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (fresh) {
        if (!fresh || !fresh.access_token) return s.access_token ? s : null;
        fresh.expires_at = fresh.expires_at ||
          Math.floor(Date.now() / 1000) + (fresh.expires_in || 3600);
        if (window.EMOHOUSE_BRIDGE && EMOHOUSE_BRIDGE.saveSession)
          EMOHOUSE_BRIDGE.saveSession(fresh);
        else writeJSON('emohouse_session', fresh);
        return fresh;
      }).catch(function () { return s.access_token ? s : null; });
  }
  function api(path, opts) {
    opts = opts || {};
    return ensureSession().then(function (s) {
      if (!s) throw new Error('sem sessão');
      return fetch(SUPABASE_URL + path, {
        method: opts.method || 'GET',
        headers: {
          apikey: SUPABASE_ANON,
          Authorization: 'Bearer ' + s.access_token,
          'Content-Type': 'application/json',
          Prefer: opts.prefer || 'return=representation'
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.status === 204 ? null : r.json().catch(function () { return null; });
    });
  }
  function houseId() {
    var meta = readJSON('inv_sync_meta') || readJSON('sf_sync_meta') || {};
    if (meta.houseId) return Promise.resolve(meta.houseId);
    var s = session();
    if (!s || !s.user) return Promise.resolve(null);
    return api('/rest/v1/house_members?select=house_id&user_id=eq.' +
      encodeURIComponent(s.user.id))
      .then(function (rows) { return rows && rows[0] ? rows[0].house_id : null; })
      .catch(function () { return null; });
  }
  /* Escreve numa gaveta relendo o remoto e reaplicando a mutação
     (com trava otimista por updated_at), como o Estoque já faz ao
     mandar cupom para as Finanças. Se falhar, o local já guardou e
     a área dona sincroniza ao abrir — nada finge sucesso. */
  function remoteMutate(table, idColumn, mutate, mirror) {
    if (isGuest() || !session()) return Promise.resolve(false);
    return houseId().then(function (hid) {
      if (!hid) return false;
      var attempt = function (tries) {
        return api('/rest/v1/' + table + '?select=data,updated_at&' + idColumn +
            '=eq.' + encodeURIComponent(hid))
          .then(function (rows) {
            if (!rows || !rows[0]) return false;
            var data = rows[0].data || {};
            mutate(data);
            return api('/rest/v1/' + table + '?' + idColumn + '=eq.' +
                encodeURIComponent(hid) + '&updated_at=eq.' +
                encodeURIComponent(rows[0].updated_at), {
              method: 'PATCH',
              body: { data: data, updated_at: new Date().toISOString() }
            }).then(function (updated) {
              if (updated && updated.length) {
                if (mirror) mirror(data, updated[0].updated_at);
                return true;
              }
              return tries > 0 ? attempt(tries - 1) : false; // mudou no meio: relê e reaplica
            });
          });
      };
      return attempt(1);
    }).catch(function () { return false; });
  }

  /* ---------- estado das Listas ---------- */
  function listasState() {
    var st = readJSON(keyFor(LISTAS_KEY));
    if (!st || typeof st !== 'object')
      st = { format: 'emohouse-listas', version: 1, lists: [], items: [], templates: [], updatedAt: 0 };
    ['lists', 'items', 'templates'].forEach(function (k) {
      if (!Array.isArray(st[k])) st[k] = [];
    });
    return st;
  }
  function mergeListas(local, remote) {
    if (!remote || typeof remote !== 'object') return local;
    function mergeById(a, b) {
      var map = {};
      (a || []).concat(b || []).forEach(function (x) {
        if (!x || !x.id) return;
        var cur = map[x.id];
        if (!cur || Number(x.updatedAt || 0) >= Number(cur.updatedAt || 0)) map[x.id] = x;
      });
      return Object.keys(map).map(function (k) { return map[k]; });
    }
    return {
      format: 'emohouse-listas', version: 1,
      lists: mergeById(remote.lists, local.lists),
      items: mergeById(remote.items, local.items),
      templates: mergeById(remote.templates, local.templates),
      updatedAt: Math.max(Number(local.updatedAt || 0), Number(remote.updatedAt || 0))
    };
  }
  var listasSyncTimer = null;
  function saveListas(st) {
    st.updatedAt = Date.now();
    writeJSON(keyFor(LISTAS_KEY), st);
    announce('listas');
    if (isGuest() || !session()) return st;
    clearTimeout(listasSyncTimer);
    listasSyncTimer = setTimeout(function () {
      houseId().then(function (hid) {
        if (!hid) return null;
        return api('/rest/v1/lists_state?select=data&house_id=eq.' +
            encodeURIComponent(hid))
          .then(function (rows) {
            var remote = rows && rows[0] && rows[0].data;
            var merged = mergeListas(listasState(), remote);
            writeJSON(keyFor(LISTAS_KEY), merged);
            announce('listas');
            return api('/rest/v1/lists_state?on_conflict=house_id', {
              method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
              body: { house_id: hid, data: merged, updated_at: new Date().toISOString() }
            });
          });
      }).catch(function () {}); // offline: fica local, Listas mescla ao abrir
    }, 500);
    return st;
  }
  function mutateListas(fn) {
    var st = listasState();
    var result = fn(st);
    saveListas(st);
    return result;
  }
  function listOf(st, item) {
    return (st.lists || []).filter(function (l) {
      return l && !l.deleted && l.id === (item && item.listId);
    })[0] || null;
  }
  function templateIdOf(st, list) {
    if (!list) return '';
    if (list.templateSnapshot && list.templateSnapshot.baseTemplateId)
      return list.templateSnapshot.baseTemplateId;
    return list.templateId || '';
  }
  function isShoppingList(st, list) {
    return !!SHOPPING_TEMPLATES[templateIdOf(st, list)];
  }
  function itemTotal(item) {
    var f = (item && item.fields) || {};
    return (Number(f.price) || 0) * (Number(f.qty) || 1);
  }
  function pushItemHistory(item, text) {
    item.history = (Array.isArray(item.history) ? item.history : [])
      .concat([{ at: Date.now(), text: String(text).slice(0, 200) }]).slice(-100);
    item.updatedAt = Date.now();
  }
  function setItemLink(itemId, key, value, historyText) {
    return mutateListas(function (st) {
      var item = st.items.filter(function (i) { return i && i.id === itemId; })[0];
      if (!item) return null;
      item.links = item.links || {};
      item.links[key] = value || '';
      if (historyText) pushItemHistory(item, historyText);
      else item.updatedAt = Date.now();
      return item;
    });
  }

  /* ---------- resumo para hub / Finanças ---------- */
  function summary(fromState) {
    var st = fromState || listasState();
    var today = todayIso();
    var pending = 0, due = 0, shoppingTotal = 0, shoppingLists = [];
    (st.lists || []).forEach(function (list) {
      if (!list || list.deleted || list.archived) return;
      var items = (st.items || []).filter(function (i) {
        return i && !i.deleted && !i.done && i.listId === list.id;
      });
      if (isShoppingList(st, list) && items.length) {
        var total = items.reduce(function (s, i) { return s + itemTotal(i); }, 0);
        shoppingTotal += total;
        shoppingLists.push({ id: list.id, name: list.name, icon: list.icon || '🛒',
          pending: items.length, total: total });
      }
    });
    (st.items || []).forEach(function (i) {
      if (!i || i.deleted || i.done) return;
      var list = listOf(st, i);
      if (i.listId && (!list || list.archived)) return;
      pending++;
      var dueDate = i.fields && i.fields.due ? String(i.fields.due).slice(0, 10) : '';
      if (dueDate && dueDate <= today) due++;
    });
    return { pending: pending, due: due, quiet: today < QUIET_UNTIL,
             shoppingTotal: shoppingTotal, shoppingLists: shoppingLists };
  }
  function summaryRemote() {
    var local = listasState();
    if (isGuest() || !session()) return Promise.resolve(summary(local));
    return houseId().then(function (hid) {
      if (!hid) return summary(local);
      return api('/rest/v1/lists_state?select=data&house_id=eq.' +
          encodeURIComponent(hid))
        .then(function (rows) {
          var remote = rows && rows[0] && rows[0].data;
          return summary(remote ? mergeListas(local, remote) : local);
        });
    }).catch(function () { return summary(local); });
  }

  /* ---------- Estoque ---------- */
  function estoqueData() {
    if (isGuest()) return null; // convidado nunca lê o Estoque da casa
    var data = readJSON('inv_data');
    if (!data || typeof data !== 'object') return null;
    if (!Array.isArray(data.items)) data.items = [];
    if (!Array.isArray(data.movements)) data.movements = [];
    if (!Array.isArray(data.logs)) data.logs = [];
    if (!Array.isArray(data.removedItems)) data.removedItems = [];
    return data;
  }
  function normUnit(u) {
    var n = norm(u);
    var aliases = { unidade: 'un', unidades: 'un', unid: 'un', peca: 'un', pecas: 'un',
      litro: 'l', litros: 'l', quilo: 'kg', quilos: 'kg', grama: 'g', gramas: 'g',
      pacote: 'pct', pacotes: 'pct', caixa: 'cx', caixas: 'cx' };
    return aliases[n] || n;
  }
  /* Mesmo produto = mesmo nome (sem caixa/acentos) e unidade compatível.
     Nome igual com unidade diferente vira variante nova, sem somar
     kg com unidade por engano. */
  function findStockMatch(data, name, unit, linkedId) {
    if (!data) return null;
    if (linkedId) {
      var linked = data.items.filter(function (i) {
        return i && String(i.id) === String(linkedId);
      })[0];
      if (linked) return linked;
    }
    var n = norm(name), u = normUnit(unit || 'un');
    return data.items.filter(function (i) {
      return i && norm(i.name) === n && normUnit(i.unit || 'un') === u;
    })[0] || null;
  }
  function stockLocations(data) {
    var seen = {}, out = [];
    STOCK_LOCATIONS.concat((data ? data.items : []).map(function (i) {
      return i && i.location;
    })).forEach(function (loc) {
      var v = String(loc || '').trim();
      if (v && !seen[norm(v)]) { seen[norm(v)] = 1; out.push(v); }
    });
    return out;
  }
  function applyEstoqueMutation(mutate) {
    var data = estoqueData();
    if (!data) return Promise.resolve(false);
    mutate(data);
    data.lastUpdated = new Date().toISOString();
    writeJSON('inv_data', data);
    var meta = readJSON('inv_sync_meta') || {};
    meta.pendingPush = true;
    writeJSON('inv_sync_meta', meta);
    announce('estoque');
    return remoteMutate('house_state', 'id', function (remote) {
      if (!Array.isArray(remote.items)) remote.items = [];
      if (!Array.isArray(remote.movements)) remote.movements = [];
      if (!Array.isArray(remote.logs)) remote.logs = [];
      if (!Array.isArray(remote.removedItems)) remote.removedItems = [];
      mutate(remote);
      remote.lastUpdated = new Date().toISOString();
    }, function (remote, updatedAt) {
      writeJSON('inv_data', remote);
      var m = readJSON('inv_sync_meta') || {};
      m.pendingPush = false;
      m.lastRemoteUpdatedAt = updatedAt;
      writeJSON('inv_sync_meta', m);
      announce('estoque');
    });
  }
  /* entries: [{listItemId, stockId, isNew, name, qty, unit, location,
     dest:'reserva'|'uso', price, store, listName}] — ids já decididos
     na prévia, então reaplicar no remoto não duplica. */
  function estoqueEntryMutation(entries, undo) {
    return function (data) {
      entries.forEach(function (e) {
        var movId = 'mov-listas-' + e.stockId + '-' + e.batchId;
        if (!undo && data.movements.some(function (m) { return m && m.id === movId; }))
          return; // já aplicado (reaplicação no remoto)
        var item = data.items.filter(function (i) {
          return i && String(i.id) === String(e.stockId);
        })[0];
        if (undo) {
          if (!item) return;
          if (e.isNew && Number(item.qty || 0) <= e.qty) {
            data.items = data.items.filter(function (i) {
              return String(i.id) !== String(e.stockId);
            });
            if (!data.removedItems.some(function (r) {
              return r && String(r.id) === String(e.stockId);
            })) data.removedItems.push({ id: e.stockId, name: e.name, at: Date.now() });
          } else {
            item.qty = Math.max(0, (Number(item.qty) || 0) - e.qty);
            if (typeof item.reserveQty === 'number')
              item.reserveQty = Math.max(0, Math.min(item.qty,
                item.reserveQty - (e.dest === 'reserva' ? e.qty : 0)));
            item.lastUpdate = todayIso();
          }
          data.movements = data.movements.filter(function (m) {
            return !m || m.id !== movId;
          });
          data.logs.unshift({ id: uid('log'), date: todayIso(), type: 'ajuste',
            itemId: e.stockId, itemName: e.name, qty: -e.qty, unit: e.unit,
            note: 'Desfeita a entrada vinda das Listas' });
          return;
        }
        if (!item) {
          item = { id: e.stockId, name: e.name, qty: 0, unit: e.unit || 'un',
            cat: '', subcat: '', tags: [], alertRed: 0, alertOrange: 0,
            expiry: '', establishment: '', price: 0, barcode: '',
            location: e.location || '', reserveQty: 0, lastUpdate: todayIso() };
          data.items.push(item);
        }
        item.qty = (Number(item.qty) || 0) + e.qty;
        /* Reserva: item novo nasce na reserva ou em uso conforme a
           escolha; item antigo sem reserva definida só mexe no total
           (nenhuma divisão é inventada). */
        if (e.isNew) item.reserveQty = e.dest === 'reserva' ? e.qty : 0;
        else if (e.dest === 'reserva' && typeof item.reserveQty === 'number')
          item.reserveQty = Math.min(item.qty, item.reserveQty + e.qty);
        if (e.location && !item.location) item.location = e.location;
        if (e.price) item.price = e.price;
        if (e.store) item.establishment = e.store;
        item.lastUpdate = todayIso();
        data.movements.unshift({ id: movId, type: 'entrada', itemId: e.stockId,
          itemName: e.name, qty: e.qty, unit: e.unit || 'un', date: todayIso(),
          source: 'listas', note: 'Veio da lista ' + (e.listName || 'de compras') });
        data.logs.unshift({ id: uid('log'), date: todayIso(), type: 'entrada',
          itemId: e.stockId, itemName: e.name, qty: e.qty, unit: e.unit || 'un',
          note: 'Entrada pelas Listas' });
      });
      data.movements = data.movements.slice(0, 2000);
      data.logs = data.logs.slice(0, 2000);
    };
  }
  function addEntriesToEstoque(entries) {
    var batchId = uid('lote');
    entries.forEach(function (e) { e.batchId = batchId; });
    return applyEstoqueMutation(estoqueEntryMutation(entries, false))
      .then(function () {
        mutateListas(function (st) {
          entries.forEach(function (e) {
            var item = st.items.filter(function (i) {
              return i && i.id === e.listItemId;
            })[0];
            if (!item) return;
            item.links = item.links || {};
            item.links.estoqueId = String(e.stockId);
            pushItemHistory(item, 'Adicionado ao Estoque (' + e.qty + ' ' +
              (e.unit || 'un') + (e.dest === 'reserva' ? ', reserva' : ', em uso') + ')');
          });
        });
        return entries;
      });
  }
  function undoEntriesToEstoque(entries) {
    return applyEstoqueMutation(estoqueEntryMutation(entries, true))
      .then(function () {
        mutateListas(function (st) {
          entries.forEach(function (e) {
            var item = st.items.filter(function (i) {
              return i && i.id === e.listItemId;
            })[0];
            if (!item) return;
            if (item.links && String(item.links.estoqueId) === String(e.stockId) && e.isNew)
              item.links.estoqueId = '';
            pushItemHistory(item, 'Entrada no Estoque desfeita');
          });
        });
      });
  }

  /* ---------- Finanças ---------- */
  function financasData() {
    if (isGuest()) return null; // convidado nunca lê as Finanças da casa
    var data = readJSON('sf_1000');
    if (!data || typeof data !== 'object') return null;
    if (!Array.isArray(data.notes)) data.notes = [];
    return data;
  }
  function activeCommitmentForList(listId) {
    var data = financasData();
    if (!data) return null;
    return data.notes.filter(function (n) {
      return n && n.sourceListId === listId && n.installments &&
        n.installments.cancelledFrom == null &&
        !(n.installments.paid || []).length;
    })[0] || null;
  }
  function applyFinancasMutation(mutate) {
    var data = financasData();
    if (!data) return Promise.resolve(false);
    mutate(data);
    writeJSON('sf_1000', data);
    var meta = readJSON('sf_sync_meta') || {};
    meta.pendingPush = true;
    writeJSON('sf_sync_meta', meta);
    announce('financas');
    return remoteMutate('finance_state', 'house_id', function (remote) {
      if (!Array.isArray(remote.notes)) remote.notes = [];
      mutate(remote);
    }, function (remote, updatedAt) {
      writeJSON('sf_1000', remote);
      var m = readJSON('sf_sync_meta') || {};
      m.pendingPush = false;
      m.lastRemoteUpdatedAt = updatedAt;
      writeJSON('sf_sync_meta', m);
      announce('financas');
    });
  }
  /* Compromisso previsto = nota com pagamento futuro único: entra no
     ciclo do vencimento como compromisso, nunca como gasto à vista,
     e sem dupla contagem (ao comprar, marca pago ou cancela). */
  function registerFinanceCommitment(payload) {
    var noteId = uid('lista');
    var note = {
      id: noteId, date: todayIso(), store: payload.store || payload.listName,
      val: payload.total, key: '', method: '', bank: '', color: '',
      scope: 'Casa', photos: [], user: '', time: '', discount: 0,
      pantryStatus: '', destination: '',
      notes: 'Compromisso previsto da lista “' + payload.listName +
        '” (Listas). Ao comprar de verdade, marque como pago ou cancele — não lance de novo.',
      source: 'listas', sourceListId: payload.listId,
      items: payload.items || [],
      installments: { kind: 'futuro', count: 1, total: payload.total,
        firstDue: payload.due, amounts: [payload.total], paid: [],
        cancelledFrom: null, detail: 'Lista: ' + payload.listName, obs: '' }
    };
    return applyFinancasMutation(function (data) {
      if (!data.notes.some(function (n) { return n && n.id === noteId; }))
        data.notes.unshift(note);
    }).then(function () {
      mutateListas(function (st) {
        (payload.itemIds || []).forEach(function (id) {
          var item = st.items.filter(function (i) { return i && i.id === id; })[0];
          if (!item) return;
          item.links = item.links || {};
          item.links.financaId = noteId;
          pushItemHistory(item, 'Compromisso previsto nas Finanças: ' +
            money(payload.total) + ' para ' + fmtDate(payload.due));
        });
      });
      return note;
    });
  }
  function undoFinanceCommitment(noteId) {
    return applyFinancasMutation(function (data) {
      var note = data.notes.filter(function (n) { return n && n.id === noteId; })[0];
      if (note && note.installments && !(note.installments.paid || []).length)
        note.installments.cancelledFrom = 0;
    });
  }

  /* ---------- Prestadores ---------- */
  function providers() {
    var st = readJSON(keyFor(PROVIDERS_KEY)) || {};
    return (Array.isArray(st.providers) ? st.providers : [])
      .filter(function (p) { return p && !p.deleted; });
  }
  function providerById(id) {
    return providers().filter(function (p) { return String(p.id) === String(id); })[0] || null;
  }
  function providerStatusLabel(p) {
    return p.status === 'nunca-mais' ? 'nunca mais chamar'
      : p.status === 'indicado' ? 'indicado · ainda não testado' : 'já fez serviço';
  }
  function linkedItemsForProvider(providerId) {
    var st = listasState();
    return (st.items || []).filter(function (i) {
      return i && !i.deleted && i.links &&
        String(i.links.prestadorId) === String(providerId);
    }).map(function (i) {
      var list = listOf(st, i);
      return { item: i, listName: list ? list.name : 'Caixa de entrada',
               listIcon: list ? (list.icon || '📋') : '📥' };
    });
  }

  /* ---------- Documentos ---------- */
  function documents() {
    if (window.EMOHOUSE_DOC_LINKS) return EMOHOUSE_DOC_LINKS.documents();
    var st = readJSON(keyFor(DOC_KEY)) || {};
    return (Array.isArray(st.documents) ? st.documents : [])
      .filter(function (d) { return d && !d.deleted; });
  }
  function documentById(id) {
    return documents().filter(function (d) { return String(d.id) === String(id); })[0] || null;
  }
  function equivalentDocument(item) {
    var n = norm(item && item.title);
    if (!n) return null;
    return documents().filter(function (d) {
      return norm(d.name) === n || norm(d.relatedItem) === n;
    })[0] || null;
  }
  function listRecord(item, listName) {
    return { area: 'listas', recordId: String(item.id), kind: 'item-lista',
      title: item.title, subtitle: listName || '',
      supplier: (item.fields && item.fields.store) || '',
      date: '', value: Number(item.fields && item.fields.price) || 0,
      key: '', relatedItem: item.title,
      categoryId: 'cat-bens-garantias', type: 'garantia' };
  }

  /* ---------- Lembretes (Cronograma) ---------- */
  function nextDue(dueIso, repeat) {
    var d = new Date(dueIso);
    if (isNaN(d)) return '';
    if (repeat === 'Todo dia') d.setDate(d.getDate() + 1);
    else if (repeat === 'Toda semana') d.setDate(d.getDate() + 7);
    else if (repeat === 'Todo mês') d.setMonth(d.getMonth() + 1);
    else if (repeat === 'Todo ano') d.setFullYear(d.getFullYear() + 1);
    else return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function reminders() {
    var st = listasState();
    return (st.items || []).filter(function (i) {
      return i && !i.deleted && !i.done && i.fields && i.fields.due;
    }).map(function (i) {
      var list = listOf(st, i);
      return { item: i, listName: list ? list.name : 'Caixa de entrada',
               due: String(i.fields.due), repeat: i.fields.repeat || '' };
    }).sort(function (a, b) { return a.due.localeCompare(b.due); });
  }
  /* Concluir/adiar no Cronograma escreve no item da lista (fonte
     única), respeitando repetição — sem outro sistema de lembretes. */
  function completeReminder(itemId) {
    var message = '';
    mutateListas(function (st) {
      var item = st.items.filter(function (i) { return i && i.id === itemId; })[0];
      if (!item) return;
      var repeat = item.fields && item.fields.repeat;
      if (item.fields && item.fields.due && repeat && repeat !== 'Não repete') {
        var next = nextDue(item.fields.due, repeat);
        if (next) {
          item.fields.due = next;
          item.done = false; item.doneAt = 0;
          pushItemHistory(item, 'Concluído no Cronograma; próximo lembrete em ' + fmtDate(next));
          message = 'Feito ✓ Próximo lembrete: ' + fmtDate(next);
          return;
        }
      }
      item.done = true; item.doneAt = Date.now();
      pushItemHistory(item, 'Concluído no Cronograma');
      message = 'Lembrete feito ✓';
    });
    return message;
  }
  function snoozeReminder(itemId, days) {
    var message = '';
    mutateListas(function (st) {
      var item = st.items.filter(function (i) { return i && i.id === itemId; })[0];
      if (!item || !item.fields || !item.fields.due) return;
      var d = new Date(item.fields.due);
      if (isNaN(d)) return;
      d.setDate(d.getDate() + Number(days || 1));
      var p = function (n) { return String(n).padStart(2, '0'); };
      item.fields.due = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' +
        p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
      pushItemHistory(item, 'Adiado no Cronograma para ' + fmtDate(item.fields.due));
      message = 'Adiado sem culpa para ' + fmtDate(item.fields.due) + ' ⏰';
    });
    return message;
  }

  /* ---------- Estoque → Listas (caminho inverso) ---------- */
  function mantimentosLists() {
    var st = listasState();
    return (st.lists || []).filter(function (l) {
      return l && !l.deleted && !l.archived && isShoppingList(st, l);
    });
  }
  function pendingDuplicateForStock(stockId, title) {
    var st = listasState();
    return (st.items || []).filter(function (i) {
      return i && !i.deleted && !i.done &&
        ((i.links && String(i.links.estoqueId) === String(stockId)) ||
         norm(i.title) === norm(title));
    })[0] || null;
  }
  function addStockItemsToList(stockItems, target) {
    var createdIds = [];
    mutateListas(function (st) {
      var listId = target.listId;
      if (!listId) {
        var now = Date.now();
        var list = { id: uid('lista'), name: target.newListName || 'Mantimentos',
          templateId: 'mantimentos', icon: '🧺', color: '', templateSnapshot: null,
          owner: 'casa', tags: [], favorite: false, archived: false,
          order: now, deleted: false, createdAt: now, updatedAt: now };
        st.lists.push(list);
        listId = list.id;
      }
      stockItems.forEach(function (s, idx) {
        var now2 = Date.now();
        var item = { id: uid('item'), listId: listId, title: s.name,
          done: false, doneAt: 0, priority: 0, tags: [], owner: 'casa',
          note: s.note || '', link: '',
          fields: { qty: s.qty || 1, unit: s.unit || 'un' },
          links: { estoqueId: String(s.stockId), financaId: '', prestadorId: '',
                   documentoId: '', cronogramaId: '', receitaId: '' },
          order: now2 + idx, deleted: false, createdAt: now2, updatedAt: now2,
          history: [{ at: now2, text: 'Veio do Estoque (acabou/zerado)' }] };
        if (s.price) item.fields.price = s.price;
        if (s.store) item.fields.store = s.store;
        st.items.push(item);
        createdIds.push(item.id);
      });
    });
    return createdIds;
  }
  function undoStockItemsToList(createdIds) {
    mutateListas(function (st) {
      st.items.forEach(function (i) {
        if (i && createdIds.indexOf(i.id) >= 0) {
          i.deleted = true;
          pushItemHistory(i, 'Removido (desfazer do Estoque → Listas)');
        }
      });
    });
  }

  /* ---------- interface compartilhada ---------- */
  function injectStyles() {
    if (document.getElementById('listLinksStyle')) return;
    var css = [
      '.ll-box{margin:14px 0;padding:14px;border:1px solid var(--border,var(--line,#e5e0f5));border-radius:16px;background:var(--card,#fff);color:inherit}',
      '.ll-box h4{margin:0 0 4px;font-size:15px}',
      '.ll-box p{margin:0 0 10px;font-size:13px;opacity:.78}',
      '.ll-list{display:grid;gap:8px;margin:0 0 10px}',
      '.ll-row{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--border,var(--line,#e5e0f5));border-radius:12px}',
      '.ll-row b{display:block;font-size:14px}.ll-row span{font-size:12px;opacity:.72}',
      '.ll-actions{display:flex;flex-wrap:wrap;gap:8px}',
      '.ll-btn{appearance:none;border:1px solid var(--border,var(--line,#ddd6fe));background:var(--card,#fff);color:inherit;border-radius:999px;padding:9px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;min-height:44px;text-decoration:none;display:inline-flex;align-items:center}',
      '.ll-btn.primary{background:#6d28d9;border-color:#6d28d9;color:#fff}',
      '.ll-btn.ghost{border-color:transparent;opacity:.85}',
      '.ll-btn[disabled]{opacity:.45;cursor:default}',
      '.ll-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(109,40,217,.12);color:inherit;text-decoration:none}',
      '.ll-chip.warn{background:rgba(220,38,38,.14)}',
      '.ll-overlay{position:fixed;inset:0;z-index:99995;background:rgba(20,16,40,.5);display:flex;align-items:flex-end;justify-content:center}',
      '.ll-sheet{background:var(--card,#fff);color:var(--text,#1f2430);width:100%;max-width:600px;max-height:92dvh;overflow:auto;border-radius:22px 22px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -12px 40px rgba(0,0,0,.25)}',
      '@media(min-width:700px){.ll-overlay{align-items:center}.ll-sheet{border-radius:22px}}',
      '.ll-sheet h3{margin:0 0 6px;font-size:18px}.ll-sheet .sub{margin:0 0 14px;font-size:13px;opacity:.78}',
      '.ll-field{display:block;margin:0 0 12px;font-size:13px;font-weight:600}',
      '.ll-field input,.ll-field select,.ll-field textarea{width:100%;box-sizing:border-box;margin-top:5px;padding:11px 12px;border:1px solid var(--border,#ddd6fe);border-radius:12px;background:var(--bg,#fff);color:inherit;font:inherit;font-weight:400;min-height:44px}',
      '.ll-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.ll-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}',
      '@media(max-width:520px){.ll-grid3{grid-template-columns:1fr 1fr}}',
      '.ll-note{padding:11px 12px;border-radius:12px;background:rgba(109,40,217,.09);font-size:13px;margin:0 0 12px}',
      '.ll-note.warn{background:rgba(220,38,38,.10)}',
      '.ll-entry{border:1px solid var(--border,#e5e0f5);border-radius:14px;padding:12px;margin:0 0 10px}',
      '.ll-entry-head{display:flex;gap:8px;align-items:center;margin:0 0 8px;font-weight:700;font-size:14px}',
      '.ll-entry-head input[type=checkbox]{width:22px;height:22px;flex:none}',
      '.ll-match{font-size:12.5px;opacity:.8;margin:0 0 8px}',
      '.ll-toast{position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:99999;max-width:560px;margin:0 auto;background:#211d33;color:#f3f0ff;border-radius:16px;padding:13px 14px;box-shadow:0 16px 44px rgba(30,20,80,.35);display:flex;gap:10px;align-items:center;font-size:14px}',
      '.ll-toast span{flex:1}.ll-toast button{appearance:none;border:0;background:transparent;color:#c4b5fd;font:inherit;font-weight:800;cursor:pointer;min-height:44px;padding:0 8px}',
      'body.dark .ll-sheet,html[data-theme="dark"] .ll-sheet{--card:#211d33;--text:#f3f0ff;--bg:#17142a;--border:#3d3663}',
      '@media(prefers-color-scheme:dark){.ll-sheet{--card:#211d33;--text:#f3f0ff;--bg:#17142a;--border:#3d3663}}'
    ].join('\n');
    var style = document.createElement('style');
    style.id = 'listLinksStyle'; style.textContent = css;
    document.head.appendChild(style);
  }
  function closeSheet() {
    var o = document.getElementById('listLinksOverlay');
    if (o) o.remove();
  }
  function openSheet(html) {
    injectStyles(); closeSheet();
    var overlay = document.createElement('div');
    overlay.className = 'll-overlay'; overlay.id = 'listLinksOverlay';
    overlay.innerHTML = '<div class="ll-sheet" role="dialog" aria-modal="true">' + html + '</div>';
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeSheet();
    });
    document.body.appendChild(overlay);
    return overlay;
  }
  var toastTimer = null;
  function toast(message, undoFn, actionLabel) {
    injectStyles();
    var old = document.getElementById('listLinksToast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'll-toast'; el.id = 'listLinksToast';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span>' + esc(message) + '</span>' +
      (undoFn ? '<button type="button">' + esc(actionLabel || 'Desfazer') + '</button>' : '');
    document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.remove(); }, 7000);
    if (undoFn) el.querySelector('button').addEventListener('click', function () {
      el.remove();
      undoFn();
    });
  }

  /* ---------- prévia: adicionar ao Estoque ---------- */
  function openEstoquePreview(listItems, opts) {
    opts = opts || {};
    if (isGuest()) {
      toast('No modo convidado o Estoque da casa não é alterado.');
      return;
    }
    var data = estoqueData();
    if (!data) {
      toast('Estoque ainda não foi aberto neste aparelho. Abra o Estoque uma vez e tente de novo.');
      return;
    }
    var locations = stockLocations(data);
    var rows = listItems.map(function (item, idx) {
      var f = item.fields || {};
      var qty = Number(f.qty) || 1;
      var unit = String(f.unit || 'un');
      var match = findStockMatch(data, item.title, unit,
        item.links && item.links.estoqueId);
      return { item: item, idx: idx, qty: qty, unit: unit, match: match };
    });
    function matchText(row, name, unit) {
      var match = findStockMatch(estoqueData(), name, unit,
        row.item.links && row.item.links.estoqueId);
      if (!match) return 'Novo no Estoque.';
      var reserve = typeof match.reserveQty === 'number'
        ? ' · reserva ' + match.reserveQty + ' · em uso ' +
          Math.max(0, (Number(match.qty) || 0) - match.reserveQty)
        : ' · reserva não definida (entra no total)';
      return 'Já existe no Estoque: <b>' + esc(match.name) + '</b> (tem ' +
        esc(match.qty) + ' ' + esc(match.unit || 'un') + reserve +
        ') — vai somar, sem duplicar.';
    }
    var overlay = openSheet(
      '<h3>Adicionar ao Estoque</h3>' +
      '<p class="sub">Confira antes de salvar. A lista guarda a intenção; ' +
      'o Estoque guarda o que tem. Item igual soma no existente.</p>' +
      rows.map(function (row) {
        return '<div class="ll-entry" data-ll-entry="' + row.idx + '">' +
          '<label class="ll-entry-head"><input type="checkbox" data-ll-include checked> ' +
          esc(row.item.title) + '</label>' +
          '<p class="ll-match" data-ll-match>' + matchText(row, row.item.title, row.unit) + '</p>' +
          '<label class="ll-field">Nome no Estoque<input data-ll-name value="' +
          esc(row.match ? row.match.name : row.item.title) + '"></label>' +
          '<div class="ll-grid3">' +
          '<label class="ll-field">Quantidade<input data-ll-qty type="number" min="0" step="any" inputmode="decimal" value="' + row.qty + '"></label>' +
          '<label class="ll-field">Unidade<input data-ll-unit value="' + esc(row.unit) + '"></label>' +
          '<label class="ll-field">Destino<select data-ll-dest>' +
          '<option value="reserva">Reserva</option><option value="uso">Em uso</option></select></label></div>' +
          '<label class="ll-field">Local<select data-ll-location>' +
          '<option value="">Sem local definido</option>' +
          locations.map(function (loc) {
            return '<option' + (row.match && row.match.location === loc ? ' selected' : '') +
              '>' + esc(loc) + '</option>';
          }).join('') + '</select></label></div>';
      }).join('') +
      '<div class="ll-actions">' +
      '<button type="button" class="ll-btn primary" data-ll="confirm">Confirmar e adicionar</button>' +
      '<button type="button" class="ll-btn ghost" data-ll="cancel">Agora não</button></div>');
    overlay.addEventListener('input', function (e) {
      var entry = e.target.closest('[data-ll-entry]');
      if (!entry) return;
      var row = rows[Number(entry.dataset.llEntry)];
      var name = entry.querySelector('[data-ll-name]').value;
      var unit = entry.querySelector('[data-ll-unit]').value;
      entry.querySelector('[data-ll-match]').innerHTML = matchText(row, name, unit);
    });
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ll]');
      if (!btn) return;
      if (btn.dataset.ll === 'cancel') { closeSheet(); return; }
      var fresh = estoqueData();
      var entries = [];
      rows.forEach(function (row) {
        var entry = overlay.querySelector('[data-ll-entry="' + row.idx + '"]');
        if (!entry.querySelector('[data-ll-include]').checked) return;
        var name = entry.querySelector('[data-ll-name]').value.trim() || row.item.title;
        var qty = parseNum(entry.querySelector('[data-ll-qty]').value);
        if (!(qty > 0)) return;
        var unit = entry.querySelector('[data-ll-unit]').value.trim() || 'un';
        var match = findStockMatch(fresh, name, unit,
          row.item.links && row.item.links.estoqueId);
        entries.push({
          listItemId: row.item.id,
          stockId: match ? match.id : uid('item'),
          isNew: !match, name: name, qty: qty, unit: unit,
          location: entry.querySelector('[data-ll-location]').value,
          dest: entry.querySelector('[data-ll-dest]').value,
          price: Number(row.item.fields && row.item.fields.price) || 0,
          store: String((row.item.fields && row.item.fields.store) || ''),
          listName: opts.listName || ''
        });
      });
      if (!entries.length) { toast('Nada selecionado para adicionar.'); return; }
      btn.disabled = true;
      addEntriesToEstoque(entries).then(function () {
        closeSheet();
        toast(entries.length + (entries.length === 1
          ? ' item adicionado ao Estoque ✓' : ' itens adicionados ao Estoque ✓'),
          function () {
            undoEntriesToEstoque(entries).then(function () {
              toast('Entrada no Estoque desfeita.');
              if (opts.onDone) opts.onDone('undo');
            });
          });
        if (opts.onDone) opts.onDone('added', entries);
      });
    });
  }

  /* ---------- prévia: compromisso previsto nas Finanças ---------- */
  function openFinancePreview(list, items, opts) {
    opts = opts || {};
    if (isGuest()) {
      toast('No modo convidado as Finanças da casa não são alteradas.');
      return;
    }
    if (!financasData()) {
      toast('Finanças ainda não foram abertas neste aparelho. Abra as Finanças uma vez e tente de novo.');
      return;
    }
    var pending = items.filter(function (i) { return i && !i.deleted && !i.done; });
    var total = pending.reduce(function (s, i) { return s + itemTotal(i); }, 0);
    var existing = activeCommitmentForList(list.id);
    var defaultDue = new Date(); defaultDue.setDate(defaultDue.getDate() + 7);
    var p = function (n) { return String(n).padStart(2, '0'); };
    var dueIso = defaultDue.getFullYear() + '-' + p(defaultDue.getMonth() + 1) +
      '-' + p(defaultDue.getDate());
    var overlay = openSheet(
      '<h3>Registrar como compromisso previsto</h3>' +
      '<p class="sub">A lista <b>' + esc(list.name) + '</b> tem ' + pending.length +
      ' item(ns) pendente(s). Isso entra nas Finanças como compromisso ' +
      'previsto no ciclo do vencimento — nunca como gasto já feito e ' +
      'sem dupla contagem: ao comprar, marque como pago ou cancele.</p>' +
      (existing
        ? '<div class="ll-note warn">Já existe um compromisso previsto desta lista: <b>' +
          esc(money(existing.installments.total)) + '</b> para ' +
          esc(fmtDate(existing.installments.firstDue)) +
          '. Para não duplicar, o registro novo fica bloqueado — ' +
          'marque abaixo só se for outra compra.</div>' +
          '<label class="ll-field"><input type="checkbox" id="llAnother" ' +
          'style="width:22px;height:22px;vertical-align:-6px;margin-right:8px">' +
          'É outra compra, registrar mesmo assim</label>'
        : '') +
      '<div class="ll-grid">' +
      '<label class="ll-field">Total estimado (R$)<input id="llTotal" type="number" min="0" step="0.01" inputmode="decimal" value="' +
      (Math.round(total * 100) / 100) + '"></label>' +
      '<label class="ll-field">Previsão de compra<input id="llDue" type="date" value="' + dueIso + '"></label></div>' +
      '<label class="ll-field">Loja / descrição<input id="llStore" value="' +
      esc(list.name) + '"></label>' +
      '<div class="ll-actions">' +
      '<button type="button" class="ll-btn primary" data-ll="confirm"' +
      (existing ? ' disabled' : '') + '>Confirmar compromisso</button>' +
      '<a class="ll-btn" href="' + basePath() + 'financas/">Abrir Finanças</a>' +
      '<button type="button" class="ll-btn ghost" data-ll="cancel">Agora não</button></div>');
    var another = overlay.querySelector('#llAnother');
    if (another) another.addEventListener('change', function () {
      overlay.querySelector('[data-ll="confirm"]').disabled = !another.checked;
    });
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ll]');
      if (!btn || btn.disabled) return;
      if (btn.dataset.ll === 'cancel') { closeSheet(); return; }
      var totalValue = parseNum(overlay.querySelector('#llTotal').value);
      var due = overlay.querySelector('#llDue').value;
      if (!(totalValue > 0) || !due) {
        toast('Confira o total e a data prevista.');
        return;
      }
      btn.disabled = true;
      registerFinanceCommitment({
        listId: list.id, listName: list.name, total: totalValue, due: due,
        store: overlay.querySelector('#llStore').value.trim(),
        itemIds: pending.map(function (i) { return i.id; }),
        items: pending.map(function (i) {
          return { name: i.title, qty: Number(i.fields && i.fields.qty) || 1,
                   price: Number(i.fields && i.fields.price) || 0 };
        })
      }).then(function (note) {
        closeSheet();
        toast('Compromisso previsto de ' + money(totalValue) + ' para ' +
          fmtDate(due) + ' ✓', function () {
            undoFinanceCommitment(note.id).then(function () {
              toast('Compromisso previsto cancelado.');
              if (opts.onDone) opts.onDone('undo');
            });
          });
        if (opts.onDone) opts.onDone('registered', note);
      });
    });
  }

  /* ---------- ligar prestador ---------- */
  function openProviderPicker(item, opts) {
    opts = opts || {};
    var all = providers();
    var currentId = item.links && item.links.prestadorId;
    var overlay = openSheet(
      '<h3>Ligar a um prestador</h3>' +
      '<p class="sub">Escolha quem faz <b>' + esc(item.title) + '</b>. ' +
      'Só a ligação é criada; o cadastro continua em Prestadores de Serviço.</p>' +
      '<label class="ll-field">Buscar prestador<input id="llSearch" placeholder="Nome ou especialidade…"></label>' +
      '<div class="ll-list" id="llProviderList"></div>' +
      '<div class="ll-actions">' +
      '<a class="ll-btn" href="' + basePath() + 'prestadores/">Abrir Prestadores</a>' +
      '<button type="button" class="ll-btn ghost" data-ll="cancel">Cancelar</button></div>');
    var listEl = overlay.querySelector('#llProviderList');
    function render(q) {
      var nq = norm(q);
      /* “Nunca mais chamar” fica fora das sugestões: só aparece se a
         pessoa buscar pelo nome, e sempre com o aviso e o motivo. */
      var found = all.filter(function (prov) {
        var hay = norm(prov.name + ' ' + (prov.specialties || []).join(' '));
        if (prov.status === 'nunca-mais')
          return !!nq && norm(prov.name).indexOf(nq) >= 0;
        return !nq || hay.indexOf(nq) >= 0;
      }).sort(function (a, b) {
        return (b.favorite - a.favorite) ||
          String(a.name).localeCompare(String(b.name), 'pt-BR');
      }).slice(0, 30);
      listEl.innerHTML = found.length ? found.map(function (prov) {
        var never = prov.status === 'nunca-mais';
        var already = String(prov.id) === String(currentId);
        return '<div class="ll-row"><span><b>' + esc(prov.name) + '</b><span>' +
          esc([(prov.specialties || []).join(', '), providerStatusLabel(prov)]
            .filter(Boolean).join(' · ')) +
          (never && prov.neverReason ? '<br>Motivo: ' + esc(prov.neverReason) : '') +
          '</span></span>' +
          '<button type="button" class="ll-btn' + (already ? '' : ' primary') +
          '" data-provider="' + esc(prov.id) + '"' + (already ? ' disabled' : '') + '>' +
          (already ? 'Ligado' : never ? 'Ligar mesmo assim' : 'Ligar') + '</button></div>';
      }).join('')
      : '<p class="sub">Nenhum prestador encontrado neste aparelho. ' +
        'Cadastre em Prestadores de Serviço e volte aqui.</p>';
    }
    render('');
    overlay.querySelector('#llSearch').addEventListener('input', function (e) {
      render(e.target.value);
    });
    overlay.addEventListener('click', function (e) {
      if (e.target.closest('[data-ll="cancel"]')) { closeSheet(); return; }
      var btn = e.target.closest('[data-provider]');
      if (!btn || btn.disabled) return;
      var prov = providerById(btn.dataset.provider);
      if (!prov) return;
      var previous = currentId || '';
      setItemLink(item.id, 'prestadorId', String(prov.id),
        'Ligado ao prestador ' + prov.name);
      closeSheet();
      toast('Ligado a ' + prov.name + ' 🔧', function () {
        setItemLink(item.id, 'prestadorId', previous, 'Ligação com prestador desfeita');
        if (opts.onDone) opts.onDone('undo');
      });
      if (opts.onDone) opts.onDone('linked', prov);
    });
  }

  /* ---------- ligar documento ---------- */
  function openDocumentPicker(item, opts) {
    opts = opts || {};
    var record = listRecord(item, opts.listName);
    var equivalent = equivalentDocument(item);
    var overlay = openSheet(
      '<h3>Documento deste item</h3>' +
      '<p class="sub">Manual, garantia ou nota de <b>' + esc(item.title) +
      '</b> ficam em Documentos, ligados a este item dos dois lados.</p>' +
      (equivalent
        ? '<div class="ll-note">Já existe uma ficha parecida: <b>' +
          esc(equivalent.name) + '</b>. Ligar a ela evita duplicar.</div>' +
          '<div class="ll-actions" style="margin-bottom:12px">' +
          '<button type="button" class="ll-btn primary" data-ll="link-equivalent">Ligar à ficha existente</button></div>'
        : '') +
      '<div class="ll-actions">' +
      '<button type="button" class="ll-btn' + (equivalent ? '' : ' primary') +
      '" data-ll="link-existing">Ligar a uma ficha</button>' +
      '<button type="button" class="ll-btn" data-ll="create">Criar ficha nova</button>' +
      '<button type="button" class="ll-btn ghost" data-ll="cancel">Cancelar</button></div>');
    function done(doc, how) {
      if (!doc) return;
      var previous = (item.links && item.links.documentoId) || '';
      setItemLink(item.id, 'documentoId', String(doc.id),
        (how === 'created' ? 'Ficha criada em Documentos: ' : 'Ligado à ficha ') + doc.name);
      toast('Ficha “' + doc.name + '” ligada 📄', function () {
        if (window.EMOHOUSE_DOC_LINKS) {
          var rel = EMOHOUSE_DOC_LINKS.activeRelations(doc).filter(function (r) {
            return r.area === 'listas' && String(r.recordId) === String(item.id);
          })[0];
          if (rel) EMOHOUSE_DOC_LINKS.unlinkDocument(doc.id, rel.id);
        }
        setItemLink(item.id, 'documentoId', previous, 'Ligação com documento desfeita');
        if (opts.onDone) opts.onDone('undo');
      });
      if (opts.onDone) opts.onDone(how, doc);
    }
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ll]');
      if (!btn) return;
      var action = btn.dataset.ll;
      if (action === 'cancel') { closeSheet(); return; }
      if (!window.EMOHOUSE_DOC_LINKS) {
        toast('Documentos não carregou nesta tela. Abra Documentos uma vez e tente de novo.');
        return;
      }
      if (action === 'link-equivalent' && equivalent) {
        var doc = EMOHOUSE_DOC_LINKS.linkDocument(equivalent.id, record);
        closeSheet(); done(doc, 'linked');
      } else if (action === 'link-existing') {
        EMOHOUSE_DOC_LINKS.openLinkExisting(record, { onDone: done });
      } else if (action === 'create') {
        EMOHOUSE_DOC_LINKS.openCreate(record, { onDone: done });
      }
    });
  }

  /* ---------- prévia: Estoque → lista de mantimentos ---------- */
  function openEstoqueToListas(stockItems, opts) {
    opts = opts || {};
    var lists = mantimentosLists();
    var rows = stockItems.map(function (s, idx) {
      return { stock: s, idx: idx, duplicate: pendingDuplicateForStock(s.id, s.name) };
    });
    var overlay = openSheet(
      '<h3>Mandar para as Listas</h3>' +
      '<p class="sub">Confira antes de salvar. Vira item pendente numa ' +
      'lista de mantimentos/compras, ligado ao produto do Estoque.</p>' +
      '<label class="ll-field">Lista de destino<select id="llTarget">' +
      lists.map(function (l) {
        return '<option value="' + esc(l.id) + '">' +
          esc((l.icon || '🧺') + ' ' + l.name) + '</option>';
      }).join('') +
      '<option value="">+ Nova lista “Mantimentos”</option></select></label>' +
      rows.map(function (row) {
        var s = row.stock;
        return '<div class="ll-entry" data-ll-entry="' + row.idx + '">' +
          '<label class="ll-entry-head"><input type="checkbox" data-ll-include' +
          (row.duplicate ? '' : ' checked') + '> ' + esc(s.name) + '</label>' +
          '<p class="ll-match">' +
          (row.duplicate
            ? 'Já está pendente nas Listas (“' + esc(row.duplicate.title) +
              '”) — desmarcado para não duplicar.'
            : 'No Estoque: ' + esc(s.qty) + ' ' + esc(s.unit || 'un') +
              (s.location ? ' · ' + esc(s.location) : '')) + '</p>' +
          '<div class="ll-grid">' +
          '<label class="ll-field">Quantidade a comprar<input data-ll-qty type="number" min="0" step="any" inputmode="decimal" value="1"></label>' +
          '<label class="ll-field">Unidade<input data-ll-unit value="' +
          esc(s.unit || 'un') + '"></label></div></div>';
      }).join('') +
      '<div class="ll-actions">' +
      '<button type="button" class="ll-btn primary" data-ll="confirm">Confirmar e mandar</button>' +
      '<button type="button" class="ll-btn ghost" data-ll="cancel">Agora não</button></div>');
    overlay.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ll]');
      if (!btn) return;
      if (btn.dataset.ll === 'cancel') { closeSheet(); return; }
      var chosen = [];
      rows.forEach(function (row) {
        var entry = overlay.querySelector('[data-ll-entry="' + row.idx + '"]');
        if (!entry.querySelector('[data-ll-include]').checked) return;
        var qty = parseNum(entry.querySelector('[data-ll-qty]').value);
        if (!(qty > 0)) return;
        chosen.push({ stockId: row.stock.id, name: row.stock.name, qty: qty,
          unit: entry.querySelector('[data-ll-unit]').value.trim() || 'un',
          price: Number(row.stock.price) || 0,
          store: row.stock.establishment || '',
          note: row.stock.location ? 'Local: ' + row.stock.location : '' });
      });
      if (!chosen.length) { toast('Nada selecionado para mandar.'); return; }
      var targetId = overlay.querySelector('#llTarget').value;
      var createdIds = addStockItemsToList(chosen,
        { listId: targetId, newListName: 'Mantimentos' });
      closeSheet();
      toast(chosen.length + (chosen.length === 1
        ? ' item pendente nas Listas 📋' : ' itens pendentes nas Listas 📋'),
        function () {
          undoStockItemsToList(createdIds);
          toast('Envio para as Listas desfeito.');
          if (opts.onDone) opts.onDone('undo');
        });
      if (opts.onDone) opts.onDone('added', createdIds);
    });
  }

  /* ---------- seção de ligações no detalhe do item (Listas) ---------- */
  function itemLinksHtml(item, list) {
    injectStyles();
    var links = item.links || {};
    var shopping = list && isShoppingList(listasState(), list);
    var servicos = list && templateIdOf(listasState(), list) === 'servicos';
    var rows = [];
    var prov = links.prestadorId ? providerById(links.prestadorId) : null;
    var doc = links.documentoId ? documentById(links.documentoId) : null;
    if (links.estoqueId && !isGuest()) {
      var data = estoqueData();
      var stock = data && data.items.filter(function (i) {
        return String(i.id) === String(links.estoqueId);
      })[0];
      rows.push('<div class="ll-row"><span><b>🧺 Estoque</b><span>' +
        (stock ? esc(stock.name) + ' · tem ' + esc(stock.qty) + ' ' +
          esc(stock.unit || 'un') : 'Ligado ao Estoque') +
        '</span></span><a class="ll-btn" href="' + basePath() + 'estoque/">Abrir</a></div>');
    }
    if (links.financaId && !isGuest())
      rows.push('<div class="ll-row"><span><b>💰 Finanças</b><span>' +
        'Compromisso previsto registrado</span></span>' +
        '<a class="ll-btn" href="' + basePath() + 'financas/">Abrir</a></div>');
    if (prov)
      rows.push('<div class="ll-row"><span><b>🔧 ' + esc(prov.name) + '</b><span>' +
        esc([(prov.specialties || []).join(', '), providerStatusLabel(prov)]
          .filter(Boolean).join(' · ')) +
        (prov.status === 'nunca-mais' && prov.neverReason
          ? '<br>Motivo: ' + esc(prov.neverReason) : '') +
        '</span></span><span class="ll-actions">' +
        '<a class="ll-btn" href="' + basePath() + 'prestadores/?prestador=' +
        encodeURIComponent(prov.id) + '">Abrir</a>' +
        '<button type="button" class="ll-btn ghost" data-ll-act="unlink-provider" data-id="' +
        esc(item.id) + '">Desligar</button></span></div>');
    if (doc)
      rows.push('<div class="ll-row"><span><b>📄 ' + esc(doc.name) + '</b><span>' +
        'Ficha em Documentos</span></span><span class="ll-actions">' +
        '<a class="ll-btn" href="' + basePath() + 'documentos/?doc=' +
        encodeURIComponent(doc.id) + '">Abrir ficha</a>' +
        '<button type="button" class="ll-btn ghost" data-ll-act="unlink-document" data-id="' +
        esc(item.id) + '">Desligar</button></span></div>');
    if (item.fields && item.fields.due)
      rows.push('<div class="ll-row"><span><b>⏰ Lembrete</b><span>' +
        esc(fmtDate(item.fields.due)) +
        (item.fields.repeat && item.fields.repeat !== 'Não repete'
          ? ' · ' + esc(item.fields.repeat.toLowerCase()) : '') +
        ' — aparece no Cronograma</span></span>' +
        '<a class="ll-btn" href="' + basePath() + 'cronograma/">Abrir</a></div>');
    var actions = [];
    if (shopping && !isGuest())
      actions.push('<button type="button" class="ll-btn primary" data-ll-act="to-estoque" data-id="' +
        esc(item.id) + '">🧺 Adicionar ao Estoque</button>');
    if (servicos || prov)
      actions.push('<button type="button" class="ll-btn" data-ll-act="link-provider" data-id="' +
        esc(item.id) + '">🔧 ' + (prov ? 'Trocar prestador' : 'Ligar a um prestador') + '</button>');
    actions.push('<button type="button" class="ll-btn" data-ll-act="link-document" data-id="' +
      esc(item.id) + '">📄 ' + (doc ? 'Trocar documento' : 'Documento (manual/garantia/nota)') + '</button>');
    if (!servicos && !prov)
      actions.push('<button type="button" class="ll-btn ghost" data-ll-act="link-provider" data-id="' +
        esc(item.id) + '">🔧 Prestador</button>');
    return '<div class="ll-box" data-ll-item-box="' + esc(item.id) + '">' +
      '<h4>Ligações</h4>' +
      '<p>Sem duplicar cadastro: cada área guarda o que é dela.</p>' +
      (rows.length ? '<div class="ll-list">' + rows.join('') + '</div>' : '') +
      '<div class="ll-actions">' + actions.join('') + '</div>' +
      (isGuest()
        ? '<p style="margin-top:8px">Modo convidado: Estoque e Finanças da casa não são vistos nem alterados.</p>'
        : '') +
      '</div>';
  }
  function freshItem(itemId) {
    var st = listasState();
    var item = (st.items || []).filter(function (i) {
      return i && !i.deleted && i.id === itemId;
    })[0];
    return { st: st, item: item, list: item ? listOf(st, item) : null };
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-ll-act]');
    if (!btn) return;
    var act = btn.dataset.llAct;
    var found = freshItem(btn.dataset.id);
    if (!found.item) return;
    var item = found.item, list = found.list;
    if (act === 'to-estoque')
      openEstoquePreview([item], { listName: list ? list.name : '' });
    else if (act === 'link-provider') openProviderPicker(item);
    else if (act === 'link-document')
      openDocumentPicker(item, { listName: list ? list.name : '' });
    else if (act === 'unlink-provider') {
      var previousProv = item.links.prestadorId;
      var provName = (providerById(previousProv) || {}).name || 'prestador';
      setItemLink(item.id, 'prestadorId', '', 'Ligação com ' + provName + ' removida');
      toast('Ligação com ' + provName + ' removida.', function () {
        setItemLink(item.id, 'prestadorId', previousProv, 'Ligação restaurada');
      });
    } else if (act === 'unlink-document') {
      var previousDoc = item.links.documentoId;
      var docName = (documentById(previousDoc) || {}).name || 'documento';
      var relationId = '';
      if (window.EMOHOUSE_DOC_LINKS) {
        var doc = documentById(previousDoc);
        var rel = doc && EMOHOUSE_DOC_LINKS.activeRelations(doc).filter(function (r) {
          return r.area === 'listas' && String(r.recordId) === String(item.id);
        })[0];
        if (rel) {
          relationId = rel.id;
          EMOHOUSE_DOC_LINKS.unlinkDocument(doc.id, rel.id);
        }
      }
      setItemLink(item.id, 'documentoId', '', 'Ligação com a ficha removida');
      toast('Ligação com “' + docName + '” removida.', function () {
        if (window.EMOHOUSE_DOC_LINKS && relationId)
          EMOHOUSE_DOC_LINKS.relinkDocument(previousDoc, relationId);
        setItemLink(item.id, 'documentoId', previousDoc, 'Ligação restaurada');
      });
    }
  }, true); // captura: folhas das áreas usam stopPropagation no cartão

  /* ---------- seções automáticas nas outras áreas ---------- */
  function prestadorSectionHtml(providerId) {
    var linked = linkedItemsForProvider(providerId);
    if (!linked.length) return '';
    return '<div class="ll-box"><h4>Itens de lista ligados</h4>' +
      '<p>Serviços e configurações das Listas ligados a este prestador.</p>' +
      '<div class="ll-list">' + linked.map(function (entry) {
        return '<div class="ll-row"><span><b>' + esc(entry.item.title) + '</b><span>' +
          esc(entry.listIcon + ' ' + entry.listName) +
          (entry.item.done ? ' · feito' : ' · pendente') + '</span></span>' +
          '<a class="ll-btn" href="' + basePath() + 'listas/?item=' +
          encodeURIComponent(entry.item.id) + '">Abrir item</a></div>';
      }).join('') + '</div></div>';
  }
  function financasSectionHtml() {
    if (isGuest()) return '';
    var sum = summary();
    if (!sum.shoppingLists.length) return '';
    return '<div class="ll-box" data-ll-financas-box><h4>🧾 Listas de compras pendentes</h4>' +
      '<p>Total estimado: <b>' + esc(money(sum.shoppingTotal)) + '</b> em ' +
      sum.shoppingLists.length + ' lista(s). É estimativa das Listas — ' +
      'só vira compromisso com a sua confirmação.</p>' +
      '<div class="ll-list">' + sum.shoppingLists.map(function (l) {
        var existing = activeCommitmentForList(l.id);
        return '<div class="ll-row"><span><b>' + esc(l.icon + ' ' + l.name) + '</b><span>' +
          l.pending + ' pendente(s) · ' + esc(money(l.total)) +
          (existing ? ' · compromisso previsto para ' +
            esc(fmtDate(existing.installments.firstDue)) : '') +
          '</span></span><span class="ll-actions">' +
          '<a class="ll-btn" href="' + basePath() + 'listas/?lista=' +
          encodeURIComponent(l.id) + '">Abrir lista</a>' +
          (existing ? '' : '<button type="button" class="ll-btn primary" ' +
            'data-ll-finance-list="' + esc(l.id) + '">Registrar compromisso</button>') +
          '</span></div>';
      }).join('') + '</div></div>';
  }
  function cronogramaSectionHtml() {
    var rems = reminders().slice(0, 12);
    if (!rems.length) return '';
    var today = todayIso();
    var quiet = today < QUIET_UNTIL;
    return '<div class="ll-box" data-ll-cronograma-box><h4>⏰ Lembretes das Listas</h4>' +
      '<p>Moram nas Listas e aparecem aqui ligados. Concluir ou adiar ' +
      'aqui reflete lá (repetição preservada).</p>' +
      '<div class="ll-list">' + rems.map(function (r) {
        var overdue = !quiet && r.due.slice(0, 10) < today;
        var dueToday = !quiet && r.due.slice(0, 10) === today;
        return '<div class="ll-row"><span><b>' + esc(r.item.title) + '</b><span>' +
          esc(fmtDate(r.due)) +
          (r.repeat && r.repeat !== 'Não repete' ? ' · ' + esc(r.repeat.toLowerCase()) : '') +
          ' · ' + esc(r.listName) +
          (overdue ? ' · atrasado' : dueToday ? ' · hoje' : '') +
          '</span></span><span class="ll-actions">' +
          '<button type="button" class="ll-btn primary" data-ll-reminder-done="' +
          esc(r.item.id) + '">✓ Feito</button>' +
          '<button type="button" class="ll-btn" data-ll-reminder-snooze="' +
          esc(r.item.id) + '">Adiar 1 dia</button>' +
          '<a class="ll-btn ghost" href="' + basePath() + 'listas/?item=' +
          encodeURIComponent(r.item.id) + '">Abrir</a></span></div>';
      }).join('') + '</div></div>';
  }
  function refreshSections() {
    injectStyles();
    document.querySelectorAll('[data-list-links]').forEach(function (ph) {
      var kind = ph.dataset.listLinks;
      if (kind === 'prestador') ph.innerHTML = prestadorSectionHtml(ph.dataset.recordId);
      else if (kind === 'financas') ph.innerHTML = financasSectionHtml();
      else if (kind === 'cronograma') ph.innerHTML = cronogramaSectionHtml();
    });
  }
  document.addEventListener('click', function (e) {
    var financeBtn = e.target.closest('[data-ll-finance-list]');
    if (financeBtn) {
      var st = listasState();
      var list = (st.lists || []).filter(function (l) {
        return l && l.id === financeBtn.dataset.llFinanceList;
      })[0];
      if (list) openFinancePreview(list, (st.items || []).filter(function (i) {
        return i && i.listId === list.id;
      }), { onDone: refreshSections });
      return;
    }
    var doneBtn = e.target.closest('[data-ll-reminder-done]');
    if (doneBtn) {
      toast(completeReminder(doneBtn.dataset.llReminderDone));
      refreshSections();
      return;
    }
    var snoozeBtn = e.target.closest('[data-ll-reminder-snooze]');
    if (snoozeBtn) {
      toast(snoozeReminder(snoozeBtn.dataset.llReminderSnooze, 1));
      refreshSections();
    }
  }, true);
  var observer = null;
  function watchPlaceholders() {
    refreshSections();
    if (observer || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      var needs = mutations.some(function (m) {
        return Array.prototype.some.call(m.addedNodes || [], function (n) {
          return n.nodeType === 1 && (n.matches && n.matches('[data-list-links]') ||
            n.querySelector && n.querySelector('[data-list-links]'));
        });
      });
      if (needs) refreshSections();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', watchPlaceholders);
  else watchPlaceholders();
  window.addEventListener('emohouse-listas-changed', refreshSections);

  window.EMOHOUSE_LIST_LINKS = {
    QUIET_UNTIL: QUIET_UNTIL, isGuest: isGuest,
    listasState: listasState, summary: summary, summaryRemote: summaryRemote,
    isShoppingList: isShoppingList, templateIdOf: templateIdOf,
    openEstoquePreview: openEstoquePreview,
    openFinancePreview: openFinancePreview,
    openProviderPicker: openProviderPicker,
    openDocumentPicker: openDocumentPicker,
    openEstoqueToListas: openEstoqueToListas,
    itemLinksHtml: itemLinksHtml, refreshSections: refreshSections,
    reminders: reminders, completeReminder: completeReminder,
    snoozeReminder: snoozeReminder,
    providers: providers, providerById: providerById,
    linkedItemsForProvider: linkedItemsForProvider,
    activeCommitmentForList: activeCommitmentForList,
    findStockMatch: findStockMatch, estoqueData: estoqueData,
    toast: toast, esc: esc, norm: norm, money: money, fmtDate: fmtDate
  };
})();
