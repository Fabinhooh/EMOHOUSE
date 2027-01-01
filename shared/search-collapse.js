/* EMOHOUSE — busca recolhível (padrão único, Hub 3.58; seta invertida na 3.59 a pedido do Fábio).
   Recolhido por padrão: só lupa + campo + microfone (onde já existe) e a
   seta para cima. Expandido: os filtros aparecem e a seta vira para baixo.
   Filtro ativo diferente do padrão ganha selo com a contagem mesmo recolhido,
   para o estado nunca ficar escondido. Preferência recolhido/expandido é
   lembrada por área e por pessoa neste aparelho (sem Supabase novo).
   Uso: <div class="filterbar">…</div> é detectado sozinho; ou marque
   data-emo-search="chave" num bloco com a linha de busca e os filtros
   (painel opcional em [data-emo-filter-panel]). IDs/handlers não mudam. */
(function () {
  'use strict';
  if (window.__emoSearchCollapse) return;
  window.__emoSearchCollapse = true;

  var CSS = [
    '.emo-search-rowflex{display:flex;gap:8px;align-items:stretch;width:100%}',
    '.emo-search-rowflex>*:first-child{flex:1;min-width:0}',
    '.filterbar.emo-search{flex-wrap:wrap}',
    '.filterbar.emo-search>.emo-search-rowflex{flex:1 1 100%}',
    '.emo-search-toggle{position:relative;flex:none;width:48px;min-height:48px;border-radius:999px;border:1px solid var(--line,rgba(99,102,241,.25));background:var(--brand-soft,#eef2ff);color:var(--brand,#4f46e5);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;font-family:inherit}',
    '.emo-search-toggle:active{transform:scale(.96)}',
    '.emo-search-toggle svg{width:22px;height:22px;display:block;transition:transform .18s ease;transform:rotate(180deg)}',
    '.emo-search-toggle[aria-expanded="true"] svg{transform:rotate(360deg)}',
    '.emo-search-badge{position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#4f46e5;color:#fff;font-size:11px;font-weight:800;line-height:20px;text-align:center;box-shadow:0 4px 10px rgba(49,46,129,.35)}',
    '.emo-search-badge[hidden]{display:none}',
    '.emo-filter-panel{flex:1 1 100%;width:100%}',
    '.emo-filter-panel[hidden]{display:none!important}',
    '.filterbar .emo-filter-panel{display:flex;gap:8px;flex-wrap:wrap}',
    '.filterbar .emo-filter-panel[hidden]{display:none!important}',
    '.filterbar .emo-filter-panel>select{flex:1 1 30%;min-width:0}',
    '.filterbar .emo-filter-panel>.filter-grid{flex:1 1 100%;width:100%}',
    '@media(max-width:560px){.filterbar .emo-filter-panel>select{flex:1 1 40%}}',
    '.emo-details-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;margin-left:8px;border-radius:999px;background:#4f46e5;color:#fff;font-size:11px;font-weight:800;vertical-align:middle}',
    '.emo-details-badge[hidden]{display:none}',
    '.emo-voice-btn{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:0;background:var(--brand-soft,#eef2ff);color:var(--brand,#4f46e5);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}',
    '.emo-voice-btn svg{width:19px;height:19px;display:block}',
    '.emo-voice-btn.listening{background:#dc2626;color:#fff}',
    '.search-box.has-emo-voice input{padding-right:52px}',
    '@media (prefers-reduced-motion:reduce){.emo-search-toggle svg{transition:none}}'
  ].join('\n');
  var style = document.createElement('style');
  style.id = 'emo-search-collapse-css';
  style.textContent = CSS;
  document.head.appendChild(style);

  var DEFAULT_VALUES = { '': 1, manual: 1, all: 1, todas: 1, todos: 1, tudo: 1 };

  function personKey() {
    try {
      var n = sessionStorage.getItem('emohouse_person') || sessionStorage.getItem('inv_person_unlocked');
      if (n) return String(n).trim().toLowerCase();
      var remembered = JSON.parse(localStorage.getItem('emohouse_pin_remembered') || 'null');
      if (remembered && remembered.name) return String(remembered.name).trim().toLowerCase();
      var sess = JSON.parse(localStorage.getItem('emohouse_session') || 'null');
      var user = sess && sess.user;
      if (user && user.id) return String(user.id);
      if (user && user.email) return String(user.email).toLowerCase();
    } catch (e) {}
    return 'casa';
  }

  function areaKey(container) {
    var explicit = container.getAttribute('data-emo-search');
    if (explicit) return explicit;
    var parts = location.pathname.split('/').filter(Boolean);
    var area = parts.length && parts[parts.length - 1] !== 'index.html'
      ? parts[parts.length - 1] : (parts[parts.length - 2] || 'hub');
    return area + ':' + (container.id || 'busca');
  }

  function prefKey(container) {
    return 'emohouse-busca-aberta:' + areaKey(container) + ':' + personKey();
  }

  function activeCount(panel) {
    var count = 0;
    panel.querySelectorAll('select, input, textarea').forEach(function (el) {
      if (el.type === 'hidden' || el.type === 'search') return;
      if (el.type === 'checkbox' || el.type === 'radio') {
        if (el.checked && el.hasAttribute('data-emo-filter')) count++;
        return;
      }
      var v = String(el.value == null ? '' : el.value).trim().toLowerCase();
      if (!DEFAULT_VALUES[v]) count++;
    });
    panel.querySelectorAll('[data-emo-active-chip][aria-pressed="true"], .filter-chip.is-on[data-emo-active-chip]').forEach(function () { count++; });
    if (panel.id === 'shoppingQuickFilters') {
      panel.querySelectorAll('button.text-white').forEach(function () { count++; });
    }
    return count;
  }

  function makeBadge(cls) {
    var b = document.createElement('span');
    b.className = cls;
    b.hidden = true;
    b.setAttribute('aria-hidden', 'true');
    return b;
  }

  function paintBadge(badge, toggle, count) {
    badge.hidden = count === 0;
    badge.textContent = count > 9 ? '9+' : String(count);
    if (toggle) {
      toggle.setAttribute('aria-label', count
        ? 'Opções de filtro (' + count + (count === 1 ? ' filtro ativo' : ' filtros ativos') + ')'
        : 'Opções de filtro');
      toggle.title = count ? count + (count === 1 ? ' filtro ativo' : ' filtros ativos') : 'Filtros';
    }
  }

  function toast(msg) {
    if (typeof window.toast === 'function') { window.toast(msg); return; }
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  /* Microfone de ditado pt-BR para áreas cuja busca ainda não tinha
     (Prestadores, Manutenção da casa). O app não grava nem envia áudio: quem
     ouve é o reconhecimento do próprio navegador. */
  function addVoice(container) {
    if (!container.classList.contains('filterbar')) return;
    if (container.querySelector('.voice-btn, .emo-voice-btn')) return;
    var box = container.querySelector('.search-box');
    var input = box && box.querySelector('input[type="search"], input');
    if (!box || !input) return;
    box.classList.add('has-emo-voice');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'emo-voice-btn';
    btn.setAttribute('aria-label', 'Buscar por voz');
    btn.title = 'Buscar por voz';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    box.appendChild(btn);
    btn.addEventListener('click', function () {
      var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Recognition) {
        toast('Este navegador não oferece busca por voz aqui. A busca digitada continua valendo.');
        input.focus();
        return;
      }
      var rec = new Recognition();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      btn.classList.add('listening');
      rec.onresult = function (ev) {
        var text = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
        if (text) {
          input.value = text;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      };
      rec.onerror = function (ev) {
        if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) {
          toast('O microfone não foi autorizado neste navegador. A busca digitada continua valendo.');
        } else {
          toast('Não consegui ouvir agora. A busca digitada continua valendo.');
        }
      };
      rec.onend = function () { btn.classList.remove('listening'); };
      try { rec.start(); } catch (e) { btn.classList.remove('listening'); }
    });
  }

  function enhance(container) {
    if (!container || container.dataset.emoSearchDone) return;
    var row = container.querySelector(':scope > [data-emo-search-row], :scope > .search-row, :scope > .search-box');
    if (!row) return;
    var panel = container.querySelector(':scope > [data-emo-filter-panel]');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'emo-filter-panel';
      Array.prototype.slice.call(container.children).forEach(function (child) {
        if (child !== row) panel.appendChild(child);
      });
      container.appendChild(panel);
    } else {
      panel.classList.add('emo-filter-panel');
    }
    if (!panel.children.length && !panel.hasAttribute('data-emo-filter-panel')) return;
    container.dataset.emoSearchDone = '1';
    container.classList.add('emo-search');
    addVoice(container);

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'emo-search-toggle';
    toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg>';
    var badge = makeBadge('emo-search-badge');
    toggle.appendChild(badge);
    if (!panel.id) panel.id = 'emo-filter-panel-' + Math.random().toString(36).slice(2, 8);
    toggle.setAttribute('aria-controls', panel.id);

    var flex = document.createElement('div');
    flex.className = 'emo-search-rowflex';
    container.insertBefore(flex, row);
    flex.appendChild(row);
    flex.appendChild(toggle);
    container.appendChild(panel);

    var key = prefKey(container);
    var open = false;
    try { open = localStorage.getItem(key) === '1'; } catch (e) {}

    function apply() {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      paintBadge(badge, toggle, activeCount(panel));
    }
    toggle.addEventListener('click', function () {
      open = !open;
      try { localStorage.setItem(key, open ? '1' : '0'); } catch (e) {}
      apply();
    });
    ['change', 'input', 'click'].forEach(function (ev) {
      panel.addEventListener(ev, function () { setTimeout(apply, 0); });
    });
    apply();
    // Valores mudados por código (limpar filtros, restaurar estado) também
    // atualizam o selo, sem depender de evento.
    setInterval(function () { if (!document.hidden) paintBadge(badge, toggle, activeCount(panel)); }, 900);
  }

  /* Finanças: filtros já moram em <details> "Filtros" recolhido com seta;
     aqui só entra o selo de filtro ativo no resumo. */
  function enhanceDetails(details) {
    if (details.dataset.emoSearchDone) return;
    var summary = details.querySelector(':scope > summary');
    if (!summary || !/^\s*filtros\b/i.test(summary.textContent || '')) return;
    details.dataset.emoSearchDone = '1';
    var badge = makeBadge('emo-details-badge');
    summary.appendChild(badge);
    function apply() { paintBadge(badge, null, activeCount(details)); }
    ['change', 'input', 'click'].forEach(function (ev) {
      details.addEventListener(ev, function () { setTimeout(apply, 0); });
    });
    apply();
    setInterval(function () { if (!document.hidden) apply(); }, 900);
  }

  function run() {
    document.querySelectorAll('.filterbar, [data-emo-search]').forEach(enhance);
    document.querySelectorAll('details').forEach(enhanceDetails);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  window.EmoSearchCollapse = { refresh: run };
})();
