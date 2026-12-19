/* Vono Academy: clinic appointments. Settings card, the day list, the booking pop-up, check-in,
   the "Coming up" list on the desk, and a client's appointments. Used by director.html. */
(function () {
  'use strict';
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var PAY = { card: 'Card', cash: 'Cash', other: 'Other' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function t12(t) { if (!t) return ''; var p = t.split(':'), h = +p[0], m = p[1]; return ((h + 11) % 12 + 1) + ':' + m + (h < 12 ? ' AM' : ' PM'); }
  function tShort(t) { return t12(t).replace(' AM', '').replace(' PM', ''); }
  function dLong(d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); }
  function addDays(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function lastFirst(n) { var w = String(n || '').trim().split(' '); return w.length > 1 ? w.slice(1).join(' ') + ', ' + w[0] : n; }

  // ---------- Settings → Appointments ----------
  async function settings(env) {
    var box = document.getElementById('apptset'); if (!box) return;
    var r = await env.sb.rpc('va_appt_settings');
    if (r.error) { box.innerHTML = '<h2 style="margin:0">Appointments</h2><div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    var a = r.data; a.hours = a.hours || {};
    function draw() {
      box.innerHTML = '<h2 style="margin:0">Appointments</h2><div class="muted" style="font-size:14px">Let the front desk book clients ahead of time. Booked clients go ahead of walk-ins when they check in.</div>' +
        '<label class="cfagree"><input type="checkbox" id="aon"' + (a.on ? ' checked' : '') + '> <b>Take appointments</b></label>' +
        '<div id="abody"' + (a.on ? '' : ' hidden') + ' style="display:flex;flex-direction:column;gap:12px">' +
        '<div class="label-caps">Hours you take appointments</div><div class="ahours">' + [1, 2, 3, 4, 5, 6, 0].map(function (d) {
          var rs = a.hours[d] || [];
          return '<div class="ahday"><label class="cfagree" style="min-width:140px"><input type="checkbox" data-dopen="' + d + '"' + (rs.length ? ' checked' : '') + '> ' + DAYS[d] + '</label><div class="ahr">' +
            (rs.length ? rs.map(function (x, j) {
              return '<span class="ahrng"><input type="time" data-d="' + d + '" data-j="' + j + '" data-f="from" value="' + esc(x.from) + '" aria-label="' + DAYS[d] + ' from"> to <input type="time" data-d="' + d + '" data-j="' + j + '" data-f="to" value="' + esc(x.to) + '" aria-label="' + DAYS[d] + ' to">' +
                (j > 0 ? ' <button type="button" class="lnk" data-rmr="' + d + ':' + j + '">Remove</button>' : '') + '</span>';
            }).join('') + (rs.length < 3 ? '<button type="button" class="lnk" data-addr="' + d + '">+ Add hours (for a lunch break, split the day)</button>' : '') : '<span class="d">Closed</span>') + '</div></div>';
        }).join('') + '</div>' +
        '<div class="row"><div class="field"><label for="asl">Time slots</label><select id="asl">' + [15, 20, 30, 45, 60].map(function (n) { return '<option value="' + n + '"' + (Number(a.slot) === n ? ' selected' : '') + '>Every ' + n + ' minutes</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="aps">Clients at once (most booked into one time)</label><input id="aps" type="number" min="1" max="30" value="' + (a.per_slot || 4) + '"></div>' +
        '<div class="field"><label for="anw">Warn the desk after this many no-shows</label><input id="anw" type="number" min="0" max="10" value="' + (a.noshow_warn != null ? a.noshow_warn : 2) + '"></div></div>' +
        '<div class="row"><label class="cfagree"><input type="checkbox" id="arm"' + (a.remind !== false ? ' checked' : '') + '> Email a reminder the day before</label>' +
        '<div class="field" style="max-width:220px"><label for="arh">Send reminders at</label><select id="arh">' + [9, 10, 12, 14, 16, 17, 18, 19].map(function (h) { return '<option value="' + h + '"' + (Number(a.remind_hour) === h ? ' selected' : '') + '>' + t12(('0' + h).slice(-2) + ':00') + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="muted" style="font-size:13px">Reminders go to clients with an email on file. How long each service takes is set under Services and prices.</div></div>' +
        '<div class="error-box" id="aerr" hidden></div><div><button class="btn" id="asave" type="button">Save appointment settings</button></div>';
      box.querySelector('#aon').onchange = function () { pull(); a.on = this.checked; draw(); };
      box.querySelectorAll('[data-dopen]').forEach(function (x) { x.onchange = function () { pull(); a.hours[x.dataset.dopen] = x.checked ? [{ from: '08:30', to: '14:00' }] : []; draw(); }; });
      box.querySelectorAll('[data-addr]').forEach(function (x) { x.onclick = function () { pull(); var rs = a.hours[x.dataset.addr]; var last = rs[rs.length - 1]; rs.push({ from: last ? last.to : '13:00', to: '' }); draw(); }; });
      box.querySelectorAll('[data-rmr]').forEach(function (x) { x.onclick = function () { pull(); var p = x.dataset.rmr.split(':'); a.hours[p[0]].splice(+p[1], 1); draw(); }; });
      box.querySelector('#asave').onclick = async function () {
        pull(); var e = box.querySelector('#aerr'); this.disabled = true;
        var x = await env.sb.rpc('va_appt_settings_save', { p: a });
        this.disabled = false;
        if (x.error) { e.hidden = false; e.textContent = env.errText(x.error); return; }
        e.hidden = true; env.toast('Appointment settings saved'); if (env.after) env.after();
      };
    }
    function pull() {
      box.querySelectorAll('[data-f]').forEach(function (x) { var rs = a.hours[x.dataset.d]; if (rs && rs[+x.dataset.j]) rs[+x.dataset.j][x.dataset.f] = x.value; });
      var g = function (id) { return box.querySelector(id); };
      if (g('#asl')) { a.slot = +g('#asl').value; a.per_slot = +g('#aps').value; a.noshow_warn = +g('#anw').value; a.remind = g('#arm').checked; a.remind_hour = +g('#arh').value; }
    }
    draw();
  }

  // ---------- Booking pop-up ----------
  // appt: existing appointment to change, or null. opts: {client: {id, first_name, last_name, email, phone}, day}
  async function book(env, appt, opts) {
    opts = opts || {};
    var cs = await env.sb.rpc('va_clinic_settings');
    if (cs.error) return env.toast(env.errText(cs.error), true);
    var menu = (cs.data.menu || []).filter(function (m) { return m.active !== false; });
    var st = { client: opts.client || null, isNew: false, svc: appt ? appt.services.slice() : [], day: appt ? appt.day : (opts.day || env.today), time: appt ? appt.at : null, student: appt ? appt.student_id : null };
    var m = VA.modal('<h2 style="margin:0">' + (appt ? 'Change appointment' : 'Book an appointment') + '</h2>' +
      '<div id="bcl"></div><div class="label-caps">Services</div><div class="bsvcs">' + menu.map(function (s) { return '<button type="button" class="btn secondary small" data-bs="' + s.id + '">' + esc(s.name) + ' <span class="d">· ' + (s.minutes || 30) + ' min</span></button>'; }).join('') + '</div>' +
      '<div class="row"><div class="field"><label for="bday">Day</label><input type="date" id="bday" value="' + st.day + '" min="' + env.today + '"></div>' +
      '<div class="field"><label for="bst">Student</label><select id="bst"><option value="">Any student (next in the rotation)</option></select></div></div>' +
      '<div class="label-caps">Time</div><div id="btimes" class="btimes"><span class="d">Pick a service first.</span></div>' +
      '<div class="field"><label for="bnote">Note (optional)</label><input id="bnote" maxlength="300" value="' + esc(appt ? appt.note || '' : '') + '"></div>' +
      '<div id="brem"></div><div class="error-box" id="berr" hidden></div>' +
      '<div class="row"><button class="btn secondary" id="bcx" type="button">Cancel</button><button class="btn" id="bok" type="button" disabled>Book</button></div>', { locked: true });
    m.el.classList.add('bmodal');
    var err = function (t) { var e = m.el.querySelector('#berr'); e.hidden = !t; e.textContent = t || ''; };
    function mins() { return menu.filter(function (s) { return st.svc.indexOf(s.id) !== -1; }).reduce(function (a, s) { return a + (Number(s.minutes) || 30); }, 0); }
    function drawClient() {
      var c = m.el.querySelector('#bcl');
      if (appt) { c.innerHTML = '<div class="bclient"><b>' + esc(appt.client_name) + '</b><span class="d">' + esc(appt.phone || '') + '</span></div>'; return; }
      if (st.client) {
        c.innerHTML = '<div class="bclient"><span><b>' + esc(st.client.first_name + ' ' + st.client.last_name) + '</b> <span class="d">' + esc(st.client.phone || '') + '</span></span><button type="button" class="lnk" id="bchg">Change</button></div>';
        c.querySelector('#bchg').onclick = function () { st.client = null; drawClient(); drawRem(); };
        return;
      }
      if (st.isNew) {
        c.innerHTML = '<div class="row"><div class="field"><label for="bnf">First name</label><input id="bnf"></div><div class="field"><label for="bnl">Last name</label><input id="bnl"></div></div>' +
          '<div class="row"><div class="field"><label for="bnp">Phone</label><input id="bnp" inputmode="tel"></div><div class="field"><label for="bne">Email (for the reminder)</label><input id="bne" inputmode="email"></div></div>' +
          '<button type="button" class="lnk" id="bfind">Find an existing client instead</button>';
        c.querySelector('#bfind').onclick = function () { st.isNew = false; drawClient(); drawRem(); };
        return;
      }
      c.innerHTML = '<div class="field"><label for="bq">Client</label><input id="bq" type="search" placeholder="Name or phone" autocomplete="off"></div><div id="bqr" class="bqr"></div>';
      var q = c.querySelector('#bq'), tmr = null;
      q.oninput = function () {
        clearTimeout(tmr);
        tmr = setTimeout(async function () {
          var v = q.value.trim(), out = c.querySelector('#bqr');
          if (v.length < 2) { out.innerHTML = ''; return; }
          var r = await env.sb.rpc('va_clients_search', { p_q: v });
          var rows = (r.data || []).slice(0, 6);
          out.innerHTML = rows.map(function (x, i) { return '<button type="button" class="bqi" data-bq="' + i + '"><b>' + esc(x.last_name ? x.last_name + ', ' + x.first_name : x.first_name) + '</b> <span class="d">' + esc(x.phone || '') + '</span></button>'; }).join('') +
            '<button type="button" class="bqi" id="bnew"><b>+ New client</b></button>';
          out.querySelectorAll('[data-bq]').forEach(function (b) { b.onclick = function () { st.client = rows[+b.dataset.bq]; drawClient(); drawRem(); }; });
          out.querySelector('#bnew').onclick = function () {
            st.isNew = true; drawClient(); drawRem();
            var parts = v.split(/\s+/); if (!/\d/.test(v)) { m.el.querySelector('#bnf').value = parts[0] || ''; m.el.querySelector('#bnl').value = parts.slice(1).join(' '); } else m.el.querySelector('#bnp').value = v;
          };
        }, 250);
      };
      setTimeout(function () { q.focus(); }, 0);
    }
    function drawRem() {
      var c = m.el.querySelector('#brem'), em = appt ? appt.email : st.client ? st.client.email : null;
      if (!env.remindOn) { c.innerHTML = ''; return; }
      var on = appt ? appt.remind !== false : true;
      c.innerHTML = '<label class="cfagree"><input type="checkbox" id="brm"' + (on ? ' checked' : '') + '> Email a reminder the day before' + (em ? ' (to ' + esc(em) + ')' : '') + '</label>' +
        (!em && !st.isNew ? '<div class="field"><label for="bem">Client’s email (none on file)</label><input id="bem" inputmode="email" placeholder="Leave blank to skip the reminder"></div>' : '');
    }
    async function loadTimes() {
      var box = m.el.querySelector('#btimes'), mn = mins();
      st.day = m.el.querySelector('#bday').value;
      if (!mn) { box.innerHTML = '<span class="d">Pick a service first.</span>'; upd(); return; }
      if (!st.day) { box.innerHTML = '<span class="d">Pick a day.</span>'; upd(); return; }
      box.innerHTML = '<span class="d">Loading…</span>';
      var r = await env.sb.rpc('va_appt_slots', { p_day: st.day, p_minutes: mn, p_student: st.student || null, p_exclude: appt ? appt.id : null });
      if (r.error) { box.innerHTML = '<div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
      var sel = m.el.querySelector('#bst'), keep = st.student;
      sel.innerHTML = '<option value="">Any student (next in the rotation)</option>' + r.data.students.map(function (s) { return '<option value="' + s.id + '"' + (s.id === keep ? ' selected' : '') + '>' + esc(s.name) + ' · ' + esc(s.class) + '</option>'; }).join('');
      if (keep && !r.data.students.some(function (s) { return s.id === keep; })) { st.student = null; err('That student’s class doesn’t meet that day.'); }
      if (!r.data.slots.length) { box.innerHTML = '<span class="d">Closed for appointments that day.</span>'; st.time = null; upd(); return; }
      if (st.time && !r.data.slots.some(function (s) { return s.t === st.time && s.ok; })) st.time = null;
      box.innerHTML = r.data.slots.map(function (s) { return '<button type="button" class="btn ' + (s.t === st.time ? '' : 'secondary ') + 'small" data-bt="' + s.t + '"' + (s.ok ? '' : ' disabled title="' + esc(s.why || '') + '"') + '>' + tShort(s.t) + '</button>'; }).join('') +
        '<div class="d" style="grid-column:1/-1">' + mn + ' minutes. Gray times are full, past, or too close to closing.</div>';
      box.querySelectorAll('[data-bt]').forEach(function (b) { b.onclick = function () { st.time = b.dataset.bt; box.querySelectorAll('[data-bt]').forEach(function (x) { x.classList.toggle('secondary', x !== b); }); upd(); }; });
      upd();
    }
    function upd() { var b = m.el.querySelector('#bok'); b.disabled = !st.time || !mins(); b.textContent = st.time ? (appt ? 'Save' : 'Book ' + t12(st.time)) : (appt ? 'Save' : 'Book'); }
    m.el.querySelectorAll('[data-bs]').forEach(function (b) {
      if (st.svc.indexOf(b.dataset.bs) !== -1) b.classList.add('picked');
      b.onclick = function () { var i = st.svc.indexOf(b.dataset.bs); if (i === -1) st.svc.push(b.dataset.bs); else st.svc.splice(i, 1); b.classList.toggle('picked', i === -1); loadTimes(); };
    });
    m.el.querySelector('#bday').onchange = loadTimes;
    m.el.querySelector('#bst').onchange = function () { st.student = this.value || null; err(''); loadTimes(); };
    m.el.querySelector('#bcx').onclick = m.close;
    m.el.querySelector('#bok').onclick = async function () {
      err(''); var body = { p_id: appt ? appt.id : null, p_client: null, p_new: null, p_services: st.svc, p_day: st.day, p_time: st.time, p_student: st.student || null, p_note: m.el.querySelector('#bnote').value, p_remind: m.el.querySelector('#brm') ? m.el.querySelector('#brm').checked : true, p_email: null };
      if (!appt) {
        if (st.client) body.p_client = st.client.id;
        else if (st.isNew) {
          var f = m.el.querySelector('#bnf').value.trim();
          if (!f) return err('Enter the client’s first name.');
          body.p_new = { first: f, last: m.el.querySelector('#bnl').value.trim(), phone: m.el.querySelector('#bnp').value.trim() };
          body.p_email = m.el.querySelector('#bne').value.trim() || null;
        } else return err('Pick the client.');
      }
      if (m.el.querySelector('#bem')) body.p_email = m.el.querySelector('#bem').value.trim() || null;
      this.disabled = true;
      var r = await env.sb.rpc('va_appt_save', body);
      if (r.error) { this.disabled = false; return err(env.errText(r.error)); }
      m.close(); env.toast((appt ? 'Changed to ' : 'Booked ') + dLong(r.data.day) + ' at ' + t12(r.data.at)); if (env.after) env.after(r.data);
    };
    drawClient(); drawRem(); loadTimes();
  }

  // ---------- Check in ----------
  async function checkin(env, a) {
    var cs = (await env.sb.rpc('va_clinic_settings')).data || {}, st = cs.settings || {};
    async function go(method) {
      var r = await env.sb.rpc('va_appt_checkin', { p_id: a.id, p_method: method });
      if (r.error) { env.toast(env.errText(r.error), true); return false; }
      env.toast(a.client_name + ' checked in');
      if (r.data.consent_needed && r.data.consent_needed.length && window.VAConsent) VAConsent.sign({ sb: env.sb, toast: env.toast, errText: env.errText, onDone: function () { if (env.after) env.after(); } }, r.data, r.data.consent_needed);
      if (env.after) env.after();
      return true;
    }
    if (st.pay_when !== 'checkin') return go(null);
    var ways = ['card', 'cash', 'other'].filter(function (k) { return st[k]; });
    var m = VA.modal('<h2 style="margin:0">Check in ' + esc(a.client_name) + '</h2><div class="muted" style="font-size:14px">' + esc(a.service_names) + (a.student_name ? ' · asked for ' + esc(a.student_name) : '') + '</div>' +
      '<div class="label-caps">Paid with</div><div class="paybtns">' + ways.map(function (k) { return '<button type="button" class="btn secondary" data-cp="' + k + '">' + PAY[k] + '</button>'; }).join('') + '</div>' +
      '<div class="row"><button class="btn secondary" id="ckx" type="button">Cancel</button></div>');
    m.el.querySelector('#ckx').onclick = m.close;
    m.el.querySelectorAll('[data-cp]').forEach(function (b) { b.onclick = async function () { b.disabled = true; if (await go(b.dataset.cp)) m.close(); else b.disabled = false; }; });
  }

  // ---------- One appointment: actions ----------
  function actions(env, a, warn) {
    var booked = a.status === 'booked', isToday = a.day === env.today, past = a.day < env.today;
    var m = VA.modal('<h2 style="margin:0">' + esc(a.client_name) + '</h2><div class="muted" style="font-size:14px">' + esc(dLong(a.day)) + ' at ' + t12(a.at) + ' · ' + a.minutes + ' min · ' + esc(a.service_names) + '</div>' +
      '<div style="font-size:14px;line-height:1.7">' + (a.student_name ? 'Asked for <b>' + esc(a.student_name) + '</b>' : 'Any student') + (a.phone ? ' · ' + esc(a.phone) : '') + (a.email ? ' · ' + esc(a.email) : '') +
      (a.note ? '<br>Note: ' + esc(a.note) : '') + (a.no_shows ? '<br><b style="color:' + (a.no_shows >= warn ? 'var(--red)' : '#B45309') + '">' + a.no_shows + ' no-show' + (a.no_shows === 1 ? '' : 's') + ' on record</b>' : '') +
      (a.reminder_sent_at ? '<br>Reminder emailed' : a.reminder_error ? '<br><span style="color:var(--red)">Reminder didn’t send: ' + esc(a.reminder_error) + '</span>' : '') +
      (a.status === 'cancelled' ? '<br>Cancelled' + (a.cancel_reason ? ': ' + esc(a.cancel_reason) : '') : '') + '<br><span class="d">Booked by ' + esc(a.created_by_name || '') + '</span></div>' +
      '<div class="row" style="flex-wrap:wrap;justify-content:flex-start">' +
      (booked && isToday ? '<button class="btn" id="aci" type="button" style="flex:0 0 auto">Check in</button>' : '') +
      (booked ? '<button class="btn secondary" id="ach" type="button" style="flex:0 0 auto">Change</button>' : '') +
      (booked && (isToday || past) ? '<button class="btn secondary" id="ans" type="button" style="flex:0 0 auto">No-show</button>' : '') +
      (a.status === 'no_show' ? '<button class="btn secondary" id="anu" type="button" style="flex:0 0 auto">Undo no-show</button>' : '') +
      (booked ? '<button class="btn danger" id="acx" type="button" style="flex:0 0 auto">Cancel appointment</button>' : '') +
      '<button class="btn secondary" id="acl" type="button" style="flex:0 0 auto;margin-left:auto">Close</button></div>');
    var q = function (id) { return m.el.querySelector(id); };
    q('#acl').onclick = m.close;
    if (q('#aci')) q('#aci').onclick = function () { m.close(); checkin(env, a); };
    if (q('#ach')) q('#ach').onclick = function () { m.close(); book(env, a); };
    if (q('#ans')) q('#ans').onclick = async function () { var r = await env.sb.rpc('va_appt_noshow', { p_id: a.id, p_undo: false }); if (r.error) return env.toast(env.errText(r.error), true); m.close(); env.toast('Marked as a no-show'); if (env.after) env.after(); };
    if (q('#anu')) q('#anu').onclick = async function () { var r = await env.sb.rpc('va_appt_noshow', { p_id: a.id, p_undo: true }); if (r.error) return env.toast(env.errText(r.error), true); m.close(); if (env.after) env.after(); };
    if (q('#acx')) q('#acx').onclick = async function () {
      var why = prompt('Cancel ' + a.client_name + '’s appointment? Reason (optional):', '');
      if (why === null) return;
      var r = await env.sb.rpc('va_appt_cancel', { p_id: a.id, p_reason: why });
      if (r.error) return env.toast(env.errText(r.error), true);
      m.close(); env.toast('Appointment cancelled'); if (env.after) env.after();
    };
  }

  // ---------- Front desk → Appointments (one day) ----------
  async function dayView(env, day) {
    var main = env.main;
    main.innerHTML = '<div class="loading">Loading…</div>';
    var r = await env.sb.rpc('va_appt_day', { p_day: day || null });
    if (r.error) { main.innerHTML = env.head('Appointments', '') + '<div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    var d = r.data, s = d.settings || {}, list = d.appts, tk = d.tickets || {};
    env.today = d.today; env.remindOn = s.remind !== false;
    var live = list.filter(function (a) { return a.status === 'booked' || a.status === 'checked_in'; });
    var nowHM = (function () { var n = new Date(); return ('0' + n.getHours()).slice(-2) + ':' + ('0' + n.getMinutes()).slice(-2); })();
    var state = function (a) {
      if (a.status === 'no_show') return ['no', 'No-show', 'r'];
      if (a.status === 'cancelled') return ['cx', 'Cancelled', 'g'];
      var t = tk[a.id];
      if (t === 'done') return ['done', 'Done', 't'];
      if (t === 'with') return ['in', 'In the chair', 'b'];
      if (t === 'checkout') return ['in', 'Checking out', 'b'];
      if (a.status === 'checked_in') return ['ci', 'Checked in' + (a.checked_in_at ? ' ' + new Date(a.checked_in_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''), 't'];
      return ['bk', 'Booked', 'a'];
    };
    var card = function (a) {
      var st = state(a);
      return '<div class="apc ' + st[0] + '" data-ap="' + a.id + '" role="button" tabindex="0"><div class="tx"><b>' + esc(a.client_name) + '</b>' +
        (a.no_shows && s.noshow_warn && a.no_shows >= s.noshow_warn ? ' <span class="sflag r">' + a.no_shows + ' no-shows</span>' : '') +
        '<small>' + esc(a.service_names) + ' · ' + (a.student_name ? 'with ' + esc(a.student_name) : 'any student') + (a.consent_needed && a.consent_needed.length ? ' · <span style="color:var(--red)">consent needed</span>' : '') + (a.reminder_sent_at ? ' · reminder sent' : '') + '</small></div>' +
        '<div class="ac"><span class="sflag ' + st[2] + '">' + esc(st[1]) + '</span>' + (a.status === 'booked' && !tk[a.id] && d.day === d.today ? '<button type="button" class="btn small" data-aci="' + a.id + '">Check in</button>' : '') + '</div></div>';
    };
    // Time slots: every bookable time, with the appointments at that time
    var times = {}; (d.slots || []).forEach(function (x) { times[x.t] = times[x.t] || { ok: x.ok, list: [] }; });
    list.forEach(function (a) { (times[a.at] = times[a.at] || { ok: false, list: [] }).list.push(a); });
    var keys = Object.keys(times).sort();
    var rows = keys.filter(function (k) { return times[k].list.length || (s.on && times[k].ok); }).map(function (k) {
      return '<div class="aps"><span class="tm">' + t12(k) + '</span><div class="apl">' + (times[k].list.length ? times[k].list.map(card).join('') : '<span class="apopen">Open</span>') + '</div></div>';
    }).join('');
    var dn = function (x) { return new Date(x + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }); };
    var week = (d.week || []).map(function (w) {
      return '<button type="button" class="apd' + (w.day === d.day ? ' on' : '') + (w.day === d.today ? ' td' : '') + '" data-go="' + w.day + '"><span>' + dn(w.day) + (w.day === d.today ? ' · today' : '') + '</span><b>' + (+w.day.slice(8)) + '</b><em>' + (w.n ? w.n + ' booked' : '—') + '</em></button>';
    }).join('');
    var done = list.filter(function (a) { return a.status === 'checked_in' || tk[a.id]; }).length, ns = list.filter(function (a) { return a.status === 'no_show'; }).length;
    var up = list.filter(function (a) { return a.status === 'booked' && !tk[a.id] && (d.day !== d.today || a.at >= nowHM); }).slice(0, 4);
    main.innerHTML = env.head('Appointments', esc(new Date(d.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })) + ' · ' + live.length + ' booked' + (s.on ? ' · ' + d.open + ' open time' + (d.open === 1 ? '' : 's') + ' left' : ''),
      '<div class="shact"><button class="btn secondary" id="aprev" type="button" aria-label="Day before">‹</button>' + (d.day !== d.today ? '<button class="btn secondary" id="atoday" type="button">Today</button>' : '') + '<input type="date" id="aday" class="ssel" value="' + d.day + '" aria-label="Day"><button class="btn secondary" id="anext" type="button" aria-label="Next day">›</button>' +
      (s.on ? '<button class="btn" id="abook" type="button">+ Book appointment</button>' : '') + '</div>') +
      (s.on ? '' : '<div class="apoff"><b>Appointments are turned off.</b> Clients can still walk in. Turn appointments on in School settings, under Appointments. <a href="#settings">Open School settings</a></div>') +
      (week ? '<div class="apweek">' + week + '</div>' : '') +
      '<div class="apgrid"><section class="aptl">' + (rows || '<div class="muted" style="padding:18px 0">' + (s.on ? 'No appointments or open times this day.' : 'No appointments this day.') + '</div>') + '</section>' +
      '<aside class="apside"><section class="lsp"><h3>' + (d.day === d.today ? 'Today' : 'This day') + ' at a glance</h3><div class="er"><span>Booked</span><b>' + live.length + '</b></div><div class="er"><span>Checked in or done</span><b>' + done + '</b></div><div class="er"><span>No-shows</span><b' + (ns ? ' style="color:var(--red)"' : '') + '>' + ns + '</b></div>' + (s.on ? '<div class="er"><span>Open times left</span><b>' + d.open + '</b></div>' : '') + '</section>' +
      (up.length ? '<section class="lsp"><h3>Up next</h3>' + up.map(function (a) { return '<div class="er"><div>' + esc(a.client_name) + ' · ' + t12(a.at) + '<small>' + esc(a.service_names) + ' · ' + (a.student_name ? esc(a.student_name) : 'any student') + '</small></div></div>'; }).join('') + '</section>' : '') +
      '<a class="btn secondary" href="#desk" style="justify-content:center">Open the front desk</a></aside></div>';
    var go = function (x) { location.hash = 'appts/' + x; };
    var again = function () { dayView(env, d.day); };
    var e2 = Object.assign({}, env, { after: again });
    main.querySelector('#aprev').onclick = function () { go(addDays(d.day, -1)); };
    main.querySelector('#anext').onclick = function () { go(addDays(d.day, 1)); };
    main.querySelector('#aday').onchange = function () { if (this.value) go(this.value); };
    main.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { go(b.dataset.go); }; });
    var tb = main.querySelector('#atoday'); if (tb) tb.onclick = function () { go(d.today); };
    var bk = main.querySelector('#abook'); if (bk) bk.onclick = function () { book(Object.assign({}, e2, { after: function (x) { go(x.day); if (x.day === d.day) again(); } }), null, { day: d.day >= d.today ? d.day : d.today }); };
    main.querySelectorAll('[data-aci]').forEach(function (b) { b.onclick = function (ev) { ev.stopPropagation(); checkin(e2, list.find(function (a) { return a.id === b.dataset.aci; })); }; });
    main.querySelectorAll('[data-ap]').forEach(function (tr) {
      var open = function () { actions(e2, list.find(function (a) { return a.id === tr.dataset.ap; }), s.noshow_warn || 0); };
      tr.onclick = open; tr.onkeydown = function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
    });
  }

  // ---------- Desk: "Coming up" in the Waiting column ----------
  function comingUp(list) {
    var up = (list || []).filter(function (a) { return a.status === 'booked'; });
    if (!up.length) return '';
    return '<div class="dcoming"><div class="d" style="font-weight:600;color:#C9D0E4">Coming up</div>' + up.slice(0, 6).map(function (a) {
      return '<div class="dtk appt"><b>' + t12(a.at) + ' · ' + esc(a.client_name) + '</b><span class="d">' + esc(a.service_names) + (a.student_name ? ' · asked for ' + esc(a.student_name) : '') + '</span>' +
        '<button type="button" class="btn small" data-dci="' + a.id + '">Check in</button></div>';
    }).join('') + (up.length > 6 ? '<a class="d" href="#appts" style="color:#C9D0E4">and ' + (up.length - 6) + ' more</a>' : '') + '</div>';
  }

  // ---------- Client page ----------
  async function clientList(env, client, box) {
    if (!box) return;
    var r = await env.sb.rpc('va_client_appts', { p_client: client.id });
    if (r.error || !document.body.contains(box)) return;
    var today = env.today, up = r.data.filter(function (a) { return a.status === 'booked' && a.day >= today; }), past = r.data.filter(function (a) { return up.indexOf(a) === -1; });
    var ns = r.data.filter(function (a) { return a.status === 'no_show'; }).length;
    box.innerHTML = '<div class="cc-h" style="margin:14px 0 6px">Appointments</div>' +
      (up.length ? up.map(function (a) { return '<div class="cc-vr" style="cursor:default;grid-template-columns:96px 1fr"><span class="dt">' + esc(dLong(a.day)) + '</span><span class="sv"><b style="font-weight:500">' + t12(a.at) + ' · ' + esc(a.service_names) + '</b><small>' + (a.student_name ? esc(a.student_name) : 'any student') + '</small></span></div>'; }).join('') : '<div class="smut" style="font-size:13.5px">Nothing booked.</div>') +
      (past.length ? '<div class="smut" style="font-size:13px;margin-top:4px">Past appointments: ' + past.length + ' · ' + past.filter(function (a) { return a.status === 'checked_in'; }).length + ' kept' + (ns ? ' · <b style="color:var(--red)">' + ns + ' no-show' + (ns === 1 ? '' : 's') + '</b>' : '') + '</div>' : '');
    var b = box.querySelector('#cbk'); if (b) b.onclick = function () { book(Object.assign({}, env, { after: function () { clientList(env, client, box); } }), null, { client: client }); };
  }

  window.VAAppts = { settings: settings, book: book, checkin: checkin, dayView: dayView, comingUp: comingUp, clientList: clientList };
})();
