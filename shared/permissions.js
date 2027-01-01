// EMOHOUSE — permissões por papel (hierarquia da casa).
// Script clássico, sem dependência. Carregar no <head> de cada área/hub:
//   <script src="../shared/permissions.js" data-area="estoque"></script>
//   <script src="shared/permissions.js" data-area="hub"></script> (no hub)
//
// Hierarquia (house_members.role):
//   supremo(5) > admin(4) > moderador(3) > usuario(2) > convidado(1)
//
// Matriz fechada:
// - Áreas sensíveis p/ convidado (sem acesso): financas, documentos,
//   saude, arquivos. Automações: convidado vê, mas não executa nem edita.
// - Convidado (autenticado): somente leitura nas demais áreas; não
//   adiciona/edita/apaga/exporta/importa.
// - Usuario: usa/adiciona/edita/exporta/executa; apagar só item próprio
//   marcado data-own="1" (gavetas JSON únicas não identificam autor na
//   maioria das áreas, então apagar fica moderador+); não gerencia pessoas.
// - Moderador/admin/supremo: tudo nas áreas (inclusive gerenciar pessoas).
// - Papel desconhecido (offline/sem SQL/erro): fail-open como hoje, para
//   não travar Fábio/Bruna/Dollinho; usa o cache do último papel conhecido
//   por user.id (localStorage 'emohouse_role_cache') quando houver.
// - Convidado sem login (window.EMOHOUSE_GUEST, dados isolados locais):
//   NÃO restringir — ele só mexe nos dados isolados dele.
//
// Defesa em camadas: esta UI + guarda de fetch aqui; RLS no servidor em
// schema-supabase-permissoes-parte*.sql; edge function de automações
// recusa convidado em escrita/execução.
(function () {
  'use strict';

  /* ---------------- lógica pura (testável em Node) ---------------- */

  var RANK = { supremo: 5, admin: 4, moderador: 3, usuario: 2, convidado: 1 };
  var SENSITIVE_AREAS = ['financas', 'documentos', 'saude', 'arquivos'];
  var ACTIONS = ['read', 'write', 'delete', 'export', 'execute', 'managePeople'];

  function normalizeRole(role) {
    if (typeof role !== 'string') return null;
    var r = role.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(RANK, r) ? r : null;
  }
  function rankOf(role) {
    var r = normalizeRole(role);
    return r ? RANK[r] : 0;
  }
  function isSensitiveArea(area) {
    return SENSITIVE_AREAS.indexOf(String(area || '').toLowerCase()) !== -1;
  }

  // canFor(role, area, action[, opts]) — opts.own=true p/ item próprio.
  // Papel desconhecido (null/vazio/não reconhecido): fail-open (true).
  function canFor(role, area, action, opts) {
    var r = normalizeRole(role);
    if (!r) return true; // desconhecido: não travar quem já usava
    var rank = RANK[r];
    if (rank >= 3) return true; // moderador/admin/supremo: tudo
    if (r === 'convidado') {
      if (action === 'read') return !isSensitiveArea(area);
      return false; // write/delete/export/execute/managePeople
    }
    // usuario
    if (action === 'delete') return !!(opts && opts.own);
    if (action === 'managePeople') return false;
    return ACTIONS.indexOf(action) !== -1; // read/write/export/execute
  }

  function normalizeText(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Rótulos que mexem em dados (botões/links). Inclui tokens comuns de
  // data-action em inglês. Verbos seguros no início (ver/abrir/voltar…)
  // vencem, exceto quando há palavra de apagar junto.
  var DELETE_RE = /\b(exclu\w*|apag\w*|remov\w*|zerar|zere|esvazi\w*|delete|remove)\b/;
  var MUTATING_RE = new RegExp(
    '\\b(adicion\\w*|nov[oa]s?|edit\\w*|exclu\\w*|apag\\w*|remov\\w*|salv\\w*|' +
    'import\\w*|export\\w*|zerar|zere|limp\\w*|arquiv\\w*|registr\\w*|lanc\\w*|' +
    'criar|crie|criando|envi\\w*|upload|anex\\w*|execut\\w*|ligar|ligue|' +
    'desligar|desligue|esvazi\\w*|add|new|delete|remove|save|create)\\b'
  );
  var SAFE_START_RE = /^(ver|abrir|voltar|fechar|cancelar|buscar|pesquisar|favoritar|fixar|entrar|sair|ajuda|detalhes|historico)\b/;

  function isDeleteLabel(text) {
    return DELETE_RE.test(normalizeText(text));
  }
  function isMutatingLabel(text) {
    var t = normalizeText(text);
    if (!t) return false;
    if (SAFE_START_RE.test(t) && !DELETE_RE.test(t)) return false;
    return MUTATING_RE.test(t);
  }

  // Campo de busca (não desabilitar p/ convidado): aceita objeto puro
  // {type, placeholder, ariaLabel, name, id} ou elemento do DOM.
  function fieldInfo(el) {
    if (!el) return {};
    if (typeof el.getAttribute === 'function') {
      return {
        type: (el.getAttribute('type') || '').toLowerCase(),
        placeholder: el.getAttribute('placeholder') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        name: el.getAttribute('name') || '',
        id: el.id || ''
      };
    }
    return {
      type: String(el.type || '').toLowerCase(),
      placeholder: el.placeholder || '',
      ariaLabel: el.ariaLabel || el['aria-label'] || '',
      name: el.name || '',
      id: el.id || ''
    };
  }
  function isSearchField(el) {
    var f = fieldInfo(el);
    if (f.type === 'search') return true;
    var hay = normalizeText([f.placeholder, f.ariaLabel, f.name, f.id].join(' '));
    return /\b(buscar|pesquisar|busca|pesquisa|search)\b/.test(hay);
  }
  function isPinOrLoginField(el) {
    var f = fieldInfo(el);
    if (f.type === 'password') return true;
    var hay = normalizeText([f.placeholder, f.ariaLabel, f.name, f.id].join(' '));
    return /\b(pin|senha|login|e-?mail|usuario|password)\b/.test(hay);
  }

  // Decisão pura da guarda de fetch.
  // Retorna {block:boolean, reason:string|null}.
  function fetchGuardDecision(role, method, url, guestNoLogin) {
    var pass = { block: false, reason: null };
    if (guestNoLogin) return pass; // dados isolados locais: não restringir
    var r = normalizeRole(role);
    if (!r || RANK[r] >= 3) return pass; // desconhecido/moderador+: passa
    var m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return pass;
    var u = String(url || '');
    if (u.indexOf('/auth/v1/') !== -1) return pass; // login/refresh sempre
    var isData = u.indexOf('/rest/v1/') !== -1 ||
      u.indexOf('/storage/v1/') !== -1 ||
      u.indexOf('/functions/v1/') !== -1;
    if (!isData) return pass;
    if (r === 'convidado') {
      return { block: true, reason: 'convidado somente leitura' };
    }
    // usuario: só DELETE em rest/storage (functions = executar comando)
    if (r === 'usuario' && m === 'DELETE' &&
        (u.indexOf('/rest/v1/') !== -1 || u.indexOf('/storage/v1/') !== -1)) {
      return { block: true, reason: 'usuario não apaga no servidor' };
    }
    return pass;
  }

  var pure = {
    RANK: RANK,
    SENSITIVE_AREAS: SENSITIVE_AREAS,
    ACTIONS: ACTIONS,
    normalizeRole: normalizeRole,
    rankOf: rankOf,
    isSensitiveArea: isSensitiveArea,
    canFor: canFor,
    normalizeText: normalizeText,
    isMutatingLabel: isMutatingLabel,
    isDeleteLabel: isDeleteLabel,
    isSearchField: isSearchField,
    isPinOrLoginField: isPinOrLoginField,
    fetchGuardDecision: fetchGuardDecision
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pure;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ---------------- navegador ---------------- */

  var CFG = {
    url: 'https://edjbkmygbmwgpzegwdvl.supabase.co',
    publishableKey: 'sb_publishable_z77XGpTHoXz8FkFANRYCtA_7A9DQ9fD'
  };
  var scriptTag = document.currentScript;
  var area = ((scriptTag && scriptTag.getAttribute('data-area')) || '')
    .trim().toLowerCase();

  var currentRole = null; // null = desconhecido (fail-open)
  var currentHouseId = null;

  function readSession() {
    try {
      var s = JSON.parse(localStorage.getItem('emohouse_session') || 'null');
      return (s && s.user && s.user.id) ? s : null;
    } catch (e) { return null; }
  }
  function isGuestNoLogin() {
    if (readSession()) return false;
    if (window.EMOHOUSE_GUEST === true) return true;
    try {
      var g = sessionStorage.getItem('emohouse_guest') || '';
      return g === area || g === 'hub';
    } catch (e) { return false; }
  }
  function readCache(userId) {
    try {
      var cache = JSON.parse(localStorage.getItem('emohouse_role_cache') || 'null');
      var entry = cache && cache[userId];
      if (entry && normalizeRole(entry.role)) return entry;
    } catch (e) { /* sem cache */ }
    return null;
  }
  function writeCache(userId, role, houseId) {
    try {
      var cache = JSON.parse(localStorage.getItem('emohouse_role_cache') || 'null');
      if (!cache || typeof cache !== 'object') cache = {};
      if (role) cache[userId] = { role: role, houseId: houseId || null, at: Date.now() };
      else delete cache[userId];
      localStorage.setItem('emohouse_role_cache', JSON.stringify(cache));
    } catch (e) { /* armazenamento indisponível */ }
  }

  // Cache primeiro: guarda de fetch e UI já agem antes da rede responder.
  var session0 = readSession();
  if (session0 && !isGuestNoLogin()) {
    var cached0 = readCache(session0.user.id);
    if (cached0) {
      currentRole = normalizeRole(cached0.role);
      currentHouseId = cached0.houseId || null;
    }
  }

  /* Guarda de fetch: instalada já, decide pelo papel do momento. */
  var originalFetch = window.fetch ? window.fetch.bind(window) : null;
  if (originalFetch && !window.__emohousePermFetchGuard) {
    window.__emohousePermFetchGuard = true;
    window.fetch = function (input, init) {
      try {
        var url = '';
        var method = 'GET';
        if (typeof input === 'string') url = input;
        else if (input && typeof input.url === 'string') {
          url = input.url;
          method = input.method || method;
        } else if (input) url = String(input);
        if (init && init.method) method = init.method;
        var decision = fetchGuardDecision(
          currentRole, method, url, isGuestNoLogin());
        if (decision.block) {
          return Promise.resolve(new Response(JSON.stringify({
            code: 'emohouse_readonly',
            message: 'Seu papel nesta casa não permite esta alteração.'
          }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          }));
        }
      } catch (e) { /* na dúvida, não quebrar a área */ }
      return originalFetch(input, init);
    };
  }

  /* Busca do papel (GET passa sempre; erro = desconhecido fail-open). */
  var ready = (function () {
    var session = readSession();
    if (!session || isGuestNoLogin() || !originalFetch) {
      return Promise.resolve(currentRole);
    }
    var url = CFG.url + '/rest/v1/house_members?select=house_id,role' +
      '&user_id=eq.' + encodeURIComponent(session.user.id);
    return originalFetch(url, {
      headers: {
        apikey: CFG.publishableKey,
        Authorization: 'Bearer ' + (session.access_token || '')
      }
    }).then(function (res) {
      if (!res.ok) return null; // ex.: coluna role ainda sem SQL
      return res.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) return currentRole; // erro: fica o cache
      if (rows.length === 0) {
        currentRole = null;
        currentHouseId = null;
        writeCache(session.user.id, null);
        return currentRole;
      }
      // Casa única na prática; se houver mais de um vínculo, vale o papel
      // mais restritivo (convidado em qualquer casa não ganha escrita).
      var best = null;
      rows.forEach(function (row) {
        var r = normalizeRole(row && row.role);
        if (r && (!best || RANK[r] < RANK[best.role])) {
          best = { role: r, houseId: row.house_id || null };
        }
      });
      if (best) {
        currentRole = best.role;
        currentHouseId = best.houseId;
        writeCache(session.user.id, best.role, best.houseId);
      }
      return currentRole;
    }).catch(function () {
      return currentRole; // offline: cache ou desconhecido
    });
  })();

  /* ---------------- UI ---------------- */

  var bannerEl = null;
  var overlayEl = null;
  var observer = null;
  var debounceTimer = null;

  function hideEl(el) {
    if (el.getAttribute('data-perm-hidden') === '1') return;
    el.__permPrevDisplay = el.style.display || '';
    el.style.display = 'none';
    el.setAttribute('data-perm-hidden', '1');
  }
  function disableEl(el) {
    if (el.getAttribute('data-perm-disabled') === '1') return;
    el.__permPrevDisabled = !!el.disabled;
    el.disabled = true;
    el.setAttribute('data-perm-disabled', '1');
  }
  function restoreAll() {
    document.querySelectorAll('[data-perm-hidden="1"]').forEach(function (el) {
      el.style.display = el.__permPrevDisplay || '';
      el.removeAttribute('data-perm-hidden');
    });
    document.querySelectorAll('[data-perm-disabled="1"]').forEach(function (el) {
      el.disabled = !!el.__permPrevDisabled;
      el.removeAttribute('data-perm-disabled');
    });
    if (bannerEl) { bannerEl.remove(); bannerEl = null; }
    if (overlayEl) { overlayEl.remove(); overlayEl = null; }
    if (document.body) document.body.removeAttribute('data-perm-blocked');
  }

  function controlLabel(el) {
    // Rótulo explícito manda; texto visível só se curto (botão de ação),
    // para não esconder card/item grande que apenas menciona a palavra.
    var explicit = [
      el.getAttribute('aria-label') || '',
      el.getAttribute('title') || '',
      el.getAttribute('data-action') || ''
    ].join(' ').trim();
    if (explicit) return explicit.replace(/\s+/g, ' ').slice(0, 160);
    var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return text.length <= 80 ? text : '';
  }
  function inOwnUi(el) {
    return !!(el.closest && el.closest('[data-perm-ui]'));
  }

  function ensureBanner() {
    if (bannerEl && document.body.contains(bannerEl)) return;
    bannerEl = document.createElement('div');
    bannerEl.setAttribute('data-perm-ui', 'banner');
    bannerEl.setAttribute('role', 'status');
    bannerEl.style.cssText =
      'position:sticky;top:0;z-index:70;padding:10px 14px;margin:0 0 12px;' +
      'border-radius:14px;background:#eef2ff;color:#3730a3;' +
      'border:1px solid #c7d2fe;font-weight:700;font-size:14px;' +
      'font-family:inherit;line-height:1.4';
    bannerEl.textContent = area === 'automacoes'
      ? 'Você está como convidado: pode ver as automações, mas não ' +
        'executar comandos/cenas nem editar.'
      : 'Você está como convidado: somente leitura nesta área. ' +
        'Para adicionar ou editar, peça a um membro da casa.';
    document.body.insertBefore(bannerEl, document.body.firstChild);
  }

  function ensureOverlay() {
    document.body.setAttribute('data-perm-blocked', area);
    if (overlayEl && document.body.contains(overlayEl)) return;
    overlayEl = document.createElement('div');
    overlayEl.setAttribute('data-perm-ui', 'overlay');
    overlayEl.setAttribute('role', 'alertdialog');
    overlayEl.setAttribute('aria-label', 'Área restrita a membros da casa');
    overlayEl.style.cssText =
      'position:fixed;inset:0;z-index:9999;background:#f8fafc;color:#0f172a;' +
      'display:flex;flex-direction:column;padding:24px 20px;' +
      'padding-bottom:calc(20px + env(safe-area-inset-bottom));' +
      'font-family:inherit;box-sizing:border-box';
    var title = document.createElement('h1');
    title.textContent = 'Área restrita a membros';
    title.style.cssText = 'font-size:24px;margin:32px 0 12px';
    var text = document.createElement('p');
    text.textContent = 'Você entrou como convidado e esta área guarda ' +
      'informações privadas da casa, então ela fica só para membros. ' +
      'Nas outras áreas você pode ver tudo, sem alterar nada.';
    text.style.cssText = 'font-size:16px;line-height:1.55;color:#334155;margin:0';
    var back = document.createElement('a');
    back.href = '../';
    back.textContent = 'Voltar ao hub';
    back.style.cssText =
      'margin-top:auto;display:block;text-align:center;padding:16px;' +
      'border-radius:16px;background:#4f46e5;color:#fff;font-weight:800;' +
      'font-size:17px;text-decoration:none;min-height:44px;box-sizing:border-box';
    overlayEl.appendChild(title);
    overlayEl.appendChild(text);
    overlayEl.appendChild(back);
    document.body.appendChild(overlayEl);
  }

  function applyHubCards() {
    document.querySelectorAll('.area-wrap[data-area]').forEach(function (wrap) {
      var cardArea = (wrap.getAttribute('data-area') || '').toLowerCase();
      if (!isSensitiveArea(cardArea)) return;
      if (wrap.getAttribute('data-perm-restricted') === '1') return;
      wrap.setAttribute('data-perm-restricted', '1');
      var link = wrap.querySelector('a.area, a[href]');
      if (link) {
        link.setAttribute('aria-disabled', 'true');
        link.style.opacity = '0.55';
        link.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          ensureBanner();
          if (bannerEl) {
            bannerEl.textContent = 'Área restrita a membros da casa: ' +
              'como convidado, você pode ver as outras áreas.';
            bannerEl.scrollIntoView({ block: 'nearest' });
          }
        }, true);
      }
      var badge = document.createElement('span');
      badge.setAttribute('data-perm-ui', 'badge');
      badge.textContent = 'Restrito';
      badge.style.cssText =
        'display:inline-block;margin:6px 0 0;padding:2px 10px;' +
        'border-radius:999px;background:#e2e8f0;color:#475569;' +
        'font-size:12px;font-weight:800';
      (link || wrap).appendChild(badge);
    });
  }

  function applyUi() {
    if (!document.body) return;
    if (isGuestNoLogin() || !currentRole || RANK[currentRole] >= 3) {
      restoreAll();
      return;
    }
    if (currentRole === 'convidado') {
      if (area === 'hub') { applyHubCards(); return; }
      if (isSensitiveArea(area)) { ensureOverlay(); return; }
      ensureBanner();
      document.querySelectorAll('button, a, [role="button"]').forEach(function (el) {
        if (inOwnUi(el) || el.hasAttribute('data-perm-keep')) return;
        if (isMutatingLabel(controlLabel(el))) hideEl(el);
      });
      document.querySelectorAll('input, select, textarea').forEach(function (el) {
        if (inOwnUi(el) || el.hasAttribute('data-perm-keep')) return;
        var type = (el.getAttribute('type') || '').toLowerCase();
        if (type === 'hidden' || type === 'file') {
          if (type === 'file') disableEl(el);
          return;
        }
        if (isSearchField(el) || isPinOrLoginField(el)) return;
        disableEl(el);
      });
      return;
    }
    if (currentRole === 'usuario') {
      if (area === 'hub') return;
      document.querySelectorAll('button, a, [role="button"]').forEach(function (el) {
        if (inOwnUi(el) || el.hasAttribute('data-perm-keep')) return;
        if (el.getAttribute('data-own') === '1' ||
            (el.closest && el.closest('[data-own="1"]'))) return;
        if (isDeleteLabel(controlLabel(el))) hideEl(el);
      });
    }
  }

  function scheduleApply() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(applyUi, 150);
  }
  function startUi() {
    applyUi();
    if (typeof MutationObserver !== 'undefined' && document.body && !observer) {
      observer = new MutationObserver(scheduleApply);
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startUi);
  } else {
    startUi();
  }
  // Papel confirmado pela rede pode apertar ou soltar a UI (cache velho).
  ready.then(function () { scheduleApply(); });

  window.EMOHOUSE_PERMS = {
    area: area,
    role: function () { return currentRole; },
    rank: function () { return rankOf(currentRole); },
    houseId: function () { return currentHouseId; },
    ready: ready,
    can: function (action, opts) {
      if (isGuestNoLogin()) return true;
      return canFor(currentRole, area, action, opts);
    },
    isReadOnly: function () {
      return !isGuestNoLogin() && currentRole === 'convidado';
    },
    isSensitiveBlocked: function () {
      return !isGuestNoLogin() && currentRole === 'convidado' &&
        isSensitiveArea(area);
    },
    SENSITIVE_AREAS: SENSITIVE_AREAS.slice(),
    RANK: Object.assign({}, RANK),
    canFor: canFor
  };
})();
