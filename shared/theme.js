// EMOHOUSE — tema claro (padrão) / escuro, lembrado no aparelho.
// Ícone lua/sol alterna; a escolha vale para hub e áreas.
(function () {
  var KEY = 'emohouse_theme';
  function current() {
    try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }
  function apply(t) {
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
    try {
      localStorage.setItem(KEY, t);
      localStorage.setItem('theme', t); // Estoque
      var sf = localStorage.getItem('sf_theme');
      if (t === 'dark') localStorage.setItem('sf_theme', 'dark');
      else if (sf === 'dark' || sf === 'bw' || sf === 'black') localStorage.setItem('sf_theme', 'light');
    } catch (e) {}
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.textContent = t === 'dark' ? '☀️' : '🌙';
      b.setAttribute('aria-label', t === 'dark' ? 'Usar tema claro' : 'Usar tema escuro');
      b.setAttribute('aria-pressed', String(t === 'dark'));
    });
  }
  apply(current());
  document.addEventListener('DOMContentLoaded', function () {
    apply(current());
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.addEventListener('click', function () { apply(current() === 'dark' ? 'light' : 'dark'); });
    });
  });
  window.EMOHOUSE_THEME = { current: current, apply: apply,
    toggle: function () { apply(current() === 'dark' ? 'light' : 'dark'); } };
})();
