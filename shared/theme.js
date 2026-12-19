// EMOHOUSE — tema claro (padrão) / escuro, lembrado no aparelho.
// Lua/sol alterna no hub e nas áreas; delegação de clique para funcionar
// mesmo se o botão for recriado depois do carregamento.
(function () {
  var KEY = 'emohouse_theme';
  var MOON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var SUN = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  function current() {
    try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }
  function paint(t) {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.innerHTML = t === 'dark' ? SUN : MOON;
      b.setAttribute('aria-label', t === 'dark' ? 'Usar tema claro' : 'Usar tema escuro');
      b.setAttribute('aria-pressed', String(t === 'dark'));
    });
  }
  function apply(t) {
    t = t === 'dark' ? 'dark' : 'light';
    try {
      localStorage.setItem(KEY, t);
      localStorage.setItem('theme', t); // Estoque
      var sf = localStorage.getItem('sf_theme');
      if (t === 'dark') localStorage.setItem('sf_theme', 'dark');
      else if (sf === 'dark' || sf === 'bw' || sf === 'black') localStorage.setItem('sf_theme', 'light');
    } catch (e) {}
    paint(t);
    try { document.dispatchEvent(new CustomEvent('emohouse-theme', { detail: t })); } catch (e) {}
    return t;
  }
  function toggle() { return apply(current() === 'dark' ? 'light' : 'dark'); }
  // Padrão do hub: claro. Sem escolha guardada, nasce claro e alinha
  // as chaves históricas das áreas; escuro só se a pessoa alternar.
  try { if (!localStorage.getItem(KEY)) apply('light'); else paint(current()); }
  catch (e) { paint(current()); }
  document.addEventListener('DOMContentLoaded', function () { paint(current()); });
  document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('[data-theme-toggle]') : null;
    if (b) { ev.preventDefault(); toggle(); }
  });
  window.addEventListener('storage', function (ev) {
    if (ev.key === KEY) paint(current());
  });
  window.EMOHOUSE_THEME = { current: current, apply: apply, toggle: toggle };
})();
