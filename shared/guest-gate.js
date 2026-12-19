// Portão de acesso direto das áreas do EMOHOUSE.
// Sem sessão e sem convidado: volta à tela de acesso completa do hub
// (PIN, e-mail/senha, convite, pedir acesso, esqueci a senha, outro
// usuário, convidado) e retorna para cá depois de entrar.
// Convidado: usa só dados isolados deste aparelho (prefixo convidado_),
// com aviso permanente de que não está sincronizando; nunca vê os dados
// sincronizados de outra pessoa nem sincroniza nada.
(function () {
  var tag = document.currentScript;
  var area = tag && tag.getAttribute('data-area');
  var prefixes = ((tag && tag.getAttribute('data-keys')) || '').split(',').filter(Boolean);
  if (!area) return;
  try {
    var q = new URLSearchParams(location.search);
    if (q.get('convidado') === '1') {
      sessionStorage.setItem('emohouse_guest', area);
      q.delete('convidado');
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
  } catch (e) {}
  var session = null;
  try { session = JSON.parse(localStorage.getItem('emohouse_session') || 'null'); } catch (e) {}
  var guest = '';
  try { guest = sessionStorage.getItem('emohouse_guest') || ''; } catch (e) {}
  window.EMOHOUSE_GUEST = false;
  if (session && session.refresh_token) return; // logado: abre direto
  if (guest !== area && guest !== 'hub') { location.replace('../?voltar=' + area); return; }
  window.EMOHOUSE_GUEST = true;
  // Isola os dados do convidado dos dados de quem já entrou neste aparelho.
  if (prefixes.length) {
    var raw = { get: localStorage.getItem.bind(localStorage),
                set: localStorage.setItem.bind(localStorage),
                del: localStorage.removeItem.bind(localStorage) };
    var map = function (k) {
      k = String(k);
      return prefixes.some(function (p) { return k.indexOf(p) === 0; }) ? 'convidado_' + k : k;
    };
    localStorage.getItem = function (k) { return raw.get(map(k)); };
    localStorage.setItem = function (k, v) { return raw.set(map(k), v); };
    localStorage.removeItem = function (k) { return raw.del(map(k)); };
  }
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.createElement('div');
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:sticky;top:0;z-index:60;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 16px;margin:0 0 16px;border-radius:16px;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-weight:700;font-size:14px';
    bar.innerHTML = '<span>👤 Modo convidado neste aparelho — <b>não está sincronizando</b> e nada aqui sincroniza ainda.</span>';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = 'Entrar de verdade';
    btn.style.cssText = 'border:0;border-radius:999px;padding:10px 16px;background:#4f46e5;color:#fff;font-weight:800;font-family:inherit;cursor:pointer;min-height:44px';
    btn.addEventListener('click', function () {
      try { sessionStorage.removeItem('emohouse_guest'); } catch (e) {}
      location.href = '../?voltar=' + area;
    });
    bar.appendChild(btn);
    document.body.insertBefore(bar, document.body.firstChild);
  });
})();
