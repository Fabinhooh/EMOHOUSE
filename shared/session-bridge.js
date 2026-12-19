// EMOHOUSE — ponte de sessão entre hub e áreas (mesma origem no GitHub Pages).
// Espelha a sessão Supabase e os PINs entre as chaves históricas de cada área
// para entrar uma vez só no aparelho. Nunca guarda senha.
(function () {
  var SESSION_KEYS = ['emohouse_session', 'inv_sync_session', 'sf_sync_session'];
  var PEOPLE_KEYS = ['emohouse_people', 'inv_people', 'sf_people'];
  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // Sessão: vale a mais nova (maior expires_at) que tiver refresh_token.
  var best = null;
  SESSION_KEYS.forEach(function (k) {
    var s = read(k);
    if (s && s.refresh_token && (!best || (s.expires_at || 0) > (best.expires_at || 0))) best = s;
  });
  if (best) SESSION_KEYS.forEach(function (k) { write(k, best); });
  // Pessoas/PINs: união por nome, sem apagar ninguém.
  var byName = {};
  PEOPLE_KEYS.forEach(function (k) {
    var list = read(k);
    if (Array.isArray(list)) list.forEach(function (p) {
      if (p && p.name && p.pinHash && p.salt) byName[p.name.trim().toLowerCase()] = p;
    });
  });
  var people = Object.keys(byName).map(function (k) { return byName[k]; });
  if (people.length) PEOPLE_KEYS.forEach(function (k) { write(k, people); });

  function escHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function currentUserName() {
    try {
      var n = sessionStorage.getItem('emohouse_person') || sessionStorage.getItem('inv_person_unlocked');
      if (n) return n;
    } catch (e) {}
    var remembered = read('emohouse_pin_remembered');
    if (remembered && remembered.name) return remembered.name;
    var sess = read('emohouse_session');
    var user = sess && sess.user;
    var meta = (user && user.user_metadata) || {};
    if (meta.display_name || meta.name) return meta.display_name || meta.name;
    if (user && user.email) return String(user.email).split('@')[0];
    return '';
  }
  function currentAvatar(name) {
    var cache = read('inv_avatar_cache') || {};
    var sess = read('emohouse_session');
    var uid = sess && sess.user && sess.user.id;
    var data = (uid && cache.byUserId && cache.byUserId[uid]) ||
      (name && cache.byName && cache.byName[String(name).trim().toLowerCase()]) || '';
    return typeof data === 'string' && data.indexOf('data:image/') === 0 ? data : '';
  }
  function renderUserChips() {
    var name = currentUserName();
    document.querySelectorAll('[data-user-chip]').forEach(function (el) {
      if (!name) { el.classList.add('hidden'); el.innerHTML = ''; return; }
      var avatar = currentAvatar(name);
      var initial = escHtml(String(name).trim().charAt(0).toUpperCase() || '?');
      el.innerHTML = '<span class="avatar">' +
        (avatar ? '<img alt="" src="' + escHtml(avatar) + '">' : initial) +
        '</span><span class="user-name">' + escHtml(name) + '</span>';
      el.setAttribute('aria-label', 'Logado como ' + name);
      el.classList.remove('hidden');
    });
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', renderUserChips);
  else renderUserChips();
  window.EMOHOUSE_BRIDGE = {
    saveSession: function (s) { if (s) SESSION_KEYS.forEach(function (k) { write(k, s); }); },
    currentUserName: currentUserName,
    renderUserChips: renderUserChips,
    clearAll: function () {
      SESSION_KEYS.concat(PEOPLE_KEYS).concat(['inv_people_prefs', 'sf_people_prefs', 'emohouse_people_prefs'])
        .forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      try { sessionStorage.removeItem('inv_person_unlocked'); sessionStorage.removeItem('emohouse_person'); } catch (e) {}
    }
  };
})();
