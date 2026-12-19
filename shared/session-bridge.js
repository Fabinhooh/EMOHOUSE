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
  window.EMOHOUSE_BRIDGE = {
    saveSession: function (s) { if (s) SESSION_KEYS.forEach(function (k) { write(k, s); }); },
    clearAll: function () {
      SESSION_KEYS.concat(PEOPLE_KEYS).concat(['inv_people_prefs', 'sf_people_prefs', 'emohouse_people_prefs'])
        .forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      try { sessionStorage.removeItem('inv_person_unlocked'); sessionStorage.removeItem('emohouse_person'); } catch (e) {}
    }
  };
})();
