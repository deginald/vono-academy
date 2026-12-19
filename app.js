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
    if (role === 'owner') return 'owner.html';
    return 'login.html';
  }

  // Sends anyone without the right role back to the sign-in page
  async function requireRole(roles) {
    if (!sb) { location.replace('login.html'); return null; }
    var s = (await sb.auth.getSession()).data.session;
    if (!s) { location.replace('login.html?next=' + encodeURIComponent(location.pathname + location.hash)); return null; }  // come back here after signing in
    var who;
    try { who = await link(); } catch (e) { toast(errText(e), true); return null; }
    if (who && !who.role && (who.locked || who.school_off || who.inactive || who.closed)) { await sb.auth.signOut(); location.replace('login.html'); return null; }
    if (!who || roles.indexOf(who.role) === -1) { location.replace(homeFor(who && who.role)); return null; }
    who.user = s.user;
    who.perms = who.perms || [];
    if (who.must_change) await forcePassword(who);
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
    location.replace('login.html');
  }

  function brandHTML() {
    return '<div class="brand"><img src="logo.png" alt="Vono"><span class="name">Vono</span><span class="sub">Academy</span></div>';
  }

  // Simple modal. Returns {el, close}.
  function modal(html, opts) {
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bg);
    function close() { bg.remove(); }
    // locked: only the buttons inside can close it (for notices a student must read or sign)
    if (!(opts && opts.locked)) bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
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

  // Every staff permission, grouped the way the Staff page shows them
  var PERMS = [
    { group: 'Pages', items: [['dashboard', 'Dashboard'], ['students_view', 'Students (see hours, absences and services)'], ['flags_view', 'Flags to review'], ['reports', 'Reports'], ['clock', 'Open the time clock']] },
    { group: 'Actions', items: [['students_edit', 'Add and edit students'], ['students_inactive', 'Mark students inactive'], ['time_fix', 'Fix and add time records'], ['online_credit', 'Remove or restore online credit'],
      ['services_log', 'Log services'], ['services_fix', 'Fix logged services'], ['flags_review', 'Review flags'], ['writeups', 'Write up students'], ['notices_send', 'Send progress reports, mid-terms and report cards']] },
    { group: 'Clinic', items: [['clinic', 'Front desk and clients'], ['clinic_setup', 'Change the rotation order and class on the floor without the instructor PIN'],
      ['inventory', 'Inventory (take out products, receive deliveries)'], ['inventory_setup', 'Inventory setup (add and edit products, count the shelf, mark orders)']] },
    { group: 'Director pages', items: [['settings', 'School settings'], ['services_setup', 'Required services'], ['staff', 'Staff and logins'], ['tuition', 'Tuition and payments (balances, payments, receipts)']] }
  ];
  var ALL_PERMS = [];
  PERMS.forEach(function (g) { g.items.forEach(function (i) { ALL_PERMS.push(i[0]); }); });
  var PRESETS = {
    Instructor: ['dashboard', 'students_view', 'flags_view', 'clock', 'time_fix', 'online_credit', 'services_log', 'services_fix', 'flags_review', 'writeups', 'notices_send', 'inventory'],
    Assistant: ['dashboard', 'students_view', 'clock', 'services_log'],
    'Front desk': ['clinic'],
    'Full access': ALL_PERMS.slice()
  };

  // The va-auth server function (sign in with a username, create logins, reset passwords)
  async function callAuth(action, body) {
    var s = (await sb.auth.getSession()).data.session;
    var res, out;
    try {
      res = await fetch(cfg.SUPABASE_URL + '/functions/v1/va-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (s ? s.access_token : cfg.SUPABASE_ANON_KEY) },
        body: JSON.stringify(Object.assign({ action: action }, body || {}))
      });
    } catch (e) { throw new Error('Can\u2019t reach the sign-in service. Check the internet connection. If this keeps happening, the va-auth function may not be set up yet in Supabase.'); }
    try { out = await res.json(); } catch (e) { out = {}; }
    if (res.status === 404 && !out.error) throw new Error('The va-auth function isn\u2019t set up in Supabase yet (see the README).');
    if (!res.ok || out.error) throw new Error(out.error || out.message || ('Sign-in service error ' + res.status));
    return out;
  }

  // The va-notify server function: email a notice now, or get a notice's PDF
  async function notify(action, body) {
    var s = (await sb.auth.getSession()).data.session;
    var res, out;
    try {
      res = await fetch(cfg.SUPABASE_URL + '/functions/v1/va-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (s ? s.access_token : cfg.SUPABASE_ANON_KEY) },
        body: JSON.stringify(Object.assign({ action: action }, body || {}))
      });
    } catch (e) { throw new Error('Can\u2019t reach the notices service. Check the internet connection.'); }
    try { out = await res.json(); } catch (e) { out = {}; }
    if (res.status === 404 && !out.error) throw new Error('The va-notify function isn\u2019t set up in Supabase yet (see the README).');
    if (!res.ok || out.error) throw new Error(out.error || ('Notices service error ' + res.status));
    return out;
  }
  // Open a notice's PDF (write-ups, Attendance Reporting Notices, dismissal letters)
  async function openPdf(noticeId, previewBody) {
    return openPdfWith(function () { return previewBody ? notify('preview', previewBody) : notify('pdf', { notice_id: noticeId }); });
  }
  // Opens a tab right away (so the browser allows it), then shows the PDF that getter() returns ({ pdf: base64 })
  async function openPdfWith(getter) {
    var w = window.open('', '_blank');
    try {
      var r = await getter();
      var bin = atob(r.pdf), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { if (w) w.close(); toast(errText(e), true); }
  }

  // Sign in with a username or an email (both go through va-auth, which counts wrong passwords)
  async function signIn(name, password) {
    name = String(name || '').trim();
    var t = await callAuth('login', { login: name, password: password });
    var s = await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
    if (s.error) throw s.error;
  }

  function passwordFields(withCurrent) {
    return (withCurrent ? '<div class="field"><label for="pw0">Current password</label><input id="pw0" type="password" autocomplete="current-password"></div>' : '') +
      '<div class="field"><label for="pw1">New password</label><input id="pw1" type="password" autocomplete="new-password" minlength="8"><span class="hint">At least 8 characters</span></div>' +
      '<div class="field"><label for="pw2">Confirm new password</label><input id="pw2" type="password" autocomplete="new-password" minlength="8"></div>';
  }

  // Checks the fields and saves the new password
  async function savePassword(root, who, withCurrent) {
    var p0 = withCurrent ? root.querySelector('#pw0').value : null;
    var p1 = root.querySelector('#pw1').value, p2 = root.querySelector('#pw2').value;
    if (withCurrent && !p0) throw new Error('Enter your current password.');
    if (p1.length < 8) throw new Error('The new password must be at least 8 characters.');
    if (p1 !== p2) throw new Error('The new passwords don\u2019t match.');
    if (withCurrent && p0 === p1) throw new Error('The new password is the same as the current one.');
    if (withCurrent) {
      var chk = await sb.auth.signInWithPassword({ email: who.user.email, password: p0 });
      if (chk.error) throw new Error('Your current password isn\u2019t right.');
    }
    var r = await sb.auth.updateUser({ password: p1 });
    if (r.error) throw r.error;
    await sb.rpc('va_password_changed');
  }

  // A full-screen "choose your own password" step after a login the director made
  function forcePassword(who) {
    return new Promise(function (resolve) {
      var bg = document.createElement('div');
      bg.className = 'modal-bg';
      bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h2>Choose your own password</h2>' +
        '<p class="muted" style="margin:0;font-size:14px;line-height:1.5">Your login was set up for you. Pick a new password only you know before you continue.</p>' +
        passwordFields(false) + '<div class="error-box" id="fpe" hidden></div>' +
        '<div class="row"><button class="btn secondary" id="fpo" type="button">Sign out</button><button class="btn" id="fps" type="button">Save password</button></div></div>';
      document.body.appendChild(bg);
      bg.querySelector('#fpo').onclick = signOut;
      bg.querySelector('#fps').onclick = async function () {
        var e = bg.querySelector('#fpe'); e.hidden = true; this.disabled = true;
        try { await savePassword(bg, who, false); } catch (x) { e.textContent = errText(x); e.hidden = false; this.disabled = false; return; }
        who.must_change = false; bg.remove(); toast('Password saved'); resolve();
      };
    });
  }

  // My account: username and change password, for everyone
  function accountModal(who, opts) {
    var isStudent = who.role === 'student' || who.role === 'owner';
    var uname = who.username || '';
    var m = modal('<h2>My account</h2>' +
      (opts && opts.prefs ? '<button class="btn secondary" id="acpref" type="button">My preferences: quick actions, dashboard, students list</button>' : '') +
      (isStudent
        ? '<div class="field"><label for="un">Username</label><input id="un" autocapitalize="off" spellcheck="false" value="' + esc(uname) + '" placeholder="' + (who.role === 'owner' ? 'For example: vono-owner' : 'For example: marcus.j') + '"><span class="hint">Sign in with this instead of your email. Letters, numbers, dots and dashes; no spaces.</span></div>' +
          '<div class="error-box" id="une" hidden></div><div><button class="btn secondary" id="uns" type="button">Save username</button></div>' +
          '<div class="muted" style="font-size:13px">' + (who.role === 'owner' ? 'You can still sign in with your email: ' : 'Email: ') + esc(who.user.email) + '</div>'
        : '<div class="muted" style="font-size:14px">Username: <b>' + esc(uname || '(none yet)') + '</b>' + (uname ? '' : '<br>Your username is set on the Staff page.') + '</div>') +
      '<h3 style="margin:8px 0 0;font-size:16px">Change password</h3>' + passwordFields(true) +
      '<div class="error-box" id="pwe" hidden></div>' +
      '<div class="row"><button class="btn secondary" id="pwx" type="button">Close</button><button class="btn" id="pws" type="button">Save password</button></div>');
    m.el.querySelector('#pwx').onclick = m.close;
    var ap = m.el.querySelector('#acpref'); if (ap) ap.onclick = function () { m.close(); opts.prefs(); };
    m.el.querySelector('#pws').onclick = async function () {
      var e = m.el.querySelector('#pwe'); e.hidden = true; this.disabled = true;
      try { await savePassword(m.el, who, true); } catch (x) { e.textContent = errText(x); e.hidden = false; this.disabled = false; return; }
      m.close(); toast('Password changed');
    };
    if (isStudent) m.el.querySelector('#uns').onclick = async function () {
      var e = m.el.querySelector('#une'); e.hidden = true;
      var r = await sb.rpc('va_set_my_username', { p_username: m.el.querySelector('#un').value });
      if (r.error) { e.textContent = errText(r.error); e.hidden = false; return; }
      who.username = r.data; m.el.querySelector('#un').value = r.data; toast('Username saved. You can sign in with ' + r.data + ' now.');
    };
  }

  // Live updates: run refresh() soon after any change to these tables, when the page
  // comes back on screen, and every 2 minutes as a backup.
  function live(tables, refresh) {
    var timer = null, last = Date.now(), busy = false, again = false;
    async function run() {
      if (document.hidden) return;
      if (busy) { again = true; return; }
      busy = true; last = Date.now();
      try { await refresh(); } catch (e) { console.error(e); }
      busy = false;
      if (again) { again = false; soon(300); }
    }
    function soon(ms) { clearTimeout(timer); timer = setTimeout(run, ms == null ? 700 : ms); }
    try {
      if (sb.channel) {
        var ch = sb.channel('va-live-' + Math.random().toString(36).slice(2));
        tables.forEach(function (t) { ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, function () { soon(); }); });
        ch.subscribe();
      }
    } catch (e) { console.error(e); }
    function back() { if (!document.hidden && Date.now() - last > 5000) soon(50); }
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('online', function () { soon(50); });
    setInterval(function () { if (!document.hidden && Date.now() - last > 115000) soon(50); }, 30000);
    return { now: function () { soon(0); } };
  }

  // "Updated just now" / "Updated 3 min ago"
  function updatedText(t) {
    var m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? 'Updated just now' : 'Updated ' + m + ' min ago';
  }

  // Haircut photos: a row of thumbnails; tap one to see it full size
  function photoRow(list, size) {
    return '<div class="cutphotos">' + (list || []).map(function (src, i) {
      return '<button type="button" class="cutpic" data-pic="' + i + '" style="width:' + (size || 96) + 'px" aria-label="See photo ' + (i + 1) + ' full size"><img src="' + esc(src) + '" alt="Haircut photo ' + (i + 1) + '"></button>';
    }).join('') + '</div>';
  }
  function bindPhotoRow(root, list) {
    root.querySelectorAll('[data-pic]').forEach(function (b) {
      b.onclick = function () {
        var m = modal('<img src="' + esc(list[+b.dataset.pic]) + '" alt="Haircut photo" style="width:100%;border-radius:12px;display:block"><div class="row"><button class="btn secondary" type="button" id="picx">Close</button></div>');
        m.el.querySelector('#picx').onclick = m.close;
      };
    });
  }

  window.VA = {
    photoRow: photoRow, bindPhotoRow: bindPhotoRow,
    live: live, updatedText: updatedText, notify: notify, openPdf: openPdf, openPdfWith: openPdfWith,
    PERMS: PERMS, ALL_PERMS: ALL_PERMS, PRESETS: PRESETS, callAuth: callAuth, signIn: signIn, accountModal: accountModal,
    sb: sb, configured: configured, esc: esc, errText: errText, toast: toast, must: must,
    link: link, homeFor: homeFor, requireRole: requireRole, fetchAll: fetchAll,
    signOut: signOut, brandHTML: brandHTML, modal: modal,
    toLocalInput: toLocalInput, fromLocalInput: fromLocalInput
  };
})();
