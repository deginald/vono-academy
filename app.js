/* Vono Academy: shared page code (sign-in, data loading, messages). */
(function () {
  'use strict';
  var cfg = window.VA_CONFIG || {};
  var configured = cfg.SUPABASE_URL && cfg.SUPABASE_URL.indexOf('http') === 0;
  var sb = configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Always show the real error text, never a vague "try again"
  function errText(e) {
    if (!e) return 'Unknown error';
    if (typeof e === 'string') return e;
    var parts = [e.message || e.error_description || e.msg || String(e)];
    if (e.details) parts.push(e.details);
    if (e.hint) parts.push(e.hint);
    if (e.code && !/^\d+$/.test(String(e.code))) parts.push('(' + e.code + ')');
    return parts.join(' ');
  }

  var toastTimer;
  function toast(msg, isError) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.className = isError ? 'error' : '';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isError ? 7000 : 3500);
  }

  function must(res) {
    if (res.error) throw res.error;
    return res.data;
  }

  async function link() {
    return must(await sb.rpc('va_link_account'));
  }

  function homeFor(role) {
    if (role === 'director' || role === 'instructor') return 'director.html';
    if (role === 'student') return 'student.html';
    return 'index.html';
  }

  // Sends anyone without the right role back to the sign-in page
  async function requireRole(roles) {
    if (!sb) { location.replace('index.html'); return null; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s) { location.replace('index.html'); return null; }
    var who;
    try { who = await link(); } catch (e) { toast(errText(e), true); return null; }
    if (!who || roles.indexOf(who.role) === -1) { location.replace(homeFor(who && who.role)); return null; }
    who.user = s.user;
    return who;
  }

  // Loads every row, 1000 at a time (Supabase returns at most 1000 per request)
  async function fetchAll(build) {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var rows = must(await build().range(from, from + size - 1));
      out = out.concat(rows);
      if (rows.length < size) return out;
      from += size;
    }
  }

  async function signOut() {
    if (sb) await sb.auth.signOut();
    location.replace('index.html');
  }

  function brandHTML() {
    return '<div class="brand"><img src="logo.png" alt="Vono"><span class="name">Vono</span><span class="sub">Academy</span></div>';
  }

  // Simple modal. Returns {el, close}.
  function modal(html) {
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bg);
    function close() { bg.remove(); }
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    return { el: bg.querySelector('.modal'), close: close };
  }

  // datetime-local value <-> ISO, in the school's time zone
  function toLocalInput(iso, tz) {
    if (!iso) return '';
    var d = new Date(iso);
    var date = VACalc.localDate(d, tz);
    var m = VACalc.localMinutes(d, tz);
    var hh = Math.floor(m / 60), mm = m % 60;
    return date + 'T' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function fromLocalInput(v, tz) {
    if (!v) return null;
    var p = v.split('T');
    return VACalc.zoned(p[0], p[1], tz).toISOString();
  }

  window.VA = {
    sb: sb, configured: configured, esc: esc, errText: errText, toast: toast, must: must,
    link: link, homeFor: homeFor, requireRole: requireRole, fetchAll: fetchAll,
    signOut: signOut, brandHTML: brandHTML, modal: modal,
    toLocalInput: toLocalInput, fromLocalInput: fromLocalInput
  };
})();
