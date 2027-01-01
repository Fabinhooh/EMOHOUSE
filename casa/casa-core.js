/* EMOHOUSE — Casa (Hoje na casa): lógica pura, sem DOM e sem rede.
   Usada pela tela (casa/index.html) e pelos testes em Node
   (casa/testes-casa.cjs). Lê os estados das áreas do jeito que elas já
   gravam nas gavetas *_state / caches locais — nada aqui inventa dado,
   apaga registro alheio ou guarda segredo: relatório e exportação
   passam por uma limpeza de tokens/senhas/webhooks/fotos embutidas. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CasaCore = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* ---------- utilidades ---------- */
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function s(v, max) {
    if (v == null) return '';
    var t = typeof v === 'string' ? v : String(v);
    return max ? t.slice(0, max) : t;
  }
  function num(v) {
    if (v === '' || v == null) return '';
    var n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    return isFinite(n) ? n : '';
  }
  function isoOk(v) { return /^\d{4}-\d{2}-\d{2}$/.test(s(v)); }
  function isoOf(v) {
    var t = s(v);
    if (isoOk(t)) return t;
    var m = t.match(/^(\d{4}-\d{2}-\d{2})[T ]/);
    if (m) return m[1];
    var n = Number(v);
    if (n > 0) {
      var d = new Date(n);
      if (!isNaN(d)) return toIso(d);
    }
    return '';
  }
  function toIso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }
  function parseIso(iso) {
    var p = s(iso).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1, 12);
  }
  function addDays(iso, days) {
    var d = parseIso(iso); d.setDate(d.getDate() + days); return toIso(d);
  }
  function addMonths(iso, months) {
    var d = parseIso(iso), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + months);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last)); return toIso(d);
  }
  function diffDays(fromIso, toIsoStr) {
    return Math.round((parseIso(toIsoStr) - parseIso(fromIso)) / 86400000);
  }
  function normText(v) {
    return s(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }
  function simNao(v) { return v ? 'Sim' : 'Não'; }
  function joinList(v) {
    return arr(v).map(function (x) { return s(x).trim(); }).filter(Boolean).join(', ');
  }
  function moneyLabel(v) {
    var n = num(v);
    return n === '' ? '' : 'R$ ' + n.toFixed(2).replace('.', ',');
  }
  function dateLabel(iso) {
    if (!isoOk(iso)) return '';
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  /* Segredos nunca saem em relatório/exportação: chaves conhecidas são
     removidas e texto com cara de token/webhook é mascarado. A chave
     NFC-e de 44 dígitos é dado do cupom (não é segredo) e fica. */
  var SECRET_KEY = /(access_?token|refresh_?token|password|senha|secret|webhook|gh_?token|pin_?hash|salt|authorization|api_?key|publishable|private_?key)/i;
  function redactText(t) {
    t = s(t);
    if (/^data:(image|application)\//i.test(t)) return '[arquivo/foto não incluído no relatório]';
    return t
      .replace(/https?:\/\/[^\s"']*(webhook|token=|api[_-]?key=|secret=)[^\s"']*/gi, '[link sigiloso removido]')
      .replace(/\b(sb_publishable_|sb_secret_|eyJ)[A-Za-z0-9._-]{12,}/g, '[segredo removido]');
  }
  function scrubSecrets(value, depth) {
    depth = depth || 0;
    if (depth > 12) return null;
    if (typeof value === 'string') return redactText(value);
    if (Array.isArray(value)) return value.map(function (v) { return scrubSecrets(v, depth + 1); });
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (k) {
        if (SECRET_KEY.test(k)) return;
        if (/^(photo|photos|photoData|avatar_data|avatarData)$/i.test(k)) {
          var v = value[k];
          var has = Array.isArray(v) ? v.length : !!v;
          if (has) out[k] = '[foto não incluída]';
          return;
        }
        out[k] = scrubSecrets(value[k], depth + 1);
      });
      return out;
    }
    return value;
  }

  /* ---------- áreas ---------- */
  var AREAS = [
    { id: 'estoque', label: 'Estoque', path: '../estoque/', icon: '🧺' },
    { id: 'financas', label: 'Finanças', path: '../financas/', icon: '💰' },
    { id: 'documentos', label: 'Documentos', path: '../documentos/', icon: '🗂️' },
    { id: 'prestadores', label: 'Prestadores de Serviço', path: '../prestadores/', icon: '🔧' },
    { id: 'listas', label: 'Listas', path: '../listas/', icon: '📋' },
    { id: 'manutencao', label: 'Manutenção da casa', path: '../saude-casa/', icon: '🏠' },
    { id: 'saude', label: 'Saúde', path: '../saude/', icon: '🩺' },
    { id: 'cronograma', label: 'Cronograma do Fábio', path: '../cronograma/', icon: '🗓️' },
    { id: 'cabelo', label: 'Cabelo da Bruna', path: '../cabelo/', icon: '💇' },
    { id: 'casa', label: 'Casa', path: './', icon: '🌅' }
  ];
  var AREA_BY_ID = {};
  AREAS.forEach(function (a) { AREA_BY_ID[a.id] = a; });

  function rec(id, date, title, subtitle, values) {
    var clean = {};
    Object.keys(values || {}).forEach(function (k) {
      var v = values[k];
      clean[k] = typeof v === 'string' ? redactText(v) : v;
    });
    return {
      id: s(id), date: isoOf(date), title: s(title).trim() || '(sem título)',
      subtitle: s(subtitle).trim(), values: clean
    };
  }
  function live(list) { return arr(list).filter(function (x) { return x && !x.deleted; }); }

  /* Fontes com nome parecido, sem confundir: Manutenção da casa é a
     gaveta home_care_state (cares/equipments/history), aqui em
     src.manutencao; Saúde (pessoas e pets) é a gaveta saude_state
     (profiles/records/leve), aqui em src.saude. Quem ainda passar o
     estado da manutenção em src.saude (formato antigo) continua lido
     pelo formato, sem misturar com os registros de Saúde. */
  function homeCare(src) {
    var m = obj(obj(src).manutencao);
    if (Array.isArray(m.cares) || Array.isArray(m.equipments) ||
        Array.isArray(m.history)) return m;
    var legacy = obj(obj(src).saude);
    if (Array.isArray(legacy.cares) || Array.isArray(legacy.equipments) ||
        Array.isArray(legacy.history)) return legacy;
    return m;
  }
  function saudeData(src) {
    var d = obj(obj(src).saude);
    return (Array.isArray(d.profiles) || Array.isArray(d.records) ||
      Array.isArray(d.leve)) ? d : {};
  }
  var SAUDE_TYPE_LABEL = { consulta: 'Consulta', exame: 'Exame',
    vacina: 'Vacina', remedio: 'Remédio', medida: 'Medida',
    sintoma: 'Sintoma', observacao: 'Observação' };
  function saudeProfileNames(src) {
    var names = {};
    live(saudeData(src).profiles).forEach(function (pr) {
      names[s(pr.id)] = s(pr.name);
    });
    return names;
  }
  function saudeRecordRows(src, types) {
    var names = saudeProfileNames(src);
    return live(saudeData(src).records)
      .filter(function (r) { return types.indexOf(r.type) >= 0; })
      .map(function (r) {
        var profile = names[s(r.profileId)] || '';
        var typeLabel = SAUDE_TYPE_LABEL[r.type] || s(r.type);
        var title = s(r.title).trim() || typeLabel;
        return rec(r.id, r.date || r.nextDate,
          profile ? profile + ' — ' + title : title,
          [typeLabel, dateLabel(isoOf(r.date)),
            r.nextDate ? 'próxima ' + dateLabel(isoOf(r.nextDate)) : '',
            s(r.dose), s(r.schedule)].filter(Boolean).join(' · '),
          { 'Data': isoOf(r.date), 'Perfil': profile, 'Tipo': typeLabel,
            'Título': title, 'Próxima data': isoOf(r.nextDate),
            'Dose': s(r.dose), 'Horário / rotina': s(r.schedule),
            'Peso (kg)': num(r.weightKg), 'Altura (cm)': num(r.heightCm),
            'Documento': s(r.docTitle), 'Link do documento': s(r.docLink),
            'Observações': s(r.notes) });
      });
  }
  var SAUDE_RECORD_COLUMNS = ['Data', 'Perfil', 'Tipo', 'Título',
    'Próxima data', 'Dose', 'Horário / rotina', 'Peso (kg)',
    'Altura (cm)', 'Documento', 'Link do documento', 'Observações'];
  function saudeCategory(id, label, types) {
    return { id: id, area: 'saude', label: label,
      columns: SAUDE_RECORD_COLUMNS.slice(),
      rows: function (src) { return saudeRecordRows(src, types); } };
  }

  /* ---------- catálogo: categorias do relatório + busca ----------
     Cada categoria sabe tirar linhas do estado bruto da área. A mesma
     linha alimenta busca global, prévia do relatório, os cinco formatos
     e (quando faz sentido) a linha do tempo. */
  var CATEGORIES = [
    /* Finanças (finance_state.data: notes/vouchers/fixedExpenses/…) */
    { id: 'financas-lancamentos', area: 'financas', label: 'Lançamentos',
      columns: ['Data', 'Loja / descrição', 'Valor (R$)', 'Forma de pagamento', 'Banco', 'Quem', 'Âmbito', 'Chave NFC-e', 'Observações'],
      rows: function (src) {
        return live(obj(src.financas).notes).map(function (n) {
          return rec(n.id, n.date, n.store || 'Lançamento',
            [dateLabel(isoOf(n.date)), moneyLabel(n.val), n.method].filter(Boolean).join(' · '),
            { 'Data': isoOf(n.date), 'Loja / descrição': s(n.store), 'Valor (R$)': num(n.val),
              'Forma de pagamento': s(n.method), 'Banco': s(n.bank), 'Quem': s(n.user),
              'Âmbito': s(n.scope || 'Casa'),
              'Chave NFC-e': s(n.key).replace(/\D/g, '').slice(0, 44),
              'Observações': s(n.notes) });
        });
      } },
    { id: 'financas-cupons', area: 'financas', label: 'Cupons',
      columns: ['Data', 'Loja', 'Valor (R$)', 'Chave NFC-e', 'Itens no cupom', 'Quem'],
      rows: function (src) {
        return live(obj(src.financas).notes)
          .filter(function (n) { return s(n.key).replace(/\D/g, '').length === 44; })
          .map(function (n) {
            return rec(n.id, n.date, 'Cupom — ' + (n.store || 'loja'),
              [dateLabel(isoOf(n.date)), moneyLabel(n.val)].filter(Boolean).join(' · '),
              { 'Data': isoOf(n.date), 'Loja': s(n.store), 'Valor (R$)': num(n.val),
                'Chave NFC-e': s(n.key).replace(/\D/g, ''),
                'Itens no cupom': arr(n.items).length, 'Quem': s(n.user) });
          });
      } },
    { id: 'financas-vouchers', area: 'financas', label: 'Vouchers',
      columns: ['Loja', 'Valor (R$)', 'Código', 'Gerado em', 'Vence em', 'Usado'],
      rows: function (src) {
        return live(obj(src.financas).vouchers).map(function (v) {
          return rec(v.id, v.dateExp || v.dateGen, 'Voucher — ' + (v.store || 'loja'),
            [moneyLabel(v.val), v.used ? 'usado' : (v.dateExp ? 'vence ' + dateLabel(isoOf(v.dateExp)) : 'sem validade')]
              .filter(Boolean).join(' · '),
            { 'Loja': s(v.store), 'Valor (R$)': num(v.val), 'Código': s(v.code),
              'Gerado em': isoOf(v.dateGen), 'Vence em': isoOf(v.dateExp), 'Usado': simNao(v.used) });
        });
      } },
    { id: 'financas-compromissos', area: 'financas', label: 'Compromissos',
      columns: ['Vencimento', 'Compromisso', 'Valor (R$)', 'Tipo', 'Parcela', 'Pago'],
      rows: function (src) {
        var out = [];
        live(obj(src.financas).notes).forEach(function (n) {
          var inst = obj(n.installments);
          var amounts = arr(inst.amounts), paid = arr(inst.paid);
          if (!amounts.length || !isoOk(inst.firstDue)) return;
          amounts.forEach(function (amount, i) {
            if (inst.cancelledFrom != null && i >= inst.cancelledFrom && paid.indexOf(i) < 0) return;
            var due = addMonths(inst.firstDue, i);
            out.push(rec(s(n.id) + '-' + i, due, n.store || 'Compromisso',
              'vence ' + dateLabel(due) + ' · ' + moneyLabel(amount) +
                (paid.indexOf(i) >= 0 ? ' · pago' : ''),
              { 'Vencimento': due, 'Compromisso': s(n.store), 'Valor (R$)': num(amount),
                'Tipo': s(inst.kind || 'cartao'), 'Parcela': (i + 1) + '/' + amounts.length,
                'Pago': simNao(paid.indexOf(i) >= 0) }));
          });
        });
        live(obj(src.financas).fixedExpenses).forEach(function (f) {
          out.push(rec(f.id, '', f.name || 'Despesa fixa',
            'todo mês, dia ' + (f.day || '?') + ' · ' + moneyLabel(f.val),
            { 'Vencimento': '', 'Compromisso': s(f.name), 'Valor (R$)': num(f.val),
              'Tipo': 'despesa fixa (dia ' + s(f.day) + ')', 'Parcela': '', 'Pago': '' }));
        });
        return out;
      } },
    { id: 'financas-caixinhas', area: 'financas', label: 'Caixinhas / reserva',
      columns: ['Caixinha', 'Meta (R$)', 'Guardado líquido (R$)', 'Movimentos'],
      rows: function (src) {
        return live(obj(src.financas).reserves).map(function (r) {
          var net = arr(r.entries).reduce(function (acc, e) {
            var a = Math.abs(Number(e && e.amount) || 0);
            return acc + (e && e.type === 'retirar' ? -a : a);
          }, 0);
          return rec(r.id, '', r.name || 'Caixinha', moneyLabel(net) + ' guardado',
            { 'Caixinha': s(r.name), 'Meta (R$)': num(r.goal),
              'Guardado líquido (R$)': Math.round(net * 100) / 100,
              'Movimentos': arr(r.entries).length });
        });
      } },

    /* Estoque (house_state.data: items/receipts/movements) */
    { id: 'estoque-itens', area: 'estoque', label: 'Itens',
      columns: ['Item', 'Quantidade', 'Unidade', 'Reserva', 'Categoria', 'Subcategoria', 'Validade', 'Estabelecimento', 'Preço (R$)', 'Local', 'Código de barras', 'Etiquetas'],
      rows: function (src) {
        return live(obj(src.estoque).items).map(function (i) {
          return rec(i.id, i.expiry || i.lastUpdate, i.name || 'Item',
            [s(i.qty) + (i.unit ? ' ' + i.unit : ''), i.cat,
             i.expiry ? 'validade ' + dateLabel(isoOf(i.expiry)) : '']
              .filter(Boolean).join(' · '),
            { 'Item': s(i.name), 'Quantidade': num(i.qty) === '' ? s(i.qty) : num(i.qty),
              'Unidade': s(i.unit), 'Reserva': i.reserveQty == null ? '' : num(i.reserveQty),
              'Categoria': s(i.cat), 'Subcategoria': s(i.subcat),
              'Validade': isoOf(i.expiry), 'Estabelecimento': s(i.establishment),
              'Preço (R$)': num(i.price), 'Local': s(i.location),
              'Código de barras': s(i.barcode), 'Etiquetas': joinList(i.tags) });
        });
      } },
    { id: 'estoque-cupons', area: 'estoque', label: 'Cupons',
      columns: ['Data', 'Estabelecimento', 'Total (R$)', 'Desconto (R$)', 'Chave NFC-e', 'Itens no cupom', 'Observações'],
      rows: function (src) {
        return live(obj(src.estoque).receipts).map(function (r) {
          return rec(r.id, r.date, 'Cupom — ' + (r.establishment || 'mercado'),
            [dateLabel(isoOf(r.date)), moneyLabel(r.total)].filter(Boolean).join(' · '),
            { 'Data': isoOf(r.date), 'Estabelecimento': s(r.establishment),
              'Total (R$)': num(r.total), 'Desconto (R$)': num(r.discount),
              'Chave NFC-e': s(r.accessKey).replace(/\D/g, '').slice(0, 44),
              'Itens no cupom': arr(r.items).length, 'Observações': s(r.notes) });
        });
      } },
    { id: 'estoque-movimentacoes', area: 'estoque', label: 'Movimentações',
      columns: ['Data', 'Tipo', 'Item', 'Quantidade', 'Origem', 'Quem'],
      rows: function (src) {
        return live(obj(src.estoque).movements).map(function (m) {
          return rec(m.id, m.date, (m.itemName || 'Item') + ' — ' + s(m.type),
            dateLabel(isoOf(m.date)),
            { 'Data': isoOf(m.date), 'Tipo': s(m.type), 'Item': s(m.itemName),
              'Quantidade': num(m.qty), 'Origem': s(m.source), 'Quem': s(m.user) });
        });
      } },

    /* Documentos (documents_state.data: documents/categories/history) */
    { id: 'documentos-fichas', area: 'documentos', label: 'Fichas',
      columns: ['Documento', 'Categoria', 'Tipo', 'Etiquetas', 'Item relacionado', 'Marca/modelo', 'Fornecedor', 'Compra', 'Valor (R$)', 'Garantia até', 'Vence em', 'Onde está o papel', 'Chave NFC-e', 'Observações'],
      rows: function (src) {
        var cats = {};
        live(obj(src.documentos).categories).forEach(function (c) { cats[c.id] = c.name; });
        return live(obj(src.documentos).documents).map(function (d) {
          return rec(d.id, d.expiresAt || d.warrantyEnd || d.purchaseDate || d.createdAt,
            d.name || 'Documento',
            [cats[d.categoryId] || '', d.expiresAt ? 'vence ' + dateLabel(isoOf(d.expiresAt)) : '',
             d.warrantyEnd ? 'garantia até ' + dateLabel(isoOf(d.warrantyEnd)) : '']
              .filter(Boolean).join(' · '),
            { 'Documento': s(d.name), 'Categoria': s(cats[d.categoryId]),
              'Tipo': s(d.type), 'Etiquetas': joinList(d.tags),
              'Item relacionado': s(d.relatedItem), 'Marca/modelo': s(d.brandModel),
              'Fornecedor': s(d.supplier), 'Compra': isoOf(d.purchaseDate),
              'Valor (R$)': num(d.value), 'Garantia até': isoOf(d.warrantyEnd),
              'Vence em': isoOf(d.expiresAt), 'Onde está o papel': s(d.physicalLocation),
              'Chave NFC-e': s(d.nfceKey).replace(/\D/g, '').slice(0, 44),
              'Observações': s(d.notes) });
        });
      } },
    { id: 'documentos-vencimentos', area: 'documentos', label: 'Vencimentos',
      columns: ['Vence em', 'Documento', 'O que vence', 'Categoria'],
      rows: function (src) {
        var cats = {}, out = [];
        live(obj(src.documentos).categories).forEach(function (c) { cats[c.id] = c.name; });
        live(obj(src.documentos).documents).forEach(function (d) {
          [['expiresAt', 'documento'], ['warrantyEnd', 'garantia']].forEach(function (pair) {
            if (!isoOk(d[pair[0]])) return;
            out.push(rec(s(d.id) + '-' + pair[0], d[pair[0]],
              (d.name || 'Documento') + ' — ' + pair[1],
              'vence ' + dateLabel(d[pair[0]]),
              { 'Vence em': d[pair[0]], 'Documento': s(d.name),
                'O que vence': pair[1], 'Categoria': s(cats[d.categoryId]) }));
          });
        });
        return out;
      } },
    { id: 'documentos-historico', area: 'documentos', label: 'Histórico',
      columns: ['Data', 'Documento', 'Registro', 'Detalhes'],
      rows: function (src) {
        return live(obj(src.documentos).history).map(function (h) {
          return rec(h.id, h.date || h.createdAt, h.label || 'Registro',
            [h.documentName, dateLabel(isoOf(h.date || h.createdAt))].filter(Boolean).join(' · '),
            { 'Data': isoOf(h.date || h.createdAt), 'Documento': s(h.documentName),
              'Registro': s(h.label), 'Detalhes': s(h.details) });
        });
      } },

    /* Prestadores (providers_state.data: providers[].history) */
    { id: 'prestadores-prestadores', area: 'prestadores', label: 'Prestadores',
      columns: ['Nome', 'Especialidades', 'Situação', 'Estrelas', 'Selos', 'WhatsApp', 'Telefone', 'E-mail', 'Região', 'Indicado por', 'Observações'],
      rows: function (src) {
        var status = { testado: 'Já fez serviço pra gente', indicado: 'Indicado — ainda não testado', 'nunca-mais': 'Nunca mais chamar' };
        return live(obj(src.prestadores).providers).map(function (p) {
          return rec(p.id, p.createdAt, p.name || 'Prestador',
            [joinList(p.specialties), status[p.status] || p.status,
             p.stars ? p.stars + '★' : ''].filter(Boolean).join(' · '),
            { 'Nome': s(p.name), 'Especialidades': joinList(p.specialties),
              'Situação': status[p.status] || s(p.status),
              'Estrelas': p.stars == null ? '' : num(p.stars),
              'Selos': joinList(p.badges), 'WhatsApp': s(p.whatsapp),
              'Telefone': s(p.phone), 'E-mail': s(p.email), 'Região': s(p.region),
              'Indicado por': s(p.referredBy),
              'Observações': [s(p.notes), p.neverReason ? 'Nunca mais: ' + s(p.neverReason) : '']
                .filter(Boolean).join(' ') });
        });
      } },
    { id: 'prestadores-servicos', area: 'prestadores', label: 'Serviços',
      columns: ['Data', 'Prestador', 'Serviço', 'Custo (R$)', 'Pagamento', 'Garantia até', 'Estrelas', 'Observações'],
      rows: function (src) {
        var out = [];
        live(obj(src.prestadores).providers).forEach(function (p) {
          live(p.history).forEach(function (h) {
            out.push(rec(h.id, h.date, (p.name || 'Prestador') + ' — ' + (h.description || 'serviço'),
              [dateLabel(isoOf(h.date)), moneyLabel(h.cost)].filter(Boolean).join(' · '),
              { 'Data': isoOf(h.date), 'Prestador': s(p.name),
                'Serviço': s(h.description), 'Custo (R$)': num(h.cost),
                'Pagamento': s(h.payment), 'Garantia até': isoOf(h.warrantyUntil),
                'Estrelas': h.stars == null ? '' : num(h.stars),
                'Observações': s(h.note || h.comment) }));
          });
        });
        return out;
      } },
    { id: 'prestadores-avaliacoes', area: 'prestadores', label: 'Avaliações',
      columns: ['Prestador', 'Estrelas', 'Selos', 'Decisão', 'Comentário'],
      rows: function (src) {
        return live(obj(src.prestadores).providers)
          .filter(function (p) { return p.stars != null || arr(p.badges).length || p.decisionBadge || p.ratingComment; })
          .map(function (p) {
            return rec(p.id, p.updatedAt, p.name || 'Prestador',
              [p.stars ? p.stars + '★' : '', joinList(p.badges)].filter(Boolean).join(' · '),
              { 'Prestador': s(p.name), 'Estrelas': p.stars == null ? '' : num(p.stars),
                'Selos': joinList(p.badges), 'Decisão': s(p.decisionBadge),
                'Comentário': s(p.ratingComment) });
          });
      } },

    /* Listas (lists_state.data: lists/items) */
    { id: 'listas-listas', area: 'listas', label: 'Listas',
      columns: ['Lista', 'Modelo', 'Dono', 'Etiquetas', 'Favorita', 'Arquivada', 'Itens', 'Feitos'],
      rows: function (src) {
        var items = live(obj(src.listas).items);
        return live(obj(src.listas).lists).map(function (l) {
          var mine = items.filter(function (i) { return i.listId === l.id; });
          return rec(l.id, l.createdAt, l.name || 'Lista',
            [mine.length + ' item(ns)', l.archived ? 'arquivada' : ''].filter(Boolean).join(' · '),
            { 'Lista': s(l.name), 'Modelo': s(l.templateId),
              'Dono': ({ casa: 'Casa', fabio: 'Fábio', bruna: 'Bruna' })[l.owner] || s(l.owner),
              'Etiquetas': joinList(l.tags), 'Favorita': simNao(l.favorite),
              'Arquivada': simNao(l.archived), 'Itens': mine.length,
              'Feitos': mine.filter(function (i) { return i.done; }).length });
        });
      } },
    { id: 'listas-itens', area: 'listas', label: 'Itens',
      columns: ['Item', 'Lista', 'Feito', 'Prioridade', 'Dono', 'Etiquetas', 'Nota', 'Link', 'Detalhes', 'Criado em', 'Feito em'],
      rows: function (src) {
        var lists = {};
        live(obj(src.listas).lists).forEach(function (l) { lists[l.id] = l.name; });
        var prio = ['Sem prioridade', 'Baixa', 'Média', 'Alta'];
        return live(obj(src.listas).items).map(function (i) {
          var fields = obj(i.fields);
          var detalhes = Object.keys(fields).map(function (k) {
            return k + ': ' + s(fields[k]);
          }).join('; ');
          return rec(i.id, i.doneAt || i.createdAt, i.title || 'Item',
            [lists[i.listId] || '', i.done ? 'feito' : 'pendente'].filter(Boolean).join(' · '),
            { 'Item': s(i.title), 'Lista': s(lists[i.listId]), 'Feito': simNao(i.done),
              'Prioridade': prio[Number(i.priority) || 0] || '',
              'Dono': ({ casa: 'Casa', fabio: 'Fábio', bruna: 'Bruna' })[i.owner] || s(i.owner),
              'Etiquetas': joinList(i.tags), 'Nota': s(i.note), 'Link': s(i.link),
              'Detalhes': detalhes, 'Criado em': isoOf(i.createdAt),
              'Feito em': isoOf(i.doneAt) });
        });
      } },

    /* Manutenção da casa (home_care_state.data: cares/equipments/history) */
    { id: 'manutencao-cuidados', area: 'manutencao', label: 'Cuidados',
      columns: ['Cuidado', 'Tipo', 'Cômodo', 'Última vez', 'Próxima data', 'Quem costuma fazer', 'Custo estimado (R$)', 'Observações'],
      rows: function (src) {
        return live(homeCare(src).cares).filter(function (c) { return !c.archived; })
          .map(function (c) {
            return rec(c.id, c.nextDate || c.lastDone, c.name || 'Cuidado',
              [c.room, c.nextDate ? 'próxima ' + dateLabel(isoOf(c.nextDate)) : 'sem data']
                .filter(Boolean).join(' · '),
              { 'Cuidado': s(c.name), 'Tipo': s(c.type), 'Cômodo': s(c.room),
                'Última vez': isoOf(c.lastDone), 'Próxima data': isoOf(c.nextDate),
                'Quem costuma fazer': s(c.usualWho),
                'Custo estimado (R$)': num(c.estimatedCost), 'Observações': s(c.notes) });
          });
      } },
    { id: 'manutencao-equipamentos', area: 'manutencao', label: 'Equipamentos',
      columns: ['Equipamento', 'Cômodo', 'Marca/modelo', 'Compra', 'Garantia até', 'Observações'],
      rows: function (src) {
        return live(homeCare(src).equipments).filter(function (e) { return !e.archived; })
          .map(function (e) {
            return rec(e.id, e.warrantyUntil || e.purchaseDate, e.name || 'Equipamento',
              [e.room, e.brandModel].filter(Boolean).join(' · '),
              { 'Equipamento': s(e.name), 'Cômodo': s(e.room),
                'Marca/modelo': s(e.brandModel), 'Compra': isoOf(e.purchaseDate),
                'Garantia até': isoOf(e.warrantyUntil), 'Observações': s(e.notes) });
          });
      } },
    { id: 'manutencao-historico', area: 'manutencao', label: 'Histórico de cuidados',
      columns: ['Data', 'Cuidado', 'Registro', 'Quem', 'Prestador', 'Custo (R$)', 'Observações'],
      rows: function (src) {
        return live(homeCare(src).history).map(function (h) {
          return rec(h.id, h.date, h.careName || 'Cuidado',
            [h.kind, dateLabel(isoOf(h.date))].filter(Boolean).join(' · '),
            { 'Data': isoOf(h.date), 'Cuidado': s(h.careName), 'Registro': s(h.kind),
              'Quem': s(h.who), 'Prestador': s(h.provider),
              'Custo (R$)': num(h.cost), 'Observações': s(h.notes) });
        });
      } },

    /* Saúde (saude_state.data: profiles/records/leve) — pessoas e pets */
    { id: 'saude-perfis', area: 'saude', label: 'Perfis',
      columns: ['Perfil', 'Tipo', 'Espécie', 'Raça', 'Nascimento', 'Observações'],
      rows: function (src) {
        return live(saudeData(src).profiles).map(function (pr) {
          var kind = pr.kind === 'pet' ? 'Pet' : 'Pessoa';
          return rec(pr.id, pr.birth, pr.name || 'Perfil',
            [kind, pr.species, pr.breed].filter(Boolean).join(' · '),
            { 'Perfil': s(pr.name), 'Tipo': kind,
              'Espécie': s(pr.species), 'Raça': s(pr.breed),
              'Nascimento': isoOf(pr.birth), 'Observações': s(pr.notes) });
        });
      } },
    saudeCategory('saude-consultas', 'Consultas', ['consulta']),
    saudeCategory('saude-exames', 'Exames', ['exame']),
    saudeCategory('saude-vacinas', 'Vacinas', ['vacina']),
    saudeCategory('saude-remedios', 'Remédios', ['remedio']),
    saudeCategory('saude-medidas', 'Medidas', ['medida']),
    saudeCategory('saude-sintomas-observacoes', 'Sintomas e observações',
      ['sintoma', 'observacao']),
    { id: 'saude-leve', area: 'saude', label: 'Saúde leve',
      columns: ['Data', 'Quem', 'Humor', 'Energia', 'Sono', 'Anotação'],
      rows: function (src) {
        var owners = { casa: 'Casa', fabio: 'Fábio', bruna: 'Bruna' };
        return live(saudeData(src).leve).map(function (w) {
          var who = owners[w.owner] || s(w.owner) || 'Casa';
          return rec(w.id, w.date, 'Saúde leve — ' + who,
            [dateLabel(isoOf(w.date)), s(w.mood), s(w.energy), s(w.sleep)]
              .filter(Boolean).join(' · '),
            { 'Data': isoOf(w.date), 'Quem': who, 'Humor': s(w.mood),
              'Energia': s(w.energy), 'Sono': s(w.sleep),
              'Anotação': s(w.note) });
        });
      } },

    /* Cronograma (schedule_state.data por usuário) */
    { id: 'cronograma-tarefas', area: 'cronograma', label: 'Tarefas extras',
      columns: ['Tarefa', 'Começa em', 'Repete a cada (dias)'],
      rows: function (src) {
        return live(obj(src.cronograma).customTasks).map(function (t) {
          return rec(t.id, t.start, t.name || 'Tarefa',
            'a cada ' + (t.freq || '?') + ' dia(s)',
            { 'Tarefa': s(t.name), 'Começa em': isoOf(t.start),
              'Repete a cada (dias)': num(t.freq) });
        });
      } },
    { id: 'cronograma-historico', area: 'cronograma', label: 'Histórico de dias',
      columns: ['Data', 'Tarefa', 'Situação', 'Nota'],
      rows: function (src) {
        var out = [], done = obj(obj(src.cronograma).completedTasks);
        var names = {};
        live(obj(src.cronograma).customTasks).forEach(function (t) { names[s(t.id)] = t.name; });
        Object.keys(done).sort().forEach(function (date) {
          var day = obj(done[date]);
          Object.keys(day).forEach(function (taskId) {
            var e = obj(day[taskId]);
            out.push(rec(date + '|' + taskId, date,
              names[taskId] || taskId, dateLabel(date) + ' · ' + s(e.status),
              { 'Data': date, 'Tarefa': s(names[taskId] || taskId),
                'Situação': s(e.status), 'Nota': s(e.note) }));
          });
        });
        return out;
      } },
    { id: 'cronograma-lembretes', area: 'cronograma', label: 'Lembretes gerais',
      columns: ['Lembrete', 'Data'],
      rows: function (src) {
        return live(obj(src.cronograma).generalReminders).map(function (r) {
          return rec(r.id, r.date, r.text || 'Lembrete', s(r.date),
            { 'Lembrete': s(r.text), 'Data': isoOf(r.date) || s(r.date) });
        });
      } },

    /* Cabelo (hair_state.data: config/notas/selecao) */
    { id: 'cabelo-observacoes', area: 'cabelo', label: 'Observações',
      columns: ['Data', 'Observação'],
      rows: function (src) {
        var notas = obj(obj(src.cabelo).notas);
        return Object.keys(notas).sort().map(function (date) {
          return rec(date, date, notas[date], 'Cabelo da Bruna · ' + dateLabel(date),
            { 'Data': date, 'Observação': s(notas[date]) });
        });
      } },
    { id: 'cabelo-dias', area: 'cabelo', label: 'Dias marcados',
      columns: ['Data', 'Ciclo (dias)', 'Âncora do ciclo'],
      rows: function (src) {
        var cfg = obj(obj(src.cabelo).config);
        return arr(obj(src.cabelo).selecao).filter(isoOk).sort().map(function (date) {
          return rec(date, date, 'Dia marcado — cabelo', dateLabel(date),
            { 'Data': date, 'Ciclo (dias)': num(cfg.interval),
              'Âncora do ciclo': isoOf(cfg.anchor) });
        });
      } },

    /* Casa (casa_state.data: capturas/eventos/backups) */
    { id: 'casa-capturas', area: 'casa', label: 'Capturas',
      columns: ['Captura', 'Situação', 'Destino', 'Link', 'Foto', 'Guardada em', 'Organizada em'],
      rows: function (src) {
        return live(obj(src.casa).capturas).map(function (c) {
          return rec(c.id, c.organizedAt || c.createdAt, c.text || 'Captura',
            [c.status, c.destino].filter(Boolean).join(' · '),
            { 'Captura': s(c.text), 'Situação': s(c.status), 'Destino': s(c.destino),
              'Link': s(c.link), 'Foto': c.photoName ? s(c.photoName) : (c.photoData ? 'foto neste aparelho' : ''),
              'Guardada em': isoOf(c.createdAt), 'Organizada em': isoOf(c.organizedAt) });
        });
      } },
    { id: 'casa-eventos', area: 'casa', label: 'Eventos da linha do tempo',
      columns: ['Data', 'Evento', 'Área', 'Nota'],
      rows: function (src) {
        return live(obj(src.casa).eventos).map(function (e) {
          return rec(e.id, e.date, e.title || 'Evento',
            [AREA_BY_ID[e.area] ? AREA_BY_ID[e.area].label : '', dateLabel(isoOf(e.date))]
              .filter(Boolean).join(' · '),
            { 'Data': isoOf(e.date), 'Evento': s(e.title),
              'Área': AREA_BY_ID[e.area] ? AREA_BY_ID[e.area].label : s(e.area),
              'Nota': s(e.note) });
        });
      } }
  ];
  var CATEGORY_BY_ID = {};
  CATEGORIES.forEach(function (c) { CATEGORY_BY_ID[c.id] = c; });

  function categoryRows(src, cat) {
    try { return cat.rows(obj(src)) || []; } catch (e) { return []; }
  }
  function allRecords(src) {
    var out = [];
    CATEGORIES.forEach(function (cat) {
      categoryRows(src, cat).forEach(function (r) {
        out.push({
          id: r.id, date: r.date, title: r.title, subtitle: r.subtitle,
          values: r.values, area: cat.area, areaLabel: AREA_BY_ID[cat.area].label,
          path: AREA_BY_ID[cat.area].path, categoryId: cat.id, categoryLabel: cat.label
        });
      });
    });
    return out;
  }

  /* ---------- busca global ---------- */
  function searchHouse(src, query, opts) {
    opts = opts || {};
    var q = normText(query);
    if (!q) return [];
    var tokens = q.split(' ').filter(Boolean);
    var scored = [];
    allRecords(src).forEach(function (r) {
      if (opts.area && r.area !== opts.area) return;
      var title = normText(r.title);
      var hay = normText(r.title + ' ' + r.subtitle + ' ' + r.areaLabel + ' ' +
        r.categoryLabel + ' ' + Object.keys(r.values).map(function (k) {
          return r.values[k];
        }).join(' '));
      var score = 0, ok = true;
      tokens.forEach(function (t) {
        if (hay.indexOf(t) < 0) { ok = false; return; }
        if (title === t) score += 100;
        else if (title.indexOf(t) === 0) score += 60;
        else if (title.indexOf(t) >= 0) score += 40;
        else score += 10;
      });
      if (ok) scored.push({ record: r, score: score });
    });
    scored.sort(function (a, b) {
      return b.score - a.score ||
        String(b.record.date).localeCompare(String(a.record.date)) ||
        a.record.title.localeCompare(b.record.title, 'pt-BR');
    });
    return scored.slice(0, opts.limit || 80).map(function (x) { return x.record; });
  }

  /* ---------- hoje na casa (resumo gentil, só dentro do app) ---------- */
  function todaySummary(src, today) {
    today = isoOk(today) ? today : toIso(new Date());
    var sections = [];
    function section(id, title, items) {
      if (items.length) sections.push({ id: id, title: title, items: items });
    }
    function item(title, subtitle, area, date, urgent) {
      return { title: title, subtitle: subtitle, area: area,
        path: AREA_BY_ID[area].path, date: date || '', urgent: !!urgent };
    }
    /* Vencimentos próximos (30 dias) e já vencidos, sem alarde. */
    var venc = [];
    live(obj(src.documentos).documents).forEach(function (d) {
      [['expiresAt', 'vence'], ['warrantyEnd', 'garantia vence']].forEach(function (pair) {
        if (!isoOk(d[pair[0]])) return;
        var dd = diffDays(today, d[pair[0]]);
        if (dd <= 30) venc.push(item(d.name, pair[1] + ' ' +
          (dd < 0 ? 'há ' + (-dd) + ' dia(s) (' + dateLabel(d[pair[0]]) + ')'
            : dd === 0 ? 'hoje' : 'em ' + dd + ' dia(s) (' + dateLabel(d[pair[0]]) + ')'),
          'documentos', d[pair[0]], dd < 0));
      });
    });
    live(obj(src.financas).vouchers).forEach(function (v) {
      if (v.used || !isoOk(v.dateExp)) return;
      var dd = diffDays(today, v.dateExp);
      if (dd <= 30) venc.push(item('Voucher — ' + (v.store || 'loja'),
        moneyLabel(v.val) + ' · vence ' + dateLabel(v.dateExp), 'financas', v.dateExp, dd < 0));
    });
    live(obj(src.estoque).items).forEach(function (i) {
      if (!isoOk(i.expiry)) return;
      var dd = diffDays(today, i.expiry);
      if (dd <= 7) venc.push(item(i.name, 'validade ' + dateLabel(i.expiry) +
        (dd < 0 ? ' (passou)' : dd === 0 ? ' (hoje)' : ''), 'estoque', i.expiry, dd < 0));
    });
    live(homeCare(src).equipments).forEach(function (e) {
      if (e.archived || !isoOk(e.warrantyUntil)) return;
      var dd = diffDays(today, e.warrantyUntil);
      if (dd <= 30) venc.push(item(e.name, 'garantia até ' + dateLabel(e.warrantyUntil),
        'manutencao', e.warrantyUntil, dd < 0));
    });
    venc.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    section('vencimentos', 'Vencimentos por perto', venc.slice(0, 12));

    /* Compromissos de hoje e da semana. */
    var compromissos = [];
    var cat = CATEGORY_BY_ID['financas-compromissos'];
    categoryRows(src, cat).forEach(function (r) {
      if (!r.date || r.values['Pago'] === 'Sim') return;
      var dd = diffDays(today, r.date);
      if (dd <= 7) compromissos.push(item(r.title,
        'vence ' + dateLabel(r.date) + ' · ' + moneyLabel(r.values['Valor (R$)']),
        'financas', r.date, dd < 0));
    });
    var dayNum = parseIso(today).getDate();
    live(obj(src.financas).fixedExpenses).forEach(function (f) {
      if (Number(f.day) === dayNum) compromissos.push(item(f.name || 'Despesa fixa',
        'despesa fixa de hoje (dia ' + f.day + ') · ' + moneyLabel(f.val), 'financas', today));
    });
    live(obj(src.financas).reminders).forEach(function (r) {
      if (isoOf(r.date) === today) compromissos.push(item(r.text || 'Lembrete',
        'lembrete das Finanças para hoje', 'financas', today));
    });
    compromissos.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    section('compromissos', 'Compromissos', compromissos.slice(0, 12));

    /* Cuidados da casa: hoje, atrasados e próximos 7 dias. */
    var cuidados = [];
    live(homeCare(src).cares).forEach(function (c) {
      if (c.archived || !isoOk(c.nextDate)) return;
      var dd = diffDays(today, c.nextDate);
      if (dd <= 7) cuidados.push(item(c.name,
        [c.room, dd < 0 ? 'era ' + dateLabel(c.nextDate) : dd === 0 ? 'hoje'
          : dateLabel(c.nextDate)].filter(Boolean).join(' · '), 'manutencao', c.nextDate, dd < 0));
    });
    cuidados.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    section('cuidados', 'Cuidados da casa', cuidados.slice(0, 12));

    /* Saúde: consultas/retornos, vacinas e remédios por perto ou
       vencidos, sem alarde. Vale a próxima data (retorno/reforço/
       reposição); sem ela, só entra compromisso ainda por vir —
       registro passado sem retorno não vira cobrança eterna. */
    var saudeHoje = [];
    var profileNames = saudeProfileNames(src);
    live(saudeData(src).records).forEach(function (r) {
      if (['consulta', 'vacina', 'remedio'].indexOf(r.type) < 0) return;
      var when = isoOk(r.nextDate) ? r.nextDate
        : (isoOk(r.date) && r.date >= today ? r.date : '');
      if (!when) return;
      var dd = diffDays(today, when);
      if (dd > 7) return;
      var profile = profileNames[s(r.profileId)] || '';
      var title = s(r.title).trim() || SAUDE_TYPE_LABEL[r.type];
      saudeHoje.push(item(profile ? profile + ' — ' + title : title,
        [SAUDE_TYPE_LABEL[r.type] + (isoOk(r.nextDate) ? ' · retorno' : ''),
          dd < 0 ? 'era ' + dateLabel(when) : dd === 0 ? 'hoje'
            : dateLabel(when),
          s(r.dose), s(r.schedule)].filter(Boolean).join(' · '),
        'saude', when, dd < 0));
    });
    saudeHoje.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    section('saude', 'Saúde', saudeHoje.slice(0, 12));

    /* Cronograma: tarefas extras de hoje + lembretes + feitos de hoje. */
    var cron = [];
    live(obj(src.cronograma).customTasks).forEach(function (t) {
      if (!isoOk(t.start) || !(Number(t.freq) >= 1)) return;
      var dd = diffDays(t.start, today);
      if (dd >= 0 && dd % Number(t.freq) === 0)
        cron.push(item(t.name, 'tarefa extra de hoje', 'cronograma', today));
    });
    live(obj(src.cronograma).generalReminders).forEach(function (r) {
      if (isoOf(r.date) === today)
        cron.push(item(r.text, 'lembrete do Cronograma para hoje', 'cronograma', today));
    });
    var feitos = obj(obj(obj(src.cronograma).completedTasks)[today]);
    var feitosCount = Object.keys(feitos).filter(function (k) {
      return feitos[k] && feitos[k].status === 'done';
    }).length;
    if (feitosCount) cron.push(item(feitosCount + ' tarefa(s) feita(s) hoje',
      'no Cronograma do Fábio', 'cronograma', today));
    section('cronograma', 'Cronograma', cron);

    /* Cabelo: dia do ciclo ou próximo dia. */
    var cabelo = [];
    var cfg = obj(obj(src.cabelo).config);
    if (isoOk(cfg.anchor) && Number(cfg.interval) >= 1) {
      var diff = diffDays(cfg.anchor, today);
      var resto = ((diff % Number(cfg.interval)) + Number(cfg.interval)) % Number(cfg.interval);
      if (resto === 0) cabelo.push(item('Hoje é dia do cabelo da Bruna',
        'ciclo de ' + cfg.interval + ' dia(s)', 'cabelo', today));
      else {
        var next = addDays(today, Number(cfg.interval) - resto);
        cabelo.push(item('Próximo dia do cabelo: ' + dateLabel(next),
          'ciclo de ' + cfg.interval + ' dia(s)', 'cabelo', next));
      }
    }
    var notaHoje = obj(obj(src.cabelo).notas)[today];
    if (notaHoje) cabelo.push(item(notaHoje, 'observação de hoje no Cabelo', 'cabelo', today));
    section('cabelo', 'Cabelo da Bruna', cabelo);

    /* Listas: itens com data para hoje / vencidos pendentes. */
    var listas = [];
    var listNames = {};
    live(obj(src.listas).lists).forEach(function (l) { listNames[l.id] = l.name; });
    live(obj(src.listas).items).forEach(function (i) {
      if (i.done) return;
      var due = isoOf(obj(i.fields).due) || isoOf(obj(i.fields).day);
      if (due && diffDays(today, due) <= 0)
        listas.push(item(i.title, [listNames[i.listId],
          due === today ? 'para hoje' : 'era ' + dateLabel(due)].filter(Boolean).join(' · '),
          'listas', due, due < today));
    });
    section('listas', 'Listas para hoje', listas.slice(0, 12));

    /* Capturas esperando organização. */
    var pendentes = live(obj(src.casa).capturas)
      .filter(function (c) { return c.status === 'pendente'; });
    if (pendentes.length) section('capturas', 'Caixa de entrada', [
      item(pendentes.length + ' captura(s) esperando organização',
        'sem pressa — organize quando der vontade', 'casa', today)
    ]);

    return { today: today, sections: sections,
      total: sections.reduce(function (a, x) { return a + x.items.length; }, 0) };
  }

  /* ---------- linha do tempo ---------- */
  var TIMELINE_CATS = {
    'financas-lancamentos': 1, 'financas-cupons': 1, 'financas-vouchers': 1,
    'estoque-cupons': 1, 'estoque-movimentacoes': 1,
    'documentos-fichas': 1, 'documentos-historico': 1,
    'prestadores-servicos': 1, 'listas-itens': 1, 'manutencao-historico': 1,
    'saude-consultas': 1, 'saude-exames': 1, 'saude-vacinas': 1,
    'saude-remedios': 1, 'saude-medidas': 1,
    'saude-sintomas-observacoes': 1,
    'cronograma-historico': 1, 'cabelo-observacoes': 1, 'casa-eventos': 1
  };
  function timelineEvents(src, opts) {
    opts = opts || {};
    var out = [];
    CATEGORIES.forEach(function (cat) {
      if (!TIMELINE_CATS[cat.id]) return;
      if (opts.area && cat.area !== opts.area) return;
      categoryRows(src, cat).forEach(function (r) {
        if (!r.date) return;
        if (opts.from && r.date < opts.from) return;
        if (opts.to && r.date > opts.to) return;
        out.push({ id: cat.id + ':' + r.id, date: r.date, title: r.title,
          subtitle: r.subtitle, area: cat.area, areaLabel: AREA_BY_ID[cat.area].label,
          path: AREA_BY_ID[cat.area].path, kind: cat.label });
      });
    });
    /* Capturas organizadas entram como acontecimento da Casa. */
    if (!opts.area || opts.area === 'casa') {
      live(obj(src.casa).capturas).forEach(function (c) {
        var date = isoOf(c.organizedAt);
        if (!date || c.status !== 'organizada') return;
        if (opts.from && date < opts.from) return;
        if (opts.to && date > opts.to) return;
        out.push({ id: 'casa-captura:' + c.id, date: date,
          title: 'Captura organizada: ' + s(c.text).slice(0, 120),
          subtitle: 'virou ' + s(c.destino), area: 'casa', areaLabel: 'Casa',
          path: './', kind: 'Capturas' });
      });
    }
    out.sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date)) ||
        a.title.localeCompare(b.title, 'pt-BR');
    });
    return out.slice(0, opts.limit || 300);
  }

  /* ---------- relatório da casa ---------- */
  function inPeriod(date, opts) {
    if (!opts.from && !opts.to) return true;
    if (!date) return opts.includeUndated !== false;
    if (opts.from && date < opts.from) return false;
    if (opts.to && date > opts.to) return false;
    return true;
  }
  function previewCounts(src, opts) {
    opts = opts || {};
    var counts = {};
    CATEGORIES.forEach(function (cat) {
      counts[cat.id] = categoryRows(src, cat)
        .filter(function (r) { return inPeriod(r.date, opts); }).length;
    });
    return counts;
  }
  function buildReport(src, opts) {
    opts = opts || {};
    var wanted = opts.categoryIds && opts.categoryIds.length
      ? opts.categoryIds : CATEGORIES.map(function (c) { return c.id; });
    var categorias = [];
    wanted.forEach(function (id) {
      var cat = CATEGORY_BY_ID[id];
      if (!cat) return;
      var rows = categoryRows(src, cat)
        .filter(function (r) { return inPeriod(r.date, opts); })
        .sort(function (a, b) {
          return String(a.date || '9999').localeCompare(String(b.date || '9999')) ||
            a.title.localeCompare(b.title, 'pt-BR');
        })
        .map(function (r) {
          var values = {};
          cat.columns.forEach(function (col) {
            values[col] = r.values[col] == null ? '' : r.values[col];
          });
          return values;
        });
      categorias.push({
        id: cat.id, area: cat.area, areaLabel: AREA_BY_ID[cat.area].label,
        categoria: cat.label, columns: cat.columns.slice(), rows: rows,
        count: rows.length
      });
    });
    return {
      format: 'emohouse-relatorio-casa', version: 1,
      geradoEm: opts.now || new Date().toISOString(),
      periodo: { de: opts.from || '', ate: opts.to || '',
        incluirSemData: opts.includeUndated !== false },
      categorias: categorias,
      total: categorias.reduce(function (a, c) { return a + c.count; }, 0)
    };
  }
  function periodLabel(report) {
    var p = report.periodo || {};
    if (!p.de && !p.ate) return 'Todo o período';
    return (p.de ? dateLabel(p.de) : '…') + ' a ' + (p.ate ? dateLabel(p.ate) : '…') +
      (p.incluirSemData ? ' (inclui registros sem data)' : '');
  }
  function fileSlug(text) {
    return normText(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'relatorio';
  }
  function reportBaseName(report) {
    return 'relatorio-casa-' + isoOf(report.geradoEm || new Date().toISOString());
  }

  /* CSV pt-BR: ponto e vírgula + BOM, para abrir certo no Excel daqui. */
  function csvCell(v) {
    var t = v == null ? '' : String(v);
    if (typeof v === 'number') t = String(v).replace('.', ',');
    return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function categoryCsv(cat) {
    var lines = [cat.columns.map(csvCell).join(';')];
    cat.rows.forEach(function (row) {
      lines.push(cat.columns.map(function (col) { return csvCell(row[col]); }).join(';'));
    });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }
  function reportCsvFiles(report, prefix) {
    return report.categorias.map(function (cat) {
      return {
        name: (prefix || '') + fileSlug(cat.areaLabel) + '-' + fileSlug(cat.categoria) + '.csv',
        data: categoryCsv(cat), mime: 'text/csv;charset=utf-8'
      };
    });
  }

  /* ZIP mínimo STORE (sem compressão) + CRC32, escrito à mão. */
  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();
  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++)
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function utf8(text) { return new TextEncoder().encode(String(text)); }
  function zipStore(files, when) {
    var date = when ? new Date(when) : new Date();
    if (isNaN(date)) date = new Date();
    var dosTime = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) |
      ((Math.floor(date.getSeconds() / 2)) & 31);
    var dosDate = (((Math.max(1980, date.getFullYear()) - 1980) & 127) << 9) |
      (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
    var chunks = [], central = [], offset = 0;
    files.forEach(function (file) {
      var nameBytes = utf8(file.name);
      var data = typeof file.data === 'string' ? utf8(file.data) : file.data;
      var crc = crc32(data);
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); /* nomes em UTF-8 */
      local.setUint16(8, 0, true);      /* STORE */
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, data);
      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint16(12, dosTime, true);
      cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, data.length, true);
      cen.setUint32(24, data.length, true);
      cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    });
    var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    var all = chunks.concat(central, [new Uint8Array(end.buffer)]);
    var total = all.reduce(function (a, c) { return a + c.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }

  /* XML: escape de caracteres, mesmos dados do JSON. */
  function escXml(v) {
    return s(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function reportToXml(report) {
    var lines = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<relatorioCasa geradoEm="' + escXml(report.geradoEm) + '" totalRegistros="' +
        report.total + '">',
      '  <periodo de="' + escXml(report.periodo.de) + '" ate="' +
        escXml(report.periodo.ate) + '" incluirSemData="' +
        (report.periodo.incluirSemData ? 'sim' : 'nao') + '"/>'];
    report.categorias.forEach(function (cat) {
      lines.push('  <categoria area="' + escXml(cat.areaLabel) + '" nome="' +
        escXml(cat.categoria) + '" registros="' + cat.count + '">');
      cat.rows.forEach(function (row) {
        lines.push('    <registro>');
        cat.columns.forEach(function (col) {
          lines.push('      <campo nome="' + escXml(col) + '">' +
            escXml(row[col]) + '</campo>');
        });
        lines.push('    </registro>');
      });
      lines.push('  </categoria>');
    });
    lines.push('</relatorioCasa>');
    return lines.join('\n') + '\n';
  }
  function reportToJson(report) {
    return JSON.stringify(scrubSecrets({
      format: report.format, version: report.version, geradoEm: report.geradoEm,
      periodo: report.periodo, totalRegistros: report.total,
      categorias: report.categorias.map(function (cat) {
        return { area: cat.areaLabel, categoria: cat.categoria,
          registros: cat.rows };
      })
    }), null, 2) + '\n';
  }
  function mdCell(v) {
    return s(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }
  function reportToMarkdown(report) {
    var lines = ['# Relatório da casa — EMOHOUSE', '',
      '- Gerado em: ' + dateLabel(isoOf(report.geradoEm)),
      '- Período: ' + periodLabel(report),
      '- Registros: ' + report.total, ''];
    var lastArea = '';
    report.categorias.forEach(function (cat) {
      if (cat.areaLabel !== lastArea) { lines.push('## ' + cat.areaLabel, ''); lastArea = cat.areaLabel; }
      lines.push('### ' + cat.categoria + ' (' + cat.count + ')', '');
      if (!cat.rows.length) { lines.push('_Sem registros no período._', ''); return; }
      lines.push('| ' + cat.columns.map(mdCell).join(' | ') + ' |');
      lines.push('| ' + cat.columns.map(function () { return '---'; }).join(' | ') + ' |');
      cat.rows.forEach(function (row) {
        lines.push('| ' + cat.columns.map(function (col) { return mdCell(row[col]); }).join(' | ') + ' |');
      });
      lines.push('');
    });
    return lines.join('\n');
  }
  function wrapLine(text, width) {
    var words = s(text).split(/\s+/).filter(Boolean), lines = [], cur = '';
    words.forEach(function (w) {
      while (w.length > width) {
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(w.slice(0, width)); w = w.slice(width);
      }
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur || !lines.length) lines.push(cur);
    return lines;
  }
  function reportTextLines(report, width) {
    width = width || 92;
    var lines = ['RELATÓRIO DA CASA — EMOHOUSE',
      'Gerado em: ' + dateLabel(isoOf(report.geradoEm)),
      'Período: ' + periodLabel(report),
      'Registros: ' + report.total, ''];
    var lastArea = '';
    report.categorias.forEach(function (cat) {
      if (cat.areaLabel !== lastArea) {
        lines.push('', cat.areaLabel.toUpperCase(), '-'.repeat(Math.min(width, cat.areaLabel.length + 8)));
        lastArea = cat.areaLabel;
      }
      lines.push('', cat.categoria + ' (' + cat.count + ')');
      if (!cat.rows.length) { lines.push('  Sem registros no período.'); return; }
      cat.rows.forEach(function (row, idx) {
        var text = cat.columns
          .filter(function (col) { return row[col] !== '' && row[col] != null; })
          .map(function (col) { return col + ': ' + row[col]; }).join(' | ');
        wrapLine((idx + 1) + '. ' + text, width).forEach(function (l, i) {
          lines.push(i === 0 ? l : '   ' + l);
        });
      });
    });
    return lines;
  }
  function reportToText(report) {
    return reportTextLines(report, 92).join('\n') + '\n';
  }

  /* HTML autossuficiente (compartilhar) e folha de impressão (PDF pela
     janela do navegador): mesmo conteúdo, CSS embutido, zero referência
     externa. */
  function reportHtml(report, opts) {
    opts = opts || {};
    var print = !!opts.print;
    var css = [
      'body{font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#2b2b3a;margin:0;background:#faf9fc;line-height:1.45}',
      'main{max-width:980px;margin:0 auto;padding:28px 20px 48px}',
      'h1{margin:0 0 4px;font-size:30px;letter-spacing:-.02em}',
      '.sub{color:#6b7280;margin:0 0 18px}',
      'nav{background:#fff;border:1px solid rgba(99,102,241,.18);border-radius:16px;padding:16px 20px;margin:0 0 24px}',
      'nav b{display:block;margin-bottom:8px}nav ul{margin:0;padding-left:18px}',
      'nav a{color:#4f46e5;text-decoration:none;font-weight:700}',
      'h2{margin:30px 0 6px;font-size:22px}h3{margin:20px 0 8px;font-size:17px}',
      '.count{color:#6b7280;font-weight:600}',
      '.wrap{overflow-x:auto;background:#fff;border:1px solid rgba(99,102,241,.18);border-radius:14px}',
      'table{border-collapse:collapse;width:100%;font-size:13.5px}',
      'th{background:#4f46e5;color:#fff;text-align:left;padding:9px 11px;white-space:nowrap}',
      'td{padding:8px 11px;border-top:1px solid rgba(99,102,241,.14);vertical-align:top;overflow-wrap:anywhere}',
      'tr:nth-child(even) td{background:#f5f4ff}',
      '.empty{color:#6b7280;font-style:italic}',
      'footer{color:#6b7280;font-size:13px;margin-top:32px}',
      '@media print{body{background:#fff}main{max-width:none;padding:0}nav{display:none}',
      '.wrap{overflow:visible;border:0;border-radius:0}table{font-size:11px}',
      'th{background:#eef2ff!important;color:#2b2b3a;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
      'h2,h3{break-after:avoid}tr{break-inside:avoid}}',
      '@page{margin:14mm}'
    ].join('\n');
    var index = report.categorias.map(function (cat) {
      return '<li><a href="#' + escXml(cat.id) + '">' + escXml(cat.areaLabel) +
        ' · ' + escXml(cat.categoria) + '</a> <span class="count">(' + cat.count +
        ')</span></li>';
    }).join('');
    var body = '', lastArea = '';
    report.categorias.forEach(function (cat) {
      if (cat.areaLabel !== lastArea) {
        body += '<h2>' + escXml(cat.areaLabel) + '</h2>'; lastArea = cat.areaLabel;
      }
      body += '<h3 id="' + escXml(cat.id) + '">' + escXml(cat.categoria) +
        ' <span class="count">(' + cat.count + ' registro(s))</span></h3>';
      if (!cat.rows.length) { body += '<p class="empty">Sem registros no período.</p>'; return; }
      body += '<div class="wrap"><table><thead><tr>' +
        cat.columns.map(function (c) { return '<th>' + escXml(c) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
        cat.rows.map(function (row) {
          return '<tr>' + cat.columns.map(function (c) {
            return '<td>' + escXml(row[c]) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    });
    return '<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>Relatório da casa — EMOHOUSE</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n<main>\n' +
      '<h1>Relatório da casa</h1>\n<p class="sub">EMOHOUSE · gerado em ' +
      escXml(dateLabel(isoOf(report.geradoEm))) + ' · período: ' +
      escXml(periodLabel(report)) + ' · ' + report.total + ' registro(s)</p>\n' +
      (print ? '' : '<nav><b>Índice</b><ul>' + index + '</ul></nav>\n') +
      body +
      '\n<footer>Gerado no aparelho, sem segredos: tokens, senhas e webhooks nunca entram no relatório.</footer>\n' +
      '</main>\n</body>\n</html>\n';
  }

  /* XLSX mínimo local: zip STORE de XMLs OOXML, uma aba por categoria,
     cabeçalho em negrito, filtro e primeira linha congelada. */
  function colLetter(n) {
    var out = '';
    n += 1;
    while (n > 0) { var m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); }
    return out;
  }
  function sheetName(cat, used) {
    var base = (cat.areaLabel + ' - ' + cat.categoria)
      .replace(/[\\/?*\[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Aba';
    var name = base, i = 2;
    while (used[name.toLowerCase()]) {
      var suffix = ' (' + i + ')';
      name = base.slice(0, 31 - suffix.length) + suffix; i++;
    }
    used[name.toLowerCase()] = 1;
    return name;
  }
  function xlsxFromReport(report) {
    var used = {}, sheets = report.categorias.map(function (cat, idx) {
      return { cat: cat, name: sheetName(cat, used), file: 'xl/worksheets/sheet' + (idx + 1) + '.xml' };
    });
    if (!sheets.length) sheets = [{ cat: { columns: ['Relatório'], rows: [] },
      name: 'Relatório', file: 'xl/worksheets/sheet1.xml' }];
    var files = [];
    files.push({ name: '[Content_Types].xml', data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map(function (sh) {
        return '<Override PartName="/' + sh.file + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      }).join('') + '</Types>' });
    files.push({ name: '_rels/.rels', data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>' });
    files.push({ name: 'xl/workbook.xml', data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map(function (sh, i) {
        return '<sheet name="' + escXml(sh.name) + '" sheetId="' + (i + 1) +
          '" r:id="rId' + (i + 1) + '"/>';
      }).join('') + '</sheets></workbook>' });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (sh, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      }).join('') +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>' });
    files.push({ name: 'xl/styles.xml', data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
      '<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/></patternFill></fill></fills>' +
      '<borders count="1"><border/></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '</styleSheet>' });
    sheets.forEach(function (sh) {
      var cat = sh.cat;
      var rowsXml = [];
      var header = cat.columns.map(function (col, c) {
        return '<c r="' + colLetter(c) + '1" t="inlineStr" s="1"><is><t>' +
          escXml(col) + '</t></is></c>';
      }).join('');
      rowsXml.push('<row r="1">' + header + '</row>');
      cat.rows.forEach(function (row, r) {
        var cells = cat.columns.map(function (col, c) {
          var v = row[col], ref = colLetter(c) + (r + 2);
          if (v === '' || v == null) return '<c r="' + ref + '"/>';
          if (typeof v === 'number' && isFinite(v)) {
            var money = /\(R\$\)/.test(col);
            return '<c r="' + ref + '"' + (money ? ' s="2"' : '') + '><v>' + v + '</v></c>';
          }
          return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' +
            escXml(v) + '</t></is></c>';
        }).join('');
        rowsXml.push('<row r="' + (r + 2) + '">' + cells + '</row>');
      });
      var lastCol = colLetter(Math.max(0, cat.columns.length - 1));
      var lastRow = cat.rows.length + 1;
      files.push({ name: sh.file, data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<sheetViews><sheetView workbookViewId="0">' +
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
        '</sheetView></sheetViews>' +
        '<sheetData>' + rowsXml.join('') + '</sheetData>' +
        '<autoFilter ref="A1:' + lastCol + lastRow + '"/>' +
        '</worksheet>' });
    });
    return zipStore(files, report.geradoEm);
  }

  /* DOCX editável: mesmo zip STORE + OOXML do XLSX, seção e tabela por
     categoria. Sem .doc antigo. */
  function docxFromReport(report) {
    function p(text, style, bold, size) {
      return '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') +
        '<w:r><w:rPr>' + (bold ? '<w:b/>' : '') +
        (size ? '<w:sz w:val="' + size + '"/>' : '') + '</w:rPr>' +
        '<w:t xml:space="preserve">' + escXml(text) + '</w:t></w:r></w:p>';
    }
    function cell(text, header) {
      return '<w:tc><w:tcPr>' + (header
        ? '<w:shd w:val="clear" w:fill="4F46E5"/>' : '') + '</w:tcPr>' +
        '<w:p><w:r><w:rPr>' + (header ? '<w:b/><w:color w:val="FFFFFF"/>' : '') +
        '<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">' + escXml(text) +
        '</w:t></w:r></w:p></w:tc>';
    }
    var body = p('Relatório da casa — EMOHOUSE', 'Title', true, 40) +
      p('Gerado em ' + dateLabel(isoOf(report.geradoEm)) + ' · período: ' +
        periodLabel(report) + ' · ' + report.total + ' registro(s)', null, false, 20);
    var lastArea = '';
    report.categorias.forEach(function (cat) {
      if (cat.areaLabel !== lastArea) {
        body += p(cat.areaLabel, 'Heading1', true, 30); lastArea = cat.areaLabel;
      }
      body += p(cat.categoria + ' (' + cat.count + ')', 'Heading2', true, 24);
      if (!cat.rows.length) { body += p('Sem registros no período.', null, false, 20); return; }
      var tbl = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/>' +
        '<w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
        ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (b) {
          return '<w:' + b + ' w:val="single" w:sz="4" w:color="C7D2FE"/>';
        }).join('') + '</w:tblBorders></w:tblPr>';
      tbl += '<w:tr>' + cat.columns.map(function (c) { return cell(c, true); }).join('') + '</w:tr>';
      cat.rows.forEach(function (row) {
        tbl += '<w:tr>' + cat.columns.map(function (c) { return cell(row[c], false); }).join('') + '</w:tr>';
      });
      body += tbl + '</w:tbl>' + p('', null, false, 12);
    });
    var files = [
      { name: '[Content_Types].xml', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '</Types>' },
      { name: '_rels/.rels', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>' },
      { name: 'word/_rels/document.xml.rels', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>' },
      { name: 'word/styles.xml', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
        '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>' +
        '<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/></w:pPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>' +
        '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr></w:style>' +
        '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style>' +
        '</w:styles>' },
      { name: 'word/document.xml', data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:body>' + body +
        '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' +
        '<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr>' +
        '</w:body></w:document>' }
    ];
    return zipStore(files, report.geradoEm);
  }

  /* PDF real mínimo, escrito à mão (para o zip/pacote): texto simples
     por categoria, Helvetica, WinAnsi. O PDF avulso continua sendo a
     janela de impressão do navegador, mais bonita. */
  var WINANSI_EXTRA = { '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93,
    '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
  function winAnsiBytes(text) {
    var out = [];
    s(text).split('').forEach(function (ch) {
      var code = ch.charCodeAt(0);
      if (WINANSI_EXTRA[ch] != null) out.push(WINANSI_EXTRA[ch]);
      else if (code < 256) out.push(code);
      else out.push(0x3f); /* ? para o que o WinAnsi não tem (emoji etc.) */
    });
    return new Uint8Array(out);
  }
  function pdfEscape(text) {
    return s(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function pdfFromReport(report) {
    var lines = reportTextLines(report, 104);
    var perPage = 46, pages = [];
    for (var i = 0; i < lines.length; i += perPage)
      pages.push(lines.slice(i, i + perPage));
    if (!pages.length) pages.push(['Relatório da casa — sem registros.']);
    /* Objetos: 1 catálogo, 2 páginas, 3 fonte, depois página+conteúdo. */
    var objects = [];
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ' +
      '/Encoding /WinAnsiEncoding >>';
    var kids = [];
    pages.forEach(function (pageLines, idx) {
      var pageId = 4 + idx * 2, contentId = pageId + 1;
      kids.push(pageId + ' 0 R');
      var stream = 'BT /F1 9 Tf 13 TL 42 800 Td ' + pageLines.map(function (line) {
        return '(' + pdfEscape(line) + ') Tj T*';
      }).join(' ') + ' ET';
      objects[pageId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
        '/Resources << /Font << /F1 3 0 R >> >> /Contents ' + contentId + ' 0 R >>';
      objects[contentId] = { stream: stream };
    });
    objects[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' +
      pages.length + ' >>';
    var chunks = [], offsets = [], pos = 0;
    function push(bytes) { chunks.push(bytes); pos += bytes.length; }
    push(winAnsiBytes('%PDF-1.4\n'));
    var maxId = 3 + pages.length * 2;
    for (var id = 1; id <= maxId; id++) {
      offsets[id] = pos;
      var body = objects[id];
      if (body && typeof body === 'object') {
        var data = winAnsiBytes(body.stream);
        push(winAnsiBytes(id + ' 0 obj\n<< /Length ' + data.length + ' >>\nstream\n'));
        push(data);
        push(winAnsiBytes('\nendstream\nendobj\n'));
      } else {
        push(winAnsiBytes(id + ' 0 obj\n' + body + '\nendobj\n'));
      }
    }
    var xrefPos = pos;
    var xref = 'xref\n0 ' + (maxId + 1) + '\n0000000000 65535 f \n';
    for (var j = 1; j <= maxId; j++)
      xref += String(offsets[j]).padStart(10, '0') + ' 00000 n \n';
    xref += 'trailer\n<< /Size ' + (maxId + 1) + ' /Root 1 0 R >>\n' +
      'startxref\n' + xrefPos + '\n%%EOF\n';
    push(winAnsiBytes(xref));
    var total = chunks.reduce(function (a, c) { return a + c.length; }, 0);
    var out = new Uint8Array(total), p = 0;
    chunks.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  /* Os 10 formatos, agrupados como Fábio pediu na tela. PDF avulso =
     impressão do navegador; PDF dentro de zip = PDF real local acima. */
  var REPORT_FORMATS = [
    { id: 'pdf', group: 'Ler e compartilhar', label: 'PDF',
      desc: 'Imprimir ou salvar como PDF, folha própria do relatório', ext: 'pdf' },
    { id: 'html', group: 'Ler e compartilhar', label: 'HTML',
      desc: 'Arquivo único bonito, com índice clicável, para compartilhar', ext: 'html' },
    { id: 'docx', group: 'Ler e compartilhar', label: 'DOCX',
      desc: 'Editável no Word, Google Docs ou LibreOffice', ext: 'docx' },
    { id: 'xlsx', group: 'Planilha', label: 'XLSX',
      desc: 'Uma aba por categoria, para olhar e organizar', ext: 'xlsx' },
    { id: 'csv', group: 'Planilha', label: 'CSV',
      desc: 'CSVs separados num zip, um por categoria', ext: 'zip' },
    { id: 'json', group: 'Dados', label: 'JSON',
      desc: 'Tudo junto num arquivo só, para guardar ou importar', ext: 'json' },
    { id: 'xml', group: 'Dados', label: 'XML',
      desc: 'Mesmos dados do JSON, em XML', ext: 'xml' },
    { id: 'txt', group: 'Texto simples', label: 'TXT',
      desc: 'Texto simples legível em qualquer lugar', ext: 'txt' },
    { id: 'md', group: 'Texto simples', label: 'MD',
      desc: 'Markdown com tabelas', ext: 'md' },
    { id: 'pacote', group: 'Tudo junto', label: 'Pacote completo (ZIP)',
      desc: 'Todos os formatos de uma vez, para arquivar', ext: 'zip' }
  ];
  var FORMAT_BY_ID = {};
  REPORT_FORMATS.forEach(function (f) { FORMAT_BY_ID[f.id] = f; });
  var ALL_FORMAT_IDS = REPORT_FORMATS.filter(function (f) {
    return f.id !== 'pacote';
  }).map(function (f) { return f.id; });

  /* Arquivos de UM formato (csv vira vários, numa pastinha quando vai
     dentro de zip com outros formatos). */
  function formatFiles(report, formatId, inZip) {
    var base = reportBaseName(report);
    switch (formatId) {
      case 'csv':
        return reportCsvFiles(report, inZip ? 'csvs/' : '');
      case 'xlsx':
        return [{ name: base + '.xlsx', data: xlsxFromReport(report),
          mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }];
      case 'docx':
        return [{ name: base + '.docx', data: docxFromReport(report),
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }];
      case 'pdf':
        return [{ name: base + '.pdf', data: pdfFromReport(report),
          mime: 'application/pdf' }];
      case 'html':
        return [{ name: base + '.html', data: reportHtml(report),
          mime: 'text/html;charset=utf-8' }];
      case 'json':
        return [{ name: base + '.json', data: reportToJson(report),
          mime: 'application/json;charset=utf-8' }];
      case 'xml':
        return [{ name: base + '.xml', data: reportToXml(report),
          mime: 'application/xml;charset=utf-8' }];
      case 'txt':
        return [{ name: base + '.txt', data: reportToText(report),
          mime: 'text/plain;charset=utf-8' }];
      case 'md':
        return [{ name: base + '.md', data: reportToMarkdown(report),
          mime: 'text/markdown;charset=utf-8' }];
      default:
        return [];
    }
  }
  /* Seleção múltipla: 1 formato baixa direto (csv já é um zip de CSVs;
     pdf avulso a tela trata pela impressão), vários baixam num zip só,
     pacote completo é todos. Devolve o que baixar, sem tocar no DOM. */
  function resolveDownload(report, selectedIds) {
    var ids = arr(selectedIds).filter(function (id) { return FORMAT_BY_ID[id]; });
    if (!ids.length) return null;
    var base = reportBaseName(report);
    if (ids.indexOf('pacote') >= 0) {
      var all = [];
      ALL_FORMAT_IDS.forEach(function (id) {
        all = all.concat(formatFiles(report, id, true));
      });
      return { kind: 'zip', filename: base + '-pacote-completo.zip',
        mime: 'application/zip', files: all,
        data: zipStore(all, report.geradoEm), formatIds: ALL_FORMAT_IDS.slice() };
    }
    if (ids.length === 1) {
      var only = ids[0];
      if (only === 'pdf') return { kind: 'print', formatIds: ids };
      if (only === 'csv') {
        var csvFiles = formatFiles(report, 'csv', false);
        return { kind: 'zip', filename: base + '-csvs.zip',
          mime: 'application/zip', files: csvFiles,
          data: zipStore(csvFiles, report.geradoEm), formatIds: ids };
      }
      var file = formatFiles(report, only, false)[0];
      return { kind: 'single', filename: file.name, mime: file.mime,
        files: [file], data: file.data, formatIds: ids };
    }
    var files = [];
    ids.forEach(function (id) { files = files.concat(formatFiles(report, id, true)); });
    return { kind: 'zip', filename: base + '-' + ids.length + '-formatos.zip',
      mime: 'application/zip', files: files,
      data: zipStore(files, report.geradoEm), formatIds: ids.slice() };
  }

  /* ---------- estado próprio da Casa (gaveta casa_state) ---------- */
  var CASA_FORMAT = 'emohouse-casa';
  function sanitizeCapture(c) {
    if (!c || typeof c !== 'object' || !s(c.text, 2000).trim()) return null;
    var status = ['pendente', 'organizada', 'arquivada'].includes(c.status)
      ? c.status : 'pendente';
    return {
      id: s(c.id, 64) || uid(), text: s(c.text, 2000).trim(),
      note: s(c.note, 2000).trim(), link: s(c.link, 600).trim(),
      photoName: s(c.photoName, 240).trim(),
      /* Foto fica neste aparelho (data URL redimensionada na tela);
         a sincronização manda só o nome, para a gaveta não inchar. */
      photoData: /^data:image\/(jpeg|png|webp);base64,/.test(s(c.photoData)) &&
        s(c.photoData).length < 900000 ? s(c.photoData) : '',
      status: status, destino: s(c.destino, 80),
      /* Captura antiga organizada como cuidado apontava para a área
         'saude' quando ela era a Manutenção da casa; hoje 'saude' é
         a Saúde de pessoas e pets, então o destino antigo migra. */
      destinoArea: (s(c.destinoArea, 40) === 'saude' &&
        s(c.destino, 80) === 'cuidado') ? 'manutencao'
        : s(c.destinoArea, 40),
      destinoId: s(c.destinoId, 80),
      organizedAt: Number(c.organizedAt) || 0,
      deleted: !!c.deleted,
      createdAt: Number(c.createdAt) || 0, updatedAt: Number(c.updatedAt) || 0
    };
  }
  function sanitizeEvent(e) {
    if (!e || typeof e !== 'object' || !s(e.title, 300).trim()) return null;
    return {
      id: s(e.id, 64) || uid(), date: isoOk(e.date) ? e.date : '',
      title: s(e.title, 300).trim(), note: s(e.note, 1000).trim(),
      area: AREA_BY_ID[e.area] ? e.area : 'casa', deleted: !!e.deleted,
      createdAt: Number(e.createdAt) || 0, updatedAt: Number(e.updatedAt) || 0
    };
  }
  function sanitizeBackup(b) {
    if (!b || typeof b !== 'object' || !(Number(b.at) > 0)) return null;
    return {
      id: s(b.id, 64) || uid(), at: Number(b.at),
      kind: ['manual', 'exportacao', 'relatorio'].includes(b.kind) ? b.kind : 'manual',
      note: s(b.note, 300).trim(), deleted: !!b.deleted,
      createdAt: Number(b.createdAt) || Number(b.at),
      updatedAt: Number(b.updatedAt) || Number(b.at)
    };
  }
  function sanitizeCasaState(raw) {
    var out = { format: CASA_FORMAT, version: 1, capturas: [], eventos: [],
      backups: [], updatedAt: 0 };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    out.capturas = arr(raw.capturas).map(sanitizeCapture).filter(Boolean);
    out.eventos = arr(raw.eventos).map(sanitizeEvent).filter(Boolean);
    out.backups = arr(raw.backups).map(sanitizeBackup).filter(Boolean);
    out.updatedAt = Number(raw.updatedAt) || 0;
    return out;
  }
  function mergeById(a, b) {
    var map = {};
    arr(a).concat(arr(b)).forEach(function (item) {
      var cur = map[item.id];
      if (!cur || (item.updatedAt || 0) >= (cur.updatedAt || 0)) map[item.id] = item;
      /* Foto local não some quando a versão sincronizada (sem foto) vence. */
      if (cur && item.photoData && !map[item.id].photoData)
        map[item.id] = Object.assign({}, map[item.id], { photoData: item.photoData });
      else if (cur && cur.photoData && !map[item.id].photoData)
        map[item.id] = Object.assign({}, map[item.id], { photoData: cur.photoData });
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function mergeCasaStates(a, b) {
    var A = sanitizeCasaState(a), B = sanitizeCasaState(b);
    return sanitizeCasaState({
      capturas: mergeById(A.capturas, B.capturas),
      eventos: mergeById(A.eventos, B.eventos),
      backups: mergeById(A.backups, B.backups),
      updatedAt: Math.max(A.updatedAt, B.updatedAt)
    });
  }
  /* O que sobe para a gaveta: sem foto embutida, sem segredo. */
  function casaSyncPayload(state) {
    var clean = sanitizeCasaState(state);
    clean.capturas = clean.capturas.map(function (c) {
      var copy = Object.assign({}, c);
      delete copy.photoData;
      return copy;
    });
    return scrubSecrets(clean);
  }
  function validateCasaImport(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj))
      return 'Arquivo inválido: não é um JSON da Casa.';
    if (obj.format !== CASA_FORMAT && !Array.isArray(obj.capturas) &&
        !Array.isArray(obj.eventos))
      return 'Arquivo inválido: não reconheci capturas nem eventos da Casa.';
    return '';
  }

  /* ---------- captura rápida: organizar com prévia ----------
     Devolve a captura atualizada + o estado novo da área de destino
     (cópia; quem chama grava local e sincroniza a gaveta da área).
     Destinos: item de lista, ficha de documento, cuidado da casa ou
     só arquivar como nota. Nada é inventado além do registro pedido. */
  function organizeCapture(capture, destino, src, opts) {
    opts = opts || {};
    var now = Number(opts.now) || Date.now();
    var cap = sanitizeCapture(capture);
    if (!cap) return { error: 'Captura vazia.' };
    var title = cap.text.split('\n')[0].slice(0, 300);
    var noteParts = [cap.note, cap.link ? 'Link: ' + cap.link : '',
      cap.photoName ? 'Foto guardada na captura da Casa: ' + cap.photoName : '']
      .filter(Boolean);
    var result = { destino: destino, recordId: '', preview: '', area: 'casa',
      targetState: null };
    function clone(v) { return JSON.parse(JSON.stringify(obj(v))); }

    if (destino === 'lista') {
      var listas = clone(src.listas);
      listas.lists = arr(listas.lists); listas.items = arr(listas.items);
      var list = listas.lists.filter(function (l) {
        return l && !l.deleted && l.id === opts.listId;
      })[0];
      if (!list) {
        list = listas.lists.filter(function (l) {
          return l && !l.deleted && normText(l.name) === 'capturas da casa';
        })[0];
      }
      if (!list) {
        list = { id: uid(), name: 'Capturas da casa', templateId: 'checklist',
          icon: '📋', color: '', templateSnapshot: null, owner: 'casa',
          tags: [], favorite: false, archived: false,
          order: listas.lists.length, deleted: false,
          createdAt: now, updatedAt: now };
        listas.lists.push(list);
      }
      var item = { id: uid(), listId: list.id, title: title, done: false,
        doneAt: 0, priority: 0, tags: [], owner: 'casa',
        note: noteParts.join('\n'), link: cap.link, fields: {}, links: {},
        order: listas.items.length, history: [], deleted: false,
        createdAt: now, updatedAt: now };
      listas.items.push(item);
      listas.updatedAt = now;
      result.area = 'listas'; result.targetState = listas;
      result.recordId = item.id;
      result.preview = 'Item “' + title + '” na lista “' + list.name + '”.';
    } else if (destino === 'documento') {
      var docs = clone(src.documentos);
      docs.documents = arr(docs.documents);
      var doc = { id: uid(), name: title.slice(0, 200), categoryId: 'cat-outros',
        type: 'documento', tags: [], relatedItem: '', brandModel: '',
        serialNumber: '', supplier: '', purchaseDate: '', value: null,
        warrantyStart: '', warrantyEnd: '', warrantyCoverage: '',
        expiresAt: '', physicalLocation: '', nfceKey: '',
        notes: noteParts.join('\n'), links: {}, relations: [],
        attachments: [],
        externalLinks: cap.link && /^https?:\/\//i.test(cap.link)
          ? [{ id: uid(), title: title.slice(0, 200), url: cap.link,
              deleted: false, createdAt: now, updatedAt: now }] : [],
        deleted: false, trashedAt: 0, createdAt: now, updatedAt: now };
      docs.documents.push(doc);
      docs.updatedAt = now;
      result.area = 'documentos'; result.targetState = docs;
      result.recordId = doc.id;
      result.preview = 'Ficha “' + doc.name + '” em Documentos (categoria Outros).';
    } else if (destino === 'cuidado') {
      var saude = clone(homeCare(src));
      saude.cares = arr(saude.cares);
      var care = { id: uid(), name: title.slice(0, 160), type: 'Limpeza',
        room: s(opts.room, 80), equipmentId: '', lastDone: '', nextDate: '',
        recurrence: { kind: 'unica' }, usualWho: '', estimatedCost: null,
        notes: noteParts.join('\n'), archived: false, deleted: false,
        createdAt: now, updatedAt: now };
      saude.cares.push(care);
      saude.updatedAt = now;
      result.area = 'manutencao'; result.targetState = saude;
      result.recordId = care.id;
      result.preview = 'Cuidado “' + care.name + '” na Manutenção da casa, ainda sem data.';
    } else if (destino === 'arquivar') {
      result.preview = 'Captura arquivada como nota na Casa.';
    } else {
      return { error: 'Destino desconhecido: ' + destino };
    }
    result.capture = Object.assign({}, cap, {
      status: destino === 'arquivar' ? 'arquivada' : 'organizada',
      destino: destino, destinoArea: result.area,
      destinoId: result.recordId, organizedAt: now, updatedAt: now
    });
    return result;
  }

  /* ---------- papéis da casa (hierarquia vigente) ---------- */
  var ROLE_LABEL = { supremo: 'Supremo', admin: 'Admin', moderador: 'Moderador',
    usuario: 'Usuário', convidado: 'Convidado' };
  var ROLE_DESC = {
    supremo: 'tudo na casa, exceto remover/rebaixar o outro supremo',
    admin: 'gerencia moderadores e abaixo; só um supremo remove',
    moderador: 'gerencia usuários e convidados, convida e aprova acesso',
    usuario: 'usa a casa e adiciona/edita; não gerencia pessoas',
    convidado: 'vê o básico da casa, sem gerenciar pessoas nem apagar'
  };
  function roleInfo(role, guestMode) {
    var known = ROLE_LABEL[role] ? role : '';
    var isGuest = !!guestMode || known === 'convidado';
    var canManagePeople = ['supremo', 'admin', 'moderador'].includes(known);
    return {
      role: known, label: known ? ROLE_LABEL[known] : 'Papel não identificado',
      desc: known ? ROLE_DESC[known]
        : 'entre pelo hub para a casa reconhecer o seu papel',
      guestMode: !!guestMode, readOnly: isGuest,
      can: {
        verResumo: true, buscar: true,
        capturar: !isGuest, organizar: !isGuest, relatorio: !isGuest,
        apagar: !isGuest, backup: !isGuest,
        gerenciarPessoas: canManagePeople && !guestMode
      },
      pode: isGuest
        ? ['Ver o resumo “hoje na casa”', 'Buscar na casa (somente leitura)',
           'Ver a emergência, se ela existir']
        : ['Ver o resumo e buscar na casa', 'Guardar capturas e organizar',
           'Gerar o relatório da casa', 'Registrar e exportar backup'],
      naoPode: isGuest
        ? ['Gerenciar pessoas', 'Apagar registros', 'Organizar capturas',
           'Gerar relatório ou backup']
        : (canManagePeople ? [] : ['Gerenciar pessoas'])
    };
  }

  /* ---------- selo de backup ----------
     Último backup conhecido = o mais novo entre registros da Casa
     (manual/exportação) e o último pulso/sincronização das gavetas
     que a tela conseguiu ler (fontesMeta: {area: updated_at ISO}). */
  function backupSeal(casaState, fontesMeta) {
    var candidates = [];
    live(obj(casaState).backups).forEach(function (b) {
      candidates.push({ at: Number(b.at) || 0, kind: b.kind,
        label: b.kind === 'exportacao' ? 'backup exportado'
          : b.kind === 'relatorio' ? 'relatório gerado' : 'backup registrado' });
    });
    Object.keys(obj(fontesMeta)).forEach(function (area) {
      var at = Date.parse(fontesMeta[area] || '');
      if (at > 0) candidates.push({ at: at, kind: 'pulso',
        label: 'última sincronização conhecida (' +
          (AREA_BY_ID[area] ? AREA_BY_ID[area].label : area) + ')' });
    });
    candidates.sort(function (a, b) { return b.at - a.at; });
    var last = candidates[0] || null;
    return { last: last, known: !!last,
      text: last
        ? 'Backup/pulso: ' + last.label + ' em ' +
          new Date(last.at).toLocaleString('pt-BR')
        : 'Backup/pulso: nenhum registro conhecido ainda neste aparelho' };
  }

  return {
    AREAS: AREAS, AREA_BY_ID: AREA_BY_ID, CATEGORIES: CATEGORIES,
    CATEGORY_BY_ID: CATEGORY_BY_ID, REPORT_FORMATS: REPORT_FORMATS,
    FORMAT_BY_ID: FORMAT_BY_ID, ALL_FORMAT_IDS: ALL_FORMAT_IDS,
    CASA_FORMAT: CASA_FORMAT, ROLE_LABEL: ROLE_LABEL, ROLE_DESC: ROLE_DESC,
    normText: normText, isoOf: isoOf, isoOk: isoOk, toIso: toIso,
    addDays: addDays, addMonths: addMonths, diffDays: diffDays,
    dateLabel: dateLabel, moneyLabel: moneyLabel, uid: uid,
    scrubSecrets: scrubSecrets, redactText: redactText,
    categoryRows: categoryRows, allRecords: allRecords,
    searchHouse: searchHouse, todaySummary: todaySummary,
    timelineEvents: timelineEvents,
    previewCounts: previewCounts, buildReport: buildReport,
    periodLabel: periodLabel, reportBaseName: reportBaseName,
    categoryCsv: categoryCsv, reportCsvFiles: reportCsvFiles,
    crc32: crc32, zipStore: zipStore, utf8: utf8,
    reportToJson: reportToJson, reportToXml: reportToXml,
    reportToMarkdown: reportToMarkdown, reportToText: reportToText,
    reportTextLines: reportTextLines, reportHtml: reportHtml,
    xlsxFromReport: xlsxFromReport, docxFromReport: docxFromReport,
    pdfFromReport: pdfFromReport, formatFiles: formatFiles,
    resolveDownload: resolveDownload,
    sanitizeCasaState: sanitizeCasaState, mergeCasaStates: mergeCasaStates,
    casaSyncPayload: casaSyncPayload, validateCasaImport: validateCasaImport,
    sanitizeCapture: sanitizeCapture, organizeCapture: organizeCapture,
    roleInfo: roleInfo, backupSeal: backupSeal
  };
});
