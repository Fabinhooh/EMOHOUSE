// EMOHOUSE — Ajustes/Configurações por categorias (Hub 3.67).
// Lista de categorias na zona do polegar; tocar abre só aquela categoria,
// com voltar para a lista. Abertura direta: quem chama passa `initial`.
// Não muda IDs/handlers/dados: só mostra/esconde painéis já montados.
(function () {
  'use strict';
  var ICONS = {
    perfil: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    aparencia: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
    inicial: '<path d="m3 10.5 9-7 9 7"/><path d="M5 9.5V21h14V9.5"/>',
    casa: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 2.9-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 14.9c1.9.8 3 2.5 3 5.1"/>',
    dados: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    cofre: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.6"/>',
    historico: '<path d="M3.5 12a8.5 8.5 0 1 1 2.5 6"/><path d="M3.5 12H8m-4.5 0 1-4.5"/><path d="M12 8v4.5l3 2"/>',
    clima: '<path d="M17.5 18.5a4.5 4.5 0 0 0 .4-9A6 6 0 0 0 6.2 11 4 4 0 0 0 7 18.5z"/>',
    sensores: '<path d="M12 20h.01"/><path d="M8.5 16.5a5 5 0 0 1 7 0M5.5 13a9.5 9.5 0 0 1 13 0M2.8 9.6a14 14 0 0 1 18.4 0"/>',
    backup: '<path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    zerar: '<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/>',
    outros: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.outros) + '</svg>';
  }
  // root: .modal-card; categories: [{id,title,desc,icon,panel}]
  // opts: {title, initial, backLabel}
  function enhance(root, categories, opts) {
    opts = opts || {};
    var baseTitle = opts.title || 'Ajustes';
    var head = root.querySelector('.modal-head');
    var titleEl = head ? head.querySelector('h2') : null;
    var nav = document.createElement('div');
    nav.className = 'settings-cat-list';
    nav.setAttribute('role', 'list');
    nav.setAttribute('aria-label', baseTitle + ' por categoria');
    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'settings-cat-back hidden';
    back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>' +
      '<span>' + (opts.backLabel || baseTitle) + '</span>';
    back.setAttribute('aria-label', 'Voltar para as categorias de ' + baseTitle);
    if (head && titleEl) head.insertBefore(back, titleEl);
    else root.insertBefore(back, root.firstChild);
    if (head && head.nextSibling) root.insertBefore(nav, head.nextSibling);
    else root.appendChild(nav);

    var byId = {};
    categories.forEach(function (cat) {
      byId[cat.id] = cat;
      cat.panel.classList.add('settings-cat-panel');
      cat.panel.dataset.settingsCat = cat.id;
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'settings-cat-item';
      item.setAttribute('role', 'listitem');
      item.dataset.settingsCatItem = cat.id;
      item.innerHTML = '<span class="settings-cat-ico">' + icon(cat.icon || cat.id) + '</span>' +
        '<span class="settings-cat-text"><b></b><small></small></span>' +
        '<span class="settings-cat-chev" aria-hidden="true">›</span>';
      item.querySelector('b').textContent = cat.title;
      item.querySelector('small').textContent = cat.desc || '';
      item.addEventListener('click', function () { show(cat.id, true); });
      nav.appendChild(item);
    });

    function show(id, focus) {
      var cat = byId[id];
      if (!cat) return showList(focus);
      nav.classList.add('hidden');
      back.classList.remove('hidden');
      categories.forEach(function (c) {
        c.panel.classList.toggle('hidden', c.id !== id);
      });
      if (titleEl) titleEl.textContent = cat.title;
      root.dataset.settingsCategory = id;
      root.scrollTop = 0;
      if (focus) { try { back.focus({ preventScroll: true }); } catch (e) {} }
    }
    function showList(focus) {
      nav.classList.remove('hidden');
      back.classList.add('hidden');
      categories.forEach(function (c) { c.panel.classList.add('hidden'); });
      if (titleEl) titleEl.textContent = baseTitle;
      delete root.dataset.settingsCategory;
      root.scrollTop = 0;
      if (focus) {
        var first = nav.querySelector('.settings-cat-item');
        if (first) { try { first.focus({ preventScroll: true }); } catch (e) {} }
      }
    }
    back.addEventListener('click', function () { showList(true); });
    if (opts.initial && byId[opts.initial]) show(opts.initial, false);
    else showList(false);
    return { show: show, showList: showList };
  }
  window.EMOHOUSE_SETTINGS_CATEGORIES = { enhance: enhance };
})();
