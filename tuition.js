/* Vono Academy: tuition and payments. Settings card, the student's ledger, receipts and statements,
   and the Tuition report. Used by director.html. */
(function () {
  'use strict';
  var WAYS = { cash: 'Cash', card: 'Card', check: 'Check', aid: 'Financial aid', other: 'Other' };
  var WHEN = { enroll: 'At enrollment', manual: 'Added by hand', per_hour: 'Per hour (added by hand)' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(v) { var n = Number(v) || 0; return (n < 0 ? '–' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fd(d) { return d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—'; }
  function num(v) { var n = parseFloat(String(v || '').replace(/[$,\s]/g, '')); return isNaN(n) ? null : Math.round(n * 100) / 100; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function printDoc(title, html) {
    var w = window.open('', '_blank'); if (!w) { VA.toast('Allow pop-ups to print', true); return; }
    w.document.write('<!doctype html><title>' + esc(title) + '</title><style>body{font:14px/1.5 Inter,Arial,sans-serif;color:#14213D;max-width:760px;margin:32px auto;padding:0 16px}h1{font-size:20px;margin:0 0 4px}.d{color:#666;font-size:12px}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left}.num{text-align:right}.big{font-size:22px;font-weight:700}.void td{color:#999;text-decoration:line-through}</style>' + html + '<script>window.onload=function(){window.print()}<\/script>');
    w.document.close();
  }

  // ---------- Settings → Tuition ----------
  async function settings(env) {
    var box = document.getElementById('tuitionset'); if (!box) return;
    var r = await env.sb.rpc('va_tuition_settings');
    if (r.error) { box.innerHTML = '<h2 style="margin:0">Tuition</h2><div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    var t = r.data; t.charges = t.charges || []; t.ways = t.ways || [];
    function draw() {
      box.innerHTML = '<h2 style="margin:0">Tuition</h2><div class="muted" style="font-size:14px">Track what each student owes and pays. Leave this off if tuition is handled somewhere else (like a community college business office).</div>' +
        '<label class="cfagree"><input type="checkbox" id="ton"' + (t.on ? ' checked' : '') + '> <b>Track tuition for this program</b></label>' +
        '<div id="tbody"' + (t.on ? '' : ' hidden') + ' style="display:flex;flex-direction:column;gap:10px">' +
        '<div class="label-caps">Charges</div><div class="table-wrap"><table class="t"><thead><tr><th>Charge</th><th class="num">Amount</th><th>When</th><th></th></tr></thead><tbody>' +
        t.charges.map(function (c, i) {
          return '<tr><td><input data-c="name" data-i="' + i + '" value="' + esc(c.name) + '" aria-label="Charge name"></td><td class="num"><input data-c="amount" data-i="' + i + '" value="' + esc(c.amount) + '" inputmode="decimal" style="width:120px;text-align:right" aria-label="Amount"></td>' +
            '<td><select data-c="when" data-i="' + i + '" aria-label="When">' + Object.keys(WHEN).map(function (k) { return '<option value="' + k + '"' + (c.when === k ? ' selected' : '') + '>' + WHEN[k] + '</option>'; }).join('') + '</select></td>' +
            '<td><button type="button" class="lnk" data-cdel="' + i + '">Remove</button></td></tr>';
        }).join('') + '</tbody></table></div><button type="button" class="btn secondary small" id="tadd" style="align-self:flex-start">+ Add a charge</button>' +
        '<div class="label-caps">Ways to pay</div><div class="cfsvcs">' + Object.keys(WAYS).map(function (k) { var on = t.ways.indexOf(k) !== -1; return '<label class="svcchip' + (on ? ' on' : '') + '"><input type="checkbox" data-way="' + k + '"' + (on ? ' checked' : '') + '> ' + WAYS[k] + '</label>'; }).join('') + '</div>' +
        '<div class="muted" style="font-size:13px">Who can see balances: directors, and logins with “Tuition and payments” checked under Staff. Instructors don’t see it unless you turn it on for them.</div></div>' +
        '<div class="error-box" id="terr" hidden></div><div><button class="btn" id="tsave" type="button">Save tuition settings</button></div>';
      box.querySelector('#ton').onchange = function () { pull(); t.on = this.checked; draw(); };
      box.querySelector('#tadd').onclick = function () { pull(); t.charges.push({ name: '', amount: '', when: 'enroll' }); draw(); };
      box.querySelectorAll('[data-cdel]').forEach(function (b) { b.onclick = function () { pull(); t.charges.splice(+b.dataset.cdel, 1); draw(); }; });
      box.querySelectorAll('[data-way]').forEach(function (x) { x.onchange = function () { x.parentNode.classList.toggle('on', x.checked); }; });
      box.querySelector('#tsave').onclick = async function () {
        pull(); var e = box.querySelector('#terr'); this.disabled = true;
        var x = await env.sb.rpc('va_tuition_settings_save', { p: { on: t.on, charges: t.charges.map(function (c) { return { id: c.id, name: c.name, amount: num(c.amount), when: c.when }; }), ways: t.ways } });
        this.disabled = false;
        if (x.error) { e.hidden = false; e.textContent = env.errText(x.error); return; }
        e.hidden = true; env.toast('Tuition settings saved'); if (env.after) env.after();
      };
    }
    function pull() {
      box.querySelectorAll('[data-c]').forEach(function (x) { t.charges[+x.dataset.i][x.dataset.c] = x.value; });
      t.ways = Array.prototype.map.call(box.querySelectorAll('[data-way]:checked'), function (x) { return x.dataset.way; });
    }
    draw();
  }

  // ---------- Student page → Tuition ----------
  async function studentCard(env, s, box) {
    if (!box) return;
    var r = await env.sb.rpc('va_tuition_student', { p_student: s.id });
    if (!document.body.contains(box)) return;
    if (r.error) { box.innerHTML = '<h2 style="margin:0">Tuition</h2><div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    var d = r.data, sum = d.sum, st = d.settings || {}, plan = sum.plan;
    var live = d.entries.filter(function (e) { return !e.voided_at; });
    var bal = 0;
    var rows = d.entries.map(function (e) {
      if (!e.voided_at) bal += e.kind === 'charge' ? Number(e.amount) : -Number(e.amount);
      var what = esc(e.name) + (e.kind === 'payment' ? ' <span class="d">' + [WAYS[e.method] && WAYS[e.method] !== e.name ? esc(WAYS[e.method]) : '', e.receipt_no ? 'receipt ' + e.receipt_no : ''].filter(Boolean).map(function (x) { return '· ' + x; }).join(' ') + '</span>' : e.kind === 'credit' ? ' <span class="d">· credit</span>' : '') +
        (e.note ? '<div class="d">' + esc(e.note) + '</div>' : '') + (e.voided_at ? '<div class="d" style="color:var(--red)">Voided by ' + esc(e.voided_by_name || '') + ': ' + esc(e.void_reason || '') + '</div>' : '');
      return '<tr class="' + (e.voided_at ? 'tvoid' : '') + '"><td>' + fd(e.entry_date) + '</td><td>' + what + '</td><td class="num">' + (e.kind === 'charge' ? money(e.amount) : '') + '</td><td class="num">' + (e.kind !== 'charge' ? money(e.amount) : '') + '</td><td class="num">' + (e.voided_at ? '' : money(bal)) + '</td>' +
        '<td class="noprint">' + (e.voided_at ? '' : (e.kind === 'payment' ? '<button type="button" class="lnk" data-rcpt="' + e.id + '">Receipt</button> ' : '') + '<button type="button" class="lnk" data-void="' + e.id + '" style="color:var(--red)">Void</button>') + '</td></tr>';
    }).reverse().join('');
    var hasEnroll = (st.charges || []).some(function (c) { return c.when === 'enroll' && Number(c.amount) > 0 && !live.some(function (e) { return e.kind === 'charge' && e.name === c.name; }); });
    box.innerHTML = '<div class="head" style="margin:0 0 10px"><h2 style="margin:0">Tuition</h2></div>' +
      '<div class="ttiles"><div class="ttile"><div class="label-caps">Balance</div><div class="tnum">' + money(sum.balance) + '</div><div class="d">' + money(sum.charges) + ' charged · ' + money(Number(sum.paid) + Number(sum.credits)) + ' paid</div></div>' +
      '<div class="ttile ' + (Number(sum.past_due) > 0 ? 'low' : '') + '"><div class="label-caps">Past due</div><div class="tnum">' + money(sum.past_due) + '</div><div class="d">' + (plan ? (plan.next_due ? 'Next ' + money(plan.amount) + ' due ' + fd(plan.next_due) : 'Paid off') : 'No payment plan') + '</div></div>' +
      '<div class="ttile"><div class="label-caps">Plan</div><div style="font-weight:600;font-size:16px;margin-top:6px">' + (plan ? money(plan.amount) + ' on the ' + ordinal(plan.day) : '—') + '</div><div class="d">' + (plan ? (plan.left ? plan.left + ' payment' + (plan.left === 1 ? '' : 's') + ' left' : '') + ' · since ' + fd(plan.start) : '') + '</div></div></div>' +
      (hasEnroll ? '<div class="flag" style="margin:10px 0"><div><div class="t">Enrollment charges aren’t on the ledger yet</div><div class="d">' + (st.charges || []).filter(function (c) { return c.when === 'enroll'; }).map(function (c) { return esc(c.name) + ' ' + money(c.amount); }).join(' · ') + '</div></div><button class="btn small" id="tenr" type="button">Add them</button></div>' : '') +
      '<div class="table-wrap" style="margin-top:10px"><table class="t"><thead><tr><th>Date</th><th>What</th><th class="num">Charge</th><th class="num">Paid</th><th class="num">Balance</th><th class="noprint"></th></tr></thead><tbody>' + (rows || '<tr><td colspan="6" class="muted">Nothing on the ledger yet.</td></tr>') + '</tbody></table></div>' +
      '<div class="row" style="justify-content:flex-start;flex-wrap:wrap;margin-top:10px"><button class="btn" id="tpay" type="button" style="flex:0 0 auto">Record a payment</button><button class="btn secondary" id="tchg" type="button" style="flex:0 0 auto">Add a charge or credit</button>' +
      '<button class="btn secondary" id="tplan" type="button" style="flex:0 0 auto">Payment plan</button><button class="btn secondary" id="tstm" type="button" style="flex:0 0 auto">Print statement</button></div>';
    var again = function () { studentCard(env, s, box); };
    var en = box.querySelector('#tenr'); if (en) en.onclick = async function () { this.disabled = true; var x = await env.sb.rpc('va_tuition_add_enroll', { p_student: s.id }); if (x.error) { this.disabled = false; return env.toast(env.errText(x.error), true); } env.toast('Enrollment charges added'); again(); };
    box.querySelector('#tpay').onclick = function () { payForm(env, s, st, again); };
    box.querySelector('#tchg').onclick = function () { chargeForm(env, s, st, again); };
    box.querySelector('#tplan').onclick = function () { planForm(env, s, plan, sum, again); };
    box.querySelector('#tstm').onclick = function () { statement(env, s, d); };
    box.querySelectorAll('[data-rcpt]').forEach(function (b) { b.onclick = function () { receipt(env, s, d.entries.find(function (e) { return e.id === b.dataset.rcpt; }), sum); }; });
    box.querySelectorAll('[data-void]').forEach(function (b) {
      b.onclick = function () {
        var e = d.entries.find(function (x) { return x.id === b.dataset.void; });
        var m = VA.modal('<h2 style="margin:0">Void this entry?</h2><div class="muted" style="font-size:14px">' + esc(e.name) + ' · ' + money(e.amount) + ' · ' + fd(e.entry_date) + '. It stays on the ledger, crossed out, with your name and reason.</div>' +
          '<div class="field"><label for="tvr">Why</label><input id="tvr" placeholder="For example: entered twice"></div><div class="error-box" id="tve" hidden></div>' +
          '<div class="row"><button class="btn secondary" id="tvc" type="button">Cancel</button><button class="btn danger" id="tvs" type="button">Void it</button></div>');
        m.el.querySelector('#tvc').onclick = m.close;
        m.el.querySelector('#tvs').onclick = async function () {
          var x = await env.sb.rpc('va_tuition_void', { p_entry: e.id, p_reason: m.el.querySelector('#tvr').value });
          if (x.error) { var er = m.el.querySelector('#tve'); er.hidden = false; er.textContent = env.errText(x.error); return; }
          m.close(); env.toast('Voided'); again();
        };
      };
    });
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  function payForm(env, s, st, after) {
    var ways = (st.ways && st.ways.length ? st.ways : Object.keys(WAYS));
    var m = VA.modal('<h2 style="margin:0">Record a payment</h2><div class="muted" style="font-size:14px">' + esc(s.first_name + ' ' + s.last_name) + '</div>' +
      '<div class="row"><div class="field"><label for="pa">Amount</label><input id="pa" inputmode="decimal" placeholder="0.00"></div><div class="field"><label for="pd">Date</label><input type="date" id="pd" value="' + today() + '"></div></div>' +
      '<div class="label-caps">Paid with</div><div class="paybtns">' + ways.map(function (k) { return '<button type="button" class="btn secondary" data-pm="' + k + '">' + WAYS[k] + '</button>'; }).join('') + '</div>' +
      '<div class="field"><label for="pn">For (shows on the receipt)</label><input id="pn" value="Tuition payment"></div><div class="field"><label for="pno">Note (optional)</label><input id="pno" placeholder="Check number, aid award, etc."></div>' +
      '<label class="cfagree"><input type="checkbox" id="pr" checked> Print a receipt</label><div class="error-box" id="pe" hidden></div>' +
      '<div class="row"><button class="btn secondary" id="pc" type="button">Cancel</button><button class="btn" id="ps" type="button">Save payment</button></div>');
    var method = null;
    m.el.querySelectorAll('[data-pm]').forEach(function (b) { b.onclick = function () { method = b.dataset.pm; m.el.querySelectorAll('[data-pm]').forEach(function (x) { x.classList.toggle('picked', x === b); }); if (method === 'aid' && m.el.querySelector('#pn').value === 'Tuition payment') m.el.querySelector('#pn').value = 'Financial aid'; }; });
    m.el.querySelector('#pc').onclick = m.close;
    m.el.querySelector('#ps').onclick = async function () {
      var e = m.el.querySelector('#pe'), amt = num(m.el.querySelector('#pa').value);
      if (!amt) { e.hidden = false; e.textContent = 'Enter the amount.'; return; }
      if (!method) { e.hidden = false; e.textContent = 'Pick how they paid.'; return; }
      this.disabled = true;
      var x = await env.sb.rpc('va_tuition_add', { p_student: s.id, p_kind: 'payment', p_name: m.el.querySelector('#pn').value, p_amount: amt, p_method: method, p_date: m.el.querySelector('#pd').value || null, p_note: m.el.querySelector('#pno').value });
      if (x.error) { this.disabled = false; e.hidden = false; e.textContent = env.errText(x.error); return; }
      var pr = m.el.querySelector('#pr').checked; m.close(); env.toast('Payment saved · receipt ' + x.data);
      if (pr) {
        var y = await env.sb.rpc('va_tuition_student', { p_student: s.id });
        if (!y.error) receipt(env, s, y.data.entries.find(function (q) { return q.receipt_no === x.data; }), y.data.sum);
      }
      after();
    };
  }

  function chargeForm(env, s, st, after) {
    var list = (st.charges || []);
    var m = VA.modal('<h2 style="margin:0">Add a charge or credit</h2><div class="muted" style="font-size:14px">' + esc(s.first_name + ' ' + s.last_name) + '</div>' +
      '<div class="seg2" role="group"><button type="button" class="btn secondary small picked" data-kd="charge">Charge (adds to what they owe)</button><button type="button" class="btn secondary small" data-kd="credit">Credit (takes off what they owe)</button></div>' +
      (list.length ? '<div class="field"><label for="cq">Pick a charge</label><select id="cq"><option value="">Something else</option>' + list.map(function (c, i) { return '<option value="' + i + '">' + esc(c.name) + (c.when === 'per_hour' ? ' (' + money(c.amount) + ' an hour)' : ' · ' + money(c.amount)) + '</option>'; }).join('') + '</select></div>' : '') +
      '<div class="row"><div class="field"><label for="cn">What it’s for</label><input id="cn"></div><div class="field" id="chw" hidden><label for="ch">Hours</label><input id="ch" inputmode="decimal"></div></div>' +
      '<div class="row"><div class="field"><label for="ca">Amount</label><input id="ca" inputmode="decimal" placeholder="0.00"></div><div class="field"><label for="cd">Date</label><input type="date" id="cd" value="' + today() + '"></div></div>' +
      '<div class="field"><label for="cno">Note (optional)</label><input id="cno"></div><div class="error-box" id="ce" hidden></div>' +
      '<div class="row"><button class="btn secondary" id="cc" type="button">Cancel</button><button class="btn" id="cs" type="button">Save</button></div>');
    var kind = 'charge', per = null;
    m.el.querySelectorAll('[data-kd]').forEach(function (b) { b.onclick = function () { kind = b.dataset.kd; m.el.querySelectorAll('[data-kd]').forEach(function (x) { x.classList.toggle('picked', x === b); }); }; });
    var q = m.el.querySelector('#cq');
    if (q) q.onchange = function () {
      var c = list[+q.value]; per = c && c.when === 'per_hour' ? Number(c.amount) : null;
      m.el.querySelector('#chw').hidden = !per;
      if (c) { m.el.querySelector('#cn').value = c.name; m.el.querySelector('#ca').value = per ? '' : Number(c.amount).toFixed(2); }
    };
    m.el.querySelector('#ch').oninput = function () { var h = num(this.value); m.el.querySelector('#ca').value = per && h ? (Math.round(per * h * 100) / 100).toFixed(2) : ''; };
    m.el.querySelector('#cc').onclick = m.close;
    m.el.querySelector('#cs').onclick = async function () {
      var e = m.el.querySelector('#ce'), amt = num(m.el.querySelector('#ca').value), name = m.el.querySelector('#cn').value.trim();
      if (per && num(m.el.querySelector('#ch').value)) name += ' (' + num(m.el.querySelector('#ch').value) + ' hrs × ' + money(per) + ')';
      if (!amt) { e.hidden = false; e.textContent = 'Enter the amount.'; return; }
      this.disabled = true;
      var x = await env.sb.rpc('va_tuition_add', { p_student: s.id, p_kind: kind, p_name: name, p_amount: amt, p_method: null, p_date: m.el.querySelector('#cd').value || null, p_note: m.el.querySelector('#cno').value });
      if (x.error) { this.disabled = false; e.hidden = false; e.textContent = env.errText(x.error); return; }
      m.close(); env.toast(kind === 'charge' ? 'Charge added' : 'Credit added'); after();
    };
  }

  function planForm(env, s, plan, sum, after) {
    var m = VA.modal('<h2 style="margin:0">Payment plan</h2><div class="muted" style="font-size:14px">' + esc(s.first_name + ' ' + s.last_name) + ' · balance ' + money(sum.balance) + '</div>' +
      '<div class="row"><div class="field"><label for="pla">Monthly payment</label><input id="pla" inputmode="decimal" value="' + (plan ? Number(plan.amount).toFixed(2) : '') + '"></div>' +
      '<div class="field"><label for="pld">Due on day</label><input id="pld" type="number" min="1" max="28" value="' + (plan ? plan.day : 1) + '"></div>' +
      '<div class="field"><label for="pls">Starting</label><input type="date" id="pls" value="' + (plan ? plan.start : today()) + '"></div></div>' +
      '<div class="d" id="plh"></div><div class="error-box" id="ple" hidden></div>' +
      '<div class="row">' + (plan ? '<button class="btn secondary" id="plx" type="button">Remove plan</button>' : '<button class="btn secondary" id="plc" type="button">Cancel</button>') + '<button class="btn" id="plsv" type="button">Save plan</button></div>');
    var hint = function () { var a = num(m.el.querySelector('#pla').value); m.el.querySelector('#plh').textContent = a && sum.balance > 0 ? 'About ' + Math.ceil(sum.balance / a) + ' payments to pay off ' + money(sum.balance) + '.' : ''; };
    m.el.querySelector('#pla').oninput = hint; hint();
    var save = async function (amount) {
      var x = await env.sb.rpc('va_tuition_plan_save', { p_student: s.id, p_amount: amount, p_day: +m.el.querySelector('#pld').value, p_start: m.el.querySelector('#pls').value || null });
      if (x.error) { var e = m.el.querySelector('#ple'); e.hidden = false; e.textContent = env.errText(x.error); return; }
      m.close(); env.toast(amount == null ? 'Plan removed' : 'Plan saved'); after();
    };
    var c = m.el.querySelector('#plc'); if (c) c.onclick = m.close;
    var xb = m.el.querySelector('#plx'); if (xb) xb.onclick = function () { save(null); };
    m.el.querySelector('#plsv').onclick = function () { var a = num(m.el.querySelector('#pla').value); if (!a) { var e = m.el.querySelector('#ple'); e.hidden = false; e.textContent = 'Enter the monthly payment.'; return; } save(a); };
  }

  function receipt(env, s, e, sum) {
    if (!e) return;
    printDoc('Receipt ' + e.receipt_no, '<div class="d">' + esc(env.schoolName || '') + '</div><h1>Payment receipt</h1><div class="d">Receipt ' + e.receipt_no + ' · ' + fd(e.entry_date) + '</div>' +
      '<table><tr><td>Student</td><td><b>' + esc(s.first_name + ' ' + s.last_name) + '</b> (ID ' + esc(s.student_code || '') + ')</td></tr><tr><td>For</td><td>' + esc(e.name) + '</td></tr>' +
      '<tr><td>Paid with</td><td>' + esc(WAYS[e.method] || '') + (e.note ? ' · ' + esc(e.note) : '') + '</td></tr><tr><td>Amount</td><td class="big">' + money(e.amount) + '</td></tr>' +
      '<tr><td>Balance after today</td><td>' + money(sum.balance) + '</td></tr></table><p class="d">Received by ' + esc(e.created_by_name || '') + '. Thank you.</p>');
  }

  function statement(env, s, d) {
    var bal = 0, rows = d.entries.filter(function (e) { return !e.voided_at; }).map(function (e) {
      bal += e.kind === 'charge' ? Number(e.amount) : -Number(e.amount);
      return '<tr><td>' + fd(e.entry_date) + '</td><td>' + esc(e.name) + (e.receipt_no ? ' · receipt ' + e.receipt_no : '') + '</td><td class="num">' + (e.kind === 'charge' ? money(e.amount) : '') + '</td><td class="num">' + (e.kind !== 'charge' ? money(e.amount) : '') + '</td><td class="num">' + money(bal) + '</td></tr>';
    }).join(''), p = d.sum.plan;
    printDoc('Statement ' + s.first_name + ' ' + s.last_name, '<div class="d">' + esc(env.schoolName || '') + '</div><h1>Tuition statement</h1><div class="d">' + esc(s.first_name + ' ' + s.last_name) + ' · ID ' + esc(s.student_code || '') + ' · ' + fd(today()) + '</div>' +
      '<table><thead><tr><th>Date</th><th>What</th><th class="num">Charge</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p><b>Balance: ' + money(d.sum.balance) + '</b>' + (Number(d.sum.past_due) > 0 ? ' · <b style="color:#B91C1C">Past due: ' + money(d.sum.past_due) + '</b>' : '') + '</p>' +
      (p && p.next_due ? '<p>Payment plan: ' + money(p.amount) + ' on the ' + ordinal(p.day) + ' of each month. Next payment due ' + fd(p.next_due) + '.</p>' : ''));
  }

  // ---------- Reports → Tuition ----------
  async function report(env, body) {
    var ym = env.state.ym || today().slice(0, 7);
    var from = ym + '-01', last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
    var r = await env.sb.rpc('va_tuition_overview', { p_from: from, p_to: last });
    if (r.error) { body.innerHTML = '<div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    var d = r.data, byId = env.studentById;
    var owed = d.students.reduce(function (a, x) { return a + Math.max(0, Number(x.balance)); }, 0);
    var past = d.students.filter(function (x) { return Number(x.past_due) > 0; });
    var pastTot = past.reduce(function (a, x) { return a + Number(x.past_due); }, 0);
    var coll = d.collected.reduce(function (a, x) { return a + Number(x.amount); }, 0);
    var months = []; var b = new Date(); for (var i = 0; i < 18; i++) { var t = new Date(Date.UTC(b.getFullYear(), b.getMonth() - i, 1)); months.push(t.toISOString().slice(0, 7)); }
    var nm = function (id) { var s = byId[id]; return s ? (s.last_name ? s.last_name + ', ' + s.first_name : s.first_name) : '—'; };
    var mi = months.indexOf(ym);
    var tile = function (k, v, sub, color) { return '<div class="rtl"><span>' + k + '</span><b' + (color ? ' style="color:' + color + '"' : '') + '>' + v + '</b><small>' + sub + '</small></div>'; };
    body.innerHTML = '<div class="rtool noprint"><div class="rmon"><button type="button" id="tmp" aria-label="Month before"' + (mi >= months.length - 1 ? ' disabled' : '') + '>‹</button><label for="tym" class="sr-only">Month</label><select id="tym">' + months.map(function (m) { return '<option value="' + m + '"' + (m === ym ? ' selected' : '') + '>' + new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) + '</option>'; }).join('') + '</select><button type="button" id="tmn" aria-label="Next month"' + (mi <= 0 ? ' disabled' : '') + '>›</button></div>' +
      '<span class="sp"></span><button class="btn secondary" id="tprint" type="button">Print / PDF</button><button class="btn secondary" id="tcsv" type="button">Download spreadsheet</button></div>' +
      '<div class="rtiles c3">' + tile('Collected in ' + esc(new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })), money(coll), d.collected.length ? esc(d.collected.map(function (x) { return (WAYS[x.method] || x.method) + ' ' + money(x.amount); }).join(' · ')) : 'No payments') +
        tile('Total owed', money(owed), (function (n) { return n + ' student' + (n === 1 ? '' : 's'); })(d.students.filter(function (x) { return Number(x.balance) > 0; }).length) + ' with a balance') +
        tile('Past due', money(pastTot), past.length + ' student' + (past.length === 1 ? '' : 's'), past.length ? '#B42318' : '') + '</div>' +
      '<section class="card" style="padding:6px 20px;margin-bottom:14px"><h2 style="margin:12px 0 2px;font-size:17px">Balances</h2><div class="table-wrap"><table class="rt"><thead><tr><th scope="col">Student</th><th scope="col" class="num">Charged</th><th scope="col" class="num">Paid</th><th scope="col" class="num">Balance</th><th scope="col" class="num">Past due</th><th scope="col">Plan</th></tr></thead><tbody>' +
      (d.students.length ? d.students.map(function (x) {
        var pd = Number(x.past_due) > 0, bal = Number(x.balance);
        var plan = bal <= 0 && Number(x.charges) > 0 ? '<span class="rchip t">Paid in full</span>' : x.plan ? '<span class="rchip ' + (pd ? 'r' : 'g') + '">' + money(x.plan.amount) + ' on the ' + ordinal(x.plan.day) + (pd ? ' · late' : '') + '</span>' : (pd ? '<span class="rchip r">Past due</span>' : '<span class="muted">—</span>');
        return '<tr class="clickable" data-tst="' + x.id + '" style="cursor:pointer"><td>' + (env.whoCell && byId[x.id] ? env.whoCell(byId[x.id]) : '<b>' + esc(nm(x.id)) + '</b>') + '</td><td class="num mu">' + money(x.charges) + '</td><td class="num mu">' + money(Number(x.paid) + Number(x.credits)) + '</td><td class="num">' + money(x.balance) + '</td>' +
          '<td class="num"' + (pd ? ' style="color:var(--red)"' : ' class="mu"') + '>' + (pd ? money(x.past_due) : '—') + '</td><td>' + plan + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="muted" style="padding:16px 10px">No tuition entered yet. Open a student and use their Tuition card.</td></tr>') + '</tbody></table></div></section>' +
      (d.payments.length ? '<section class="card" style="padding:6px 20px"><h2 style="margin:12px 0 2px;font-size:17px">Payments this month</h2><div class="table-wrap"><table class="rt"><thead><tr><th scope="col">Date</th><th scope="col">Receipt</th><th scope="col">Student</th><th scope="col">For</th><th scope="col">Paid with</th><th scope="col" class="num">Amount</th></tr></thead><tbody>' +
        d.payments.map(function (p) { return '<tr><td>' + fd(p.date) + '</td><td class="mu">' + (p.receipt_no || '') + '</td><td>' + esc(nm(p.student_id)) + '</td><td>' + esc(p.name) + '</td><td>' + esc(WAYS[p.method] || '') + '</td><td class="num">' + money(p.amount) + '</td></tr>'; }).join('') + '</tbody></table></div></section>' : '');
    body.querySelector('#tym').onchange = function () { env.state.ym = this.value; report(env, body); };
    body.querySelector('#tmp').onclick = function () { if (mi < months.length - 1) { env.state.ym = months[mi + 1]; report(env, body); } };
    body.querySelector('#tmn').onclick = function () { if (mi > 0) { env.state.ym = months[mi - 1]; report(env, body); } };
    body.querySelectorAll('[data-tst]').forEach(function (tr) { tr.onclick = function () { location.hash = 'student/' + tr.dataset.tst; }; });
    body.querySelector('#tprint').onclick = function () { window.print(); };
    body.querySelector('#tcsv').onclick = function () {
      var lines = [['Student', 'Student ID', 'Charged', 'Paid', 'Balance', 'Past due', 'Plan']].concat(d.students.map(function (x) { var s = byId[x.id] || {}; return [nm(x.id), s.student_code || '', x.charges, Number(x.paid) + Number(x.credits), x.balance, x.past_due, x.plan ? x.plan.amount + ' on day ' + x.plan.day : '']; }));
      var csv = lines.map(function (l) { return l.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'Tuition balances ' + ym + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    };
  }

  window.VATuition = { settings: settings, studentCard: studentCard, report: report };
})();
