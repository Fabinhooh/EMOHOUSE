// EMOHOUSE — tema claro (padrão) / escuro, lembrado no aparelho.
// Lua/sol alterna no hub e nas áreas; delegação de clique para funcionar
// mesmo se o botão for recriado depois do carregamento.
(function () {
  var KEY = 'emohouse_theme';
  var MOON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var SUN = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  function migrate(v) { return (v === 'dark' || v === 'bw' || v === 'black') ? 'dark' : 'light'; }
  function current() {
    try {
      var saved = localStorage.getItem(KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      // Sem escolha no hub: respeita uma escolha antiga das áreas
      // (escuro/preto -> Escuro; azul/verde/claro -> Claro).
      // Nada guardado em lugar nenhum: Claro, o padrão.
      var legacy = localStorage.getItem('sf_theme') || localStorage.getItem('theme');
      return legacy ? migrate(legacy) : 'light';
    } catch (e) { return 'light'; }
  }
  function paint(t) {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.innerHTML = t === 'dark' ? SUN : MOON;
      b.setAttribute('aria-label', t === 'dark' ? 'Usar tema claro' : 'Usar tema escuro');
      b.setAttribute('aria-pressed', String(t === 'dark'));
    });
    document.querySelectorAll('[data-theme-choice]').forEach(function (b) {
      var on = b.getAttribute('data-theme-choice') === t;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-on', on);
    });
  }
  function apply(t) {
    t = t === 'dark' ? 'dark' : 'light';
    try {
      // Uma escolha só para todas as áreas: as chaves históricas
      // (Estoque/Finanças) espelham o mesmo Claro/Escuro, sem variação.
      localStorage.setItem(KEY, t);
      localStorage.setItem('theme', t);
      localStorage.setItem('sf_theme', t);
    } catch (e) {}
    paint(t);
    try { document.dispatchEvent(new CustomEvent('emohouse-theme', { detail: t })); } catch (e) {}
    return t;
  }
  function toggle() { return apply(current() === 'dark' ? 'light' : 'dark'); }
  // Padrão: Claro, antes da primeira seleção. Só muda quando a pessoa
  // escolhe nas Configurações do perfil (ou no atalho lua/sol).
  try { apply(current()); } catch (e) { paint(current()); }
  document.addEventListener('DOMContentLoaded', function () { paint(current()); });
  document.addEventListener('click', function (ev) {
    var c = ev.target && ev.target.closest ? ev.target.closest('[data-theme-choice]') : null;
    if (c) { ev.preventDefault(); apply(c.getAttribute('data-theme-choice')); return; }
    var b = ev.target && ev.target.closest ? ev.target.closest('[data-theme-toggle]') : null;
    if (b) { ev.preventDefault(); toggle(); }
  });
  window.addEventListener('storage', function (ev) {
    if (ev.key === KEY) paint(current());
  });
  window.EMOHOUSE_THEME = { current: current, apply: apply, toggle: toggle };
})();
