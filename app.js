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
    idle.signedIn();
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
      (opts && opts.billing ? '<button class="btn secondary" id="acbill" type="button">Billing and invoices</button>' : '') +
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
    var ab = m.el.querySelector('#acbill'); if (ab) ab.onclick = function () { m.close(); opts.billing(); };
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

  // ---------- Billing: the renewal message and the invoice (used by the time clock, staff pages and owner page) ----------
  function billDay(d, year) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: year || String(d).slice(0, 4) !== String(new Date().getFullYear()) ? 'numeric' : undefined }); }
  function money(n, cents) { n = Number(n) || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: cents || n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
  // null until update-billing.sql is run, so nothing shows before then
  async function billGate(token) {
    try { var r = await (token ? sb.rpc('va_station_bill', { p_token: token }) : sb.rpc('va_bill_gate')); return r.error ? null : r.data; } catch (e) { return null; }
  }
  // Draws the one message that stays up until the renewal is paid
  function billBar(el, g, where) {
    var stop = g && g.state !== 'ok', on = g && (g.show || stop);
    el.hidden = !on; if (!on) { el.innerHTML = ''; return; }
    el.className = 'billbar' + (stop ? ' stop' : '') + (where === 'clock' ? ' clock' : ' noprint'); el.setAttribute('role', 'status');
    var due = billDay(g.due), pay = ' Log in to your account to make a payment.', i = g.invoice;
    el.innerHTML = '<span>' + (where === 'clock' ? (stop ? '<b>The time clock is paused.</b>' + pay : '<b>Renewal due ' + due + '.</b>' + pay)
      : stop ? '<b>Paused until the renewal is paid.</b> You can look but not change anything.' + (g.director ? (i ? ' ' + money(i.total) + ' was due ' + due + '.' : '') : pay)
      : g.director && i ? '<b>Renewal due ' + due + ':</b> ' + money(i.total) : '<b>Renewal due ' + due + '.</b>' + pay) + '</span>' +
      (where !== 'clock' && g.director && i ? '<button class="btn secondary" type="button">View invoice</button>' : '');
    var b = el.querySelector('button'); if (b) b.onclick = function () { invoice(i); };
  }
  function invoiceHTML(i) {
    var t = i.bill_to || {}, cell = function (k, v) { return '<div><small>' + k + '</small><b>' + esc(v) + '</b></div>'; };
    return '<div class="inv"><div class="invtop"><div><div class="invlogo">Vono <span>ACADEMY</span></div><div>' + esc(i.company || 'Vono Academy') + '<br>support@vonoacademy.com</div></div><h2>Invoice</h2></div>' +
      '<div class="invfacts">' + cell('Invoice number', i.no) + cell('Invoice date', billDay(i.invoice_date, 1)) + cell('Due date', billDay(i.due_date, 1)) + (i.po ? cell('Purchase order', i.po) : '') + '</div>' +
      '<div><small>Bill to</small><div><b>' + esc(t.name) + '</b>' + [t.street, [t.city, [t.state, t.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), i.bill_email].filter(Boolean).map(function (x) { return '<br>' + esc(x); }).join('') + '</div></div>' +
      '<table><thead><tr><th scope="col">Description</th><th scope="col">Amount</th></tr></thead><tbody>' + i.lines.map(function (l) { return '<tr><td><b>' + esc(l.title) + '</b>' + (l.detail ? '<br><span>' + esc(l.detail) + '</span>' : '') + '</td><td>' + money(l.amount, 1) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td>' + (i.paid_on ? 'Total paid' : 'Total due') + '</td><td>' + money(i.total, 1) + '</td></tr></tfoot></table>' +
      (i.paid_on ? '<div class="invpay"><b>Paid ' + billDay(i.paid_on, 1) + '</b>' + (i.paid_how ? '<br>' + esc(i.paid_how) + (i.paid_note ? ', ' + esc(i.paid_note) : '') : '') + '</div>'
        : '<div class="invpay"><b>How to pay</b><br>By check: make it out to ' + esc(i.company || 'Vono Academy') + ' and write ' + esc(i.no) + ' on it. Email support@vonoacademy.com for the mailing address.</div>') +
      '<div class="invend">' + (i.kind === 'renewal' ? 'Service is paused after 5 days late and turned off after 10. ' : '') + 'Payments are not refundable. Questions? Email support@vonoacademy.com.</div></div>';
  }
  function invoice(i) {
    var m = modal(invoiceHTML(i) + '<div class="row noprint"><button class="btn secondary" type="button">Close</button><button class="btn" type="button">Print or save as PDF</button></div>');
    m.el.classList.add('invmodal'); m.el.setAttribute('aria-label', 'Invoice ' + i.no);
    var b = m.el.querySelectorAll('.row button'), t = document.title;
    b[0].onclick = m.close; b[1].focus({ preventScroll: true });
    b[1].onclick = function () {
      document.title = 'Vono Academy invoice ' + i.no; document.body.classList.add('invprint');
      var pg = document.createElement('style'); pg.textContent = '@page { size: letter portrait; margin: 0.6in; }'; document.head.appendChild(pg);
      var done = function () { document.title = t; document.body.classList.remove('invprint'); pg.remove(); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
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

  // ---------- Automatic sign-out ----------
  // Staff pages that show student records sign out when nobody uses them. The last activity is
  // shared by every tab in the browser. A warning covers the whole screen for the last minute.
  var idle = (function () {
    var LAST = 'va_idle_last', MINS = 'va_idle_min', LOCK = 'va_idle_lock', SCREEN = 'va_idle_screen';
    var RECORDS = ['dashboard', 'students_view', 'students_edit', 'students_inactive', 'time_fix', 'online_credit', 'services_log', 'services_fix',
      'flags_view', 'flags_review', 'reports', 'notices_send', 'writeups', 'tuition', 'settings', 'staff'];
    var cover = null, ending = false, wrote = 0, back = null, mx = null, my = null, mem = {};
    function get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] || null; } }
    function put(k, v) { mem[k] = String(v); try { localStorage.setItem(k, v); } catch (e) {} }
    function drop(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) {} }
    function minutes(v) { v = Number(v); return [10, 15, 30, 60].indexOf(v) !== -1 ? v : 30; }
    function quiet() { return Math.max(0, Date.now() - Number(get(LAST) || Date.now())); }
    function touch() { wrote = Date.now(); put(LAST, wrote); }
    // The front desk login (no student records) stays on all day
    function applies(who) { return !((who.perms || []).indexOf('clinic') !== -1 && !who.perms.some(function (p) { return RECORDS.indexOf(p) !== -1; })); }
    // A time clock or TV board opened with a staff login is running in another tab
    function screenOn() { return Date.now() - Number(get(SCREEN) || 0) < 90000; }

    async function end(byHand) {
      if (ending) return; ending = true;
      if (!cover) show(0);
      cover.classList.add('off');
      if (screenOn()) put(LOCK, '1');   // keep that screen running, but ask for the password before showing records again
      else {
        // This browser only: the same person's phone or other computer stays signed in
        try { await Promise.race([sb.auth.signOut({ scope: 'local' }), new Promise(function (ok) { setTimeout(ok, 4000); })]); } catch (e) {}
        try { Object.keys(localStorage).forEach(function (k) { if (/^sb-.+-auth-token/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
      }
      drop(LAST);
      location.replace('login.html?' + (byHand ? '' : 'idle=' + minutes(get(MINS)) + '&') + 'next=' + encodeURIComponent(location.pathname + location.hash));
    }

    function show(left, name) {
      if (!document.getElementById('va-idle-css')) {
        var st = document.createElement('style'); st.id = 'va-idle-css';
        st.textContent = '.idlecover{position:fixed;inset:0;z-index:9999;background:#14213D;display:flex;flex-direction:column;align-items:center;gap:32px;padding:24px 16px;overflow:auto}' +
          '.idlecover:before,.idlecover:after{content:"";flex:1 0 0}' +
          '.idlecover .brand img{width:22px;height:36px}.idlecover .brand .name{font-size:24px}.idlecover .brand .sub{font-size:14px}' +
          '.idlebox{width:100%;max-width:460px;background:#fff;border-radius:20px;padding:36px 32px 28px;display:flex;flex-direction:column;align-items:center;gap:22px;text-align:center}' +
          '.idlering{position:relative;width:132px;height:132px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}' +
          '.idlering svg{position:absolute;inset:0;transform:rotate(-90deg)}.idlering b{font:700 44px "Space Grotesk",sans-serif;font-variant-numeric:tabular-nums}.idlering span{font-size:13px;color:#5B6477;margin-top:6px}' +
          '.idlebox h1{font-size:28px;line-height:1.15;letter-spacing:-.01em}.idlebox p{margin:10px 0 0;font-size:16px;line-height:1.5;color:#5B6477}' +
          '.idlebtns{width:100%;display:flex;flex-direction:column;gap:10px}.idlebtns .btn{width:100%;min-height:52px;font-size:16px}' +
          '.idlebtns .plain{min-height:48px;border:0;border-radius:12px;background:none;color:#14213D;font:600 15px Inter,sans-serif;cursor:pointer}.idlebtns .plain:hover{background:#F0F2F6}' +
          '.idlecover button:focus-visible{outline:3px solid #D9AE5E;outline-offset:2px}' +
          '.idlecover.off .idlering,.idlecover.off .idlebtns,.idlecover.off p{display:none}@media print{.idlecover{display:none}}';
        document.head.appendChild(st);
      }
      back = document.activeElement;
      cover = document.createElement('div'); cover.className = 'idlecover';
      cover.innerHTML = brandHTML() + '<div class="idlebox" role="alertdialog" aria-modal="true" aria-labelledby="idt" aria-describedby="idd">' +
        '<div class="idlering" aria-hidden="true"><svg width="132" height="132" viewBox="0 0 132 132"><circle cx="66" cy="66" r="60" fill="none" stroke="#E3E7EE" stroke-width="8"/><circle id="idr" cx="66" cy="66" r="60" fill="none" stroke="#0F766E" stroke-width="8" stroke-linecap="round" stroke-dasharray="377"/></svg><b id="idn"></b><span>seconds</span></div>' +
        '<div><h1 id="idt"></h1><p id="idd">To protect student records, you’ll be signed out soon. Anything you haven’t saved will be lost.</p></div>' +
        '<div class="idlebtns"><button class="btn" id="ids" type="button">Stay signed in</button><button class="plain" id="ido" type="button">Sign out now</button></div></div>';
      cover.querySelector('#idt').textContent = left ? 'Still there' + (name ? ', ' + name : '') + '?' : 'Signing you out…';
      Array.prototype.forEach.call(document.body.children, function (el) { if (!el.inert) { el.inert = true; el.setAttribute('data-idle-inert', ''); } });
      document.body.appendChild(cover);
      cover.querySelector('#ids').onclick = function () { touch(); hide(); };
      cover.querySelector('#ido').onclick = function () { cover.querySelector('#idt').textContent = 'Signing you out…'; end(true); };
      cover.querySelector('#ids').focus();
    }
    function hide() {
      if (!cover || ending) return;
      cover.remove(); cover = null;
      document.querySelectorAll('[data-idle-inert]').forEach(function (el) { el.inert = false; el.removeAttribute('data-idle-inert'); });
      try { if (back && back.focus) back.focus({ preventScroll: true }); } catch (e) {}
    }

    // Before anything loads: false when this browser sat unused too long (even if it was closed or asleep)
    function check(who) {
      if (!applies(who)) return true;
      if (get(LOCK) === '1' || quiet() >= minutes(get(MINS)) * 60000) { end(false); return false; }
      return true;
    }
    function start(who, name, getMinutes) {
      if (!applies(who)) return;
      touch();
      function onUse(e) {
        if (cover || ending || !e.isTrusted) return;
        if (e.type === 'mousemove') {   // browsers also send this when the page moves under a still mouse
          if (e.screenX === mx && e.screenY === my) return;
          var first = mx === null; mx = e.screenX; my = e.screenY; if (first) return;
        }
        if (quiet() >= minutes(get(MINS)) * 60000) { tick(); return; }   // just woke up: too late to count
        if (Date.now() - wrote > 3000) touch();
      }
      ['pointerdown', 'keydown', 'wheel', 'touchmove', 'mousemove'].forEach(function (t) { document.addEventListener(t, onUse, { capture: true, passive: true }); });
      function tick() {
        if (ending) return;
        var lim = minutes(getMinutes()); if (get(MINS) !== String(lim)) put(MINS, lim);
        if (get(LOCK) === '1') { end(false); return; }
        var left = Math.ceil((lim * 60000 - quiet()) / 1000);
        if (left <= 0) { if (cover) cover.querySelector('#idt').textContent = 'Signing you out…'; end(false); return; }
        if (left > 60) { hide(); return; }   // used in another tab
        if (!cover) show(left, String(name || '').trim().split(/\s+/)[0]);
        cover.querySelector('#idn').textContent = left;
        cover.querySelector('#idr').setAttribute('stroke-dashoffset', Math.round(377 * (1 - left / 60)));
      }
      tick(); setInterval(tick, 1000);
      document.addEventListener('visibilitychange', tick); window.addEventListener('focus', tick); window.addEventListener('pageshow', tick);
    }
    return {
      check: check, start: start, minutes: minutes,
      signedIn: function () { drop(LOCK); touch(); },
      locked: function () { return get(LOCK) === '1'; },
      // Called by a time clock or TV board that uses a staff login
      keepScreen: function () { function b() { put(SCREEN, Date.now()); } b(); setInterval(b, 20000); window.addEventListener('pagehide', function () { drop(SCREEN); }); }
    };
  })();

  window.VA = {
    idle: idle,
    photoRow: photoRow, bindPhotoRow: bindPhotoRow,
    live: live, updatedText: updatedText, notify: notify, openPdf: openPdf, openPdfWith: openPdfWith,
    PERMS: PERMS, ALL_PERMS: ALL_PERMS, PRESETS: PRESETS, callAuth: callAuth, signIn: signIn, accountModal: accountModal,
    bill: { gate: billGate, bar: billBar, invoice: invoice, day: billDay, money: money },
    sb: sb, configured: configured, esc: esc, errText: errText, toast: toast, must: must,
    link: link, homeFor: homeFor, requireRole: requireRole, fetchAll: fetchAll,
    signOut: signOut, brandHTML: brandHTML, modal: modal,
    toLocalInput: toLocalInput, fromLocalInput: fromLocalInput
  };
})();
