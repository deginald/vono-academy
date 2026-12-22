// Terms and privacy: the business name, the date, and whether they're on yet all come from the owner page
// (Billing -> Terms and privacy). Until they're turned on, the links stay hidden and the pages say so.
(function () {
  var cfg = window.VA_CONFIG || {}, preview = /[?&]preview=1/.test(location.search);
  function all(s, f) { document.querySelectorAll(s).forEach(f); }
  function show(t) {
    var on = !!(t && t.on);
    all('[data-legal]', function (e) { e.hidden = !on; });
    if (!document.getElementById('legal')) return;
    if (t && t.company) all('[data-co]', function (e) { e.textContent = t.company; });
    if (t && t.effective) document.getElementById('eff').textContent = 'Effective ' + new Date(t.effective + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    document.getElementById('legal').hidden = !(on || preview); document.getElementById('notyet').hidden = on || preview;
    document.getElementById('pv').hidden = on || !preview;
    if (preview) all('[data-tab]', function (a) { a.href = a.getAttribute('href').split('?')[0] + '?preview=1'; });
    window.dispatchEvent(new Event('scroll'));   // marks the first section in the list
    if (location.hash && (on || preview)) { var h = document.getElementById(location.hash.slice(1)); if (h) h.scrollIntoView(); }
  }
  fetch(cfg.SUPABASE_URL + '/rest/v1/rpc/va_terms_public', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY }, body: '{}' })
    .then(function (r) { return r.ok ? r.json() : null; }).then(show, function () { show(null); });
})();
