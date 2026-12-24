// Vono Academy: service checks.
// The student asks for a check on work done on a manikin or another student. The instructor checks it off,
// and only then does it go on the student's record. The database keeps the limit and checks every login.
(function () {
  'use strict';
  function css() {
    if (document.getElementById('ckcss')) return;
    var s = document.createElement('style'); s.id = 'ckcss';
    s.textContent = '.ck{display:flex;flex-direction:column;gap:16px;max-width:900px;font-size:15px;line-height:1.45}.ck h1{font-size:30px;letter-spacing:-.015em}.ck .sub{color:var(--muted);margin-top:5px}.ck button{font-family:Inter,sans-serif}.ck button:focus-visible,.cks button:focus-visible,.cks select:focus-visible{outline:3px solid var(--navy);outline-offset:2px}' +
      '.ckseg{align-self:flex-start;display:inline-flex;max-width:100%;overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:12px;padding:4px;gap:2px}.ckseg button{min-height:44px;padding:0 14px;border:0;border-radius:9px;background:none;font-weight:600;font-size:14px;white-space:nowrap;color:#3B4660;cursor:pointer}.ckseg button.on{background:var(--navy);color:#fff}' +
      '.ckc{background:#fff;border-radius:16px;box-shadow:var(--shadow);padding:18px 20px;display:flex;flex-direction:column;gap:14px}.ckh{display:flex;align-items:flex-start;gap:14px}.ckh .sav{width:46px;height:46px;font-size:15px;flex:0 0 auto}.ckh .t{flex:1;min-width:0}.ckh .w{font-weight:600;color:#3B4660}.ckh h2{font-size:21px;line-height:1.25;margin:1px 0 3px}.ckh .s{font-size:14px;color:var(--muted)}.cktag{display:inline-block;flex:0 0 auto;font-size:13px;font-weight:600;border-radius:99px;padding:5px 11px;white-space:nowrap}.cktag.late{background:#FEF0C7;color:#6B4700}.cktag.who{background:#E6ECF8;color:#22407F}' +
      '.ckr{background:var(--bg);border-radius:12px;padding:11px 14px;font-size:14px;color:#3B4660}.ckr b{font-weight:600;color:var(--ink)}.ckb{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.ckb .btn{min-height:48px;flex:1 1 100px}.ckb .btn.ok{flex:1.4 1 130px}.ckn{display:flex;align-items:center;justify-content:space-between;gap:2px;margin-right:6px}.ckn span{min-width:74px;text-align:center;font-weight:600}.ckn button,.cks .st button{width:48px;height:48px;border-radius:12px;border:1px solid var(--field);background:#fff;color:var(--ink);font-size:22px;cursor:pointer}.ckn button:disabled,.cks .st button:disabled{opacity:.4;cursor:default}' +
      '.ckw{background:#FEF6E2;border-radius:12px;padding:14px;color:#6B4700}.ckw>div:first-child{font-size:14px;font-weight:600;margin-bottom:10px}.ckw>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.ckw button{min-height:46px;padding:0 15px;border-radius:11px;border:1px solid #C9A24A;background:#fff;color:#6B4700;font-weight:600;font-size:14px;cursor:pointer}.ckw button.x{border:0;background:none}' +
      '.ckf{background:#fff;border-radius:16px;box-shadow:var(--shadow);padding:18px 20px 6px}.ckf h2{font-size:18px;margin-bottom:8px}.ckf .r{border-top:1px solid var(--line);padding:13px 0;display:flex;justify-content:space-between;align-items:center;gap:12px}.ckf b{font-weight:600}.ckf small{display:block;font-size:13px;color:var(--muted)}.ckf .btn{min-height:44px;flex:0 0 auto}.cke{text-align:center;padding:34px 24px}.cke b{font:700 20px "Space Grotesk",sans-serif;display:block;margin-bottom:4px}' +
      '#checkbar{padding:16px 28px 0}#checkbar a{display:flex;align-items:center;justify-content:space-between;gap:14px;background:var(--navy);color:#fff;border-radius:14px;padding:10px 12px 10px 18px;text-decoration:none;font-weight:600;font-size:15px}#checkbar a span:last-child{background:#fff;color:var(--ink);border-radius:10px;padding:10px 16px;font-size:14px;white-space:nowrap}#checkbar a:focus-visible{outline:3px solid var(--gold);outline-offset:2px}#menubtn .ckm{background:#F59E0B;color:#1F1300;border-radius:99px;font-size:12px;font-weight:700;padding:1px 8px}' +
      '.ckask{gap:12px!important}.ckask .top{display:flex;justify-content:space-between;align-items:center;gap:12px}.ckask .top b{display:block;font-size:16px;font-weight:600}.ckask .top small,.ckask .note{font-size:13px;color:var(--muted)}.ckdots{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:100px}.ckdots i{width:14px;height:14px;border-radius:50%;box-sizing:border-box;border:2px solid #3157A8}.ckdots i.on{background:#3157A8}.ckask .btn{min-height:54px;font-size:16px;border-radius:14px}.ckask .btn:disabled{background:#E9ECF1;color:var(--muted);opacity:1}.ckl{border-top:1px solid #F0F2F5;padding:12px 0}.ckl:last-child{padding-bottom:2px}.ckl .h{display:flex;justify-content:space-between;align-items:center;gap:10px}.ckl b{font-weight:600}.ckl small{display:block;font-size:13px;color:var(--muted);margin-top:1px}.ckl .why{margin-top:10px;background:#FEF6E2;color:#6B4700;border-radius:12px;padding:11px 13px;font-size:14px}.ckl .lnk{min-height:44px;font-size:14px}.ckl .lnk:disabled{color:var(--muted);cursor:default}.ckchip{flex:0 0 auto;font-size:13px;font-weight:600;border-radius:99px;padding:5px 11px;background:#E6ECF8;color:#22407F}.ckchip.ok{background:#E0F2EF;color:#115E59}.ckchip.no{background:#FEF0C7;color:#6B4700}' +
      '#mychecks{margin:14px 14px 0;display:flex;flex-direction:column;gap:10px}#mychecks[hidden]{display:none}.cknews{border-radius:16px;padding:14px 16px;display:flex;align-items:center;gap:12px;background:#0F766E;color:#fff}.cknews svg{flex:0 0 auto}.cknews>div{flex:1;min-width:0}.cknews b{display:block;font-size:16px;font-weight:700}.cknews span{font-size:14px;line-height:1.4}.cknews button{min-height:44px;padding:0 16px;border:0;border-radius:10px;background:rgba(255,255,255,.18);color:#fff;font:600 14px Inter,sans-serif;cursor:pointer}.cknews.no{background:#FEF0C7;color:#5A3A08}.cknews.no button{background:#fff;color:#5A3A08}' +
      '.cks{display:flex;flex-direction:column;gap:18px;max-height:88vh;overflow-y:auto;box-sizing:border-box}.cks .grab{flex:0 0 auto;margin-bottom:-4px}.cks .hd{display:flex;justify-content:space-between;align-items:center}.cks h2{font-size:23px}.cks .hd button{min-height:44px;border:0;background:none;color:var(--teal);font:600 15px Inter,sans-serif;cursor:pointer}.cks label,.cks .lb{display:block;font-size:14px;font-weight:600;margin-bottom:7px}.cks select{width:100%;min-height:52px;border:1px solid #8C96A8;border-radius:12px;padding:0 12px;background:#fff;color:var(--ink);font:500 16px Inter,sans-serif}.cks .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.cks .two button{min-height:52px;border-radius:12px;border:2px solid var(--field);background:#fff;color:var(--ink);font:600 15px Inter,sans-serif;cursor:pointer}.cks .two button.on{border-color:var(--teal);background:#E9F5F3}.cks .st{display:flex;align-items:center;justify-content:space-between;gap:12px}.cks .st .lb{margin:0}.cks .st small{color:var(--muted);font-size:13px}.cks .st>div:last-child{display:flex;align-items:center;gap:6px}.cks .st b{width:40px;text-align:center;font:700 24px "Space Grotesk",sans-serif}.cks .warn{background:#FEF6E2;color:#6B4700;border-radius:12px;padding:13px 15px;font-size:14px;line-height:1.45}.cks .btn{min-height:54px;font-size:16px;border-radius:14px;flex:0 0 auto}' +
      '@media (max-width:640px){.ckc{padding:16px}.ckh{flex-wrap:wrap}.ckh .tw{order:-1;flex:1 0 100%}.ckh .t{flex:1 1 200px}.ckn{flex:1 0 100%;margin:0}#checkbar{padding:14px 14px 0}#checkbar a{padding-left:14px}}';
    document.head.appendChild(s);
  }
  function x(n) { return n > 1 ? ' ×' + n : ''; }
  var ON = { manikin: 'Manikin', student: 'Another student' };
  var MISSING = /function|does not exist|schema cache/i;

  // Knows when a service changed (update-live-services.sql). onPing(recordChanged)
  // Two ways, so it never depends on just one: the live connection, and a very small check every few seconds.
  // Once the live connection has proved it works, the small check slows down.
  function listen(sb, every, onPing) {
    var last = {}, proved = false, off = false, on = false, next = 0;
    function got(r, live) {
      var had = r.student_id in last, was = last[r.student_id] || {}, rec = (was.log || null) !== (r.log_at || null), chk = (was.chk || null) !== (r.check_at || null);
      last[r.student_id] = { log: r.log_at, chk: r.check_at };
      if (live) { proved = true; onPing(!!r.log_at && rec); }
      else if (had || on) { if (rec || chk) { proved = false; onPing(rec); } }
    }
    try {
      if (sb.channel) sb.channel('va-services-' + Math.random().toString(36).slice(2)).on('postgres_changes', { event: '*', schema: 'public', table: 'va_service_pings' }, function (p) {
        if (p && p.new && p.new.student_id) got(norm(p.new), true);
      }).subscribe(function (s) { if (s && s !== 'SUBSCRIBED') proved = false; });
    } catch (e) { console.error(e); }
    // The two ways can write the same time differently, so compare real times
    function norm(r) { var t = function (x) { return x ? new Date(x).getTime() : null; }; return { student_id: r.student_id, log_at: t(r.log_at), check_at: t(r.check_at) }; }
    var look = single(async function () {
      if (off || document.hidden) return;
      var q = sb.from('va_service_pings').select('student_id,log_at,check_at'); if (every.recent) q = q.gt('log_at', every.recent());
      var r = await q;
      if (r.error) { if (MISSING.test(r.error.message || '') || /permission/i.test(r.error.message || '')) off = true; return; }
      (r.data || []).forEach(function (x) { got(norm(x), false); }); on = true;
    });
    setInterval(function () { if (Date.now() >= next) { next = Date.now() + (proved ? 9000 : every.ms) - 50; look(); } }, 500);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) look(); });
    look();
  }
  // Runs one at a time. Asked again while running = runs once more, so the newest change is never missed.
  function single(fn) {
    var on = false, again = false;
    return async function run() {
      if (on) { again = true; return; }
      on = true;
      try { do { again = false; await fn(); } while (again); } catch (e) { console.error(e); }
      on = false;
    };
  }

  // ---------- Instructors and directors ----------
  function staff(env) {
    css();
    var st = null, raw = '', ui = { no: null, k: {}, all: false }, known = null, busy = false, off = false, esc = env.esc;
    function here() { return (location.hash.slice(1) || '').split('/')[0] === 'checks'; }
    function mine() { return env.mine(); }
    function scoped(list) { var m = mine(); return ui.all || !m.length ? list : list.filter(function (r) { return m.indexOf(r.class) !== -1; }); }
    function inClass(list) { var m = mine(); return m.length ? list.filter(function (r) { return m.indexOf(r.class) !== -1; }) : list; }
    function names(ids) { return env.classes().filter(function (c) { return ids.indexOf(c.id) !== -1; }).map(function (c) { return c.name; }).join(', '); }
    function count() {
      var link = document.getElementById('navchecks'), c = document.getElementById('chkcnt'), n = st && st.on ? inClass(st.waiting).length : 0;
      var hide = !(st && st.on); if (link.hidden !== hide) link.hidden = hide;
      if (c.textContent !== String(n)) c.textContent = n; if (c.hidden !== !n) c.hidden = !n;
      var mb = document.getElementById('menubtn'), b = mb.querySelector('.ckm');
      if (n && !b) { b = document.createElement('span'); b.className = 'ckm'; mb.appendChild(b); }
      if (b) { b.hidden = !n; b.textContent = n; b.setAttribute('aria-label', n + ' service checks waiting'); }
      var bar = document.getElementById('checkbar'), show = n && (location.hash.slice(1) || 'dashboard').split('/')[0] === 'dashboard';
      bar.hidden = !show; if (show) bar.innerHTML = '<a href="#checks"><span>' + (n === 1 ? '1 service check is' : n + ' service checks are') + ' waiting</span><span>Open</span></a>';
    }
    function take(d) {
      var t = JSON.stringify(d), changed = t !== raw, fin = function (q) { return q && q.on ? JSON.stringify(q.finished.filter(function (r) { return r.status === 'done'; }).map(function (r) { return [r.id, r.ok]; })) : ''; };
      if (st && fin(st) !== fin(d)) env.changed();   // something went on or came off a record
      raw = t; st = d;
      if (d.on) {
        var ids = {}, fresh = inClass(d.waiting).filter(function (r) { return known && !known[r.id]; });
        d.waiting.forEach(function (r) { ids[r.id] = 1; }); known = ids;
        if (fresh.length && !busy) { env.toast(fresh.length === 1 ? fresh[0].first + ' ' + fresh[0].last + ' asked for a check: ' + fresh[0].name + x(fresh[0].n) : fresh.length + ' new service checks'); try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {} }
      }
      count(); return changed;
    }
    var poll = single(async function () {
      if (off || document.hidden || busy) return;
      var r = await env.sb.rpc('va_checks_state');
      if (r.error) { if (MISSING.test(r.error.message || '')) { off = true; st = { on: false }; if (here()) draw(); } return; }   // off until update-service-checks.sql is run
      if (!busy && take(r.data) && here()) draw();
    });
    async function act(fn, args, msg) {
      if (busy) return; busy = true;
      var r = await env.sb.rpc(fn, args);
      if (r.error) { env.toast(env.errText(r.error), true); var again = await env.sb.rpc('va_checks_state'); if (!again.error) take(again.data); }
      else { ui.no = null; take(r.data); if (msg) env.toast(msg); if (fn === 'va_check_ok' || fn === 'va_check_undo') env.changed(); }
      busy = false; if (here()) draw();
    }
    function when(iso) { return env.time(iso); }
    function card(r) {
      var id = r.id, late = r.day !== env.today(), k = ui.k[id] == null ? r.n : Math.min(r.n, ui.k[id]);
      var tag = r.claimed ? '<span class="cktag who">' + (r.mine ? 'You’ve got it' : esc(r.claimed) + ' has it') + '</span>' : late ? '<span class="cktag late">From ' + esc(env.dayName(r.day)) + '</span>' : '';
      var tod = r.today.map(function (t) { return t.n + ' ' + t.name; }).join(', ');
      return '<article class="ckc" data-id="' + id + '"><div class="ckh">' + env.avatar({ id: r.student, first_name: r.first, last_name: r.last }) + '<div class="t"><div class="w">' + esc(r.first + ' ' + r.last) + '</div><h2>' + esc(r.name) + x(r.n) + '</h2><div class="s">' + ON[r.on] + '. Asked ' + (late ? esc(env.dayName(r.day)) + ', ' : 'at ') + esc(when(r.asked_at)) + (scoped(st.waiting).some(function (q) { return q.class !== r.class; }) || !mine().length ? ' · ' + esc(names([r.class])) : '') + '</div></div>' + (tag ? '<div class="tw">' + tag + '</div>' : '') + '</div>' +
        '<div class="ckr"><b>' + r.have + (r.need ? ' of ' + r.need : '') + '</b> on record. ' + (late ? 'Counts for ' + esc(env.dayName(r.day)) + '. ' : '') + (tod ? 'Already added today: ' + esc(tod) + '.' : 'Nothing else added today.') + '</div>' +
        (ui.no === id ? '<div class="ckw"><div>Tell ' + esc(r.first) + ' why</div><div>' + ['Needs more work', 'Wrong service', 'Bring it to me'].map(function (t) { return '<button type="button" data-why="' + t + '">' + t + '</button>'; }).join('') + '<button type="button" class="x" data-a="no">Go back</button></div></div>'
          : '<div class="ckb">' + (r.n > 1 ? '<div class="ckn"><button type="button" data-a="less" aria-label="Count one less"' + (k < 2 ? ' disabled' : '') + '>−</button><span aria-live="polite">' + k + ' of ' + r.n + '</span><button type="button" data-a="more" aria-label="Count one more"' + (k >= r.n ? ' disabled' : '') + '>+</button></div>' : '') +
            '<button type="button" class="btn ok" data-a="ok">Check off</button><button type="button" class="btn secondary" data-a="no">Not yet</button>' + (r.claimed ? '' : '<button type="button" class="btn secondary" data-a="claim">I’ve got it</button>') + '</div>') + '</article>';
    }
    function draw() {
      if (!here()) return;
      if (!st || !st.on) { env.main.innerHTML = '<div class="ck"><h1>Service checks</h1><section class="ckc">' + (st ? 'Service checks are turned off in School settings.' : 'Loading…') + '</section></div>'; return; }
      var y = window.scrollY, f = document.activeElement, fk = f && f.closest && f.closest('.ckc') ? [f.closest('.ckc').dataset.id, f.dataset.a] : null;
      var m = mine(), w = scoped(st.waiting), fin = scoped(st.finished), inN = inClass(st.waiting).length;
      env.main.innerHTML = '<div class="ck"><div><h1>Service checks</h1><div class="sub">' + (w.length ? w.length + (w.length === 1 ? ' request' : ' requests') + ' waiting.' : 'Nothing is waiting.') + ' Checking one off adds it to the student’s record.</div></div>' +
        (m.length ? '<div class="ckseg" role="group" aria-label="Show"><button type="button" data-all="0"' + (ui.all ? '' : ' class="on"') + ' aria-pressed="' + !ui.all + '">' + esc(names(m)) + ' (' + inN + ')</button><button type="button" data-all="1"' + (ui.all ? ' class="on"' : '') + ' aria-pressed="' + ui.all + '">All classes (' + st.waiting.length + ')</button></div>' : '') +
        (w.length ? w.map(card).join('') : '<section class="ckc cke"><div><b>You’re all caught up</b><span class="muted">New requests show up here as students send them.</span></div></section>') +
        '<section class="ckf"><h2>Finished today</h2>' + (fin.length ? fin.map(function (r) { return '<div class="r"><div style="min-width:0"><b>' + esc(r.first + ' ' + r.last) + ': ' + esc(r.name) + x(r.status === 'done' ? r.ok : r.n) + '</b><small>' + (r.status === 'done' ? 'Checked off by ' + esc(r.by) : 'Not yet, ' + esc(r.by) + ': ' + esc(r.reason)) + ', ' + esc(when(r.at)) + '</small></div>' + (r.undo ? '<button type="button" class="btn secondary small" data-undo="' + r.id + '" aria-label="Undo ' + esc(r.first + ' ' + r.name) + '">Undo</button>' : '') + '</div>'; }).join('') : '<div class="muted" style="padding-bottom:12px;font-size:14px">Nothing yet.</div>') + '</section></div>';
      env.main.querySelectorAll('[data-all]').forEach(function (b) { b.onclick = function () { ui.all = b.dataset.all === '1'; draw(); }; });
      env.main.querySelectorAll('[data-undo]').forEach(function (b) { b.onclick = function () { act('va_check_undo', { p_id: b.dataset.undo }, 'Undone. It’s waiting again.'); }; });
      env.main.querySelectorAll('article.ckc').forEach(function (c) {
        var id = c.dataset.id, r = st.waiting.filter(function (q) { return q.id === id; })[0];
        c.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () {
          var a = b.dataset.a, k = ui.k[id] == null ? r.n : ui.k[id];
          if (a === 'less' || a === 'more') { ui.k[id] = Math.max(1, Math.min(r.n, k + (a === 'more' ? 1 : -1))); draw(); }
          else if (a === 'no') { ui.no = ui.no === id ? null : id; draw(); }
          else if (a === 'claim') act('va_check_claim', { p_id: id });
          else act('va_check_ok', { p_id: id, p_qty: Math.min(r.n, k) }, r.name + x(Math.min(r.n, k)) + ' added to ' + r.first + '’s record');
        }; });
        c.querySelectorAll('[data-why]').forEach(function (b) { b.onclick = function () { act('va_check_no', { p_id: id, p_reason: b.dataset.why }, r.first + ' will see: ' + b.dataset.why); }; });
      });
      if (fk) { var n = env.main.querySelector('.ckc[data-id="' + fk[0] + '"] [data-a="' + fk[1] + '"]:not(:disabled)') || env.main.querySelector('.ckc[data-id="' + fk[0] + '"] button'); if (n) n.focus({ preventScroll: true }); }
      window.scrollTo(0, y);
    }
    // Only the last hour of changes are looked at, so this stays small at any school
    listen(env.sb, { ms: 3000, recent: function () { return new Date(Date.now() - 3600000).toISOString(); } }, function (rec) { poll(); if (rec) env.changed(); });
    setInterval(poll, 5000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
    window.addEventListener('hashchange', count);
    return { start: poll, on: function () { return !!(st && st.on); }, view: function () { ui.no = null; draw(); poll(); } };
  }

  // The director's choices, in School settings
  async function settings(env) {
    var box = document.getElementById('checkset'); if (!box) return;
    var r = await env.sb.rpc('va_check_settings_get');
    if (!document.body.contains(box)) return;
    if (r.error) { box.innerHTML = '<h2 style="margin:0">Service checks</h2><div class="muted">' + (MISSING.test(r.error.message || '') ? 'Run update-service-checks.sql in Supabase to use this.' : env.esc(env.errText(r.error))) + '</div>'; return; }
    box.innerHTML = '<div><h2 style="margin:0">Service checks</h2><p class="muted" style="margin:6px 0 0;font-size:15px;line-height:1.5">Students ask an instructor to check work done on a manikin or another student. Nothing goes on a record until an instructor checks it off.</p></div>' +
      '<label style="display:flex;justify-content:space-between;align-items:center;gap:20px;min-height:48px;cursor:pointer"><span><b style="font-weight:600">Let students request a check</b><span class="muted" style="display:block;font-size:14px">When this is off, instructors add practice services from Log services only.</span></span><input type="checkbox" id="cksOn"' + (r.data.on ? ' checked' : '') + '></label>' +
      '<div class="field" style="max-width:420px"><label for="cksN">Most services a student can have waiting</label><input id="cksN" type="number" min="1" max="10" step="1" value="' + r.data.max + '" style="max-width:120px"><span class="hint">Same or different services, counted together, until they’re checked off.</span></div>' +
      '<div class="error-box" id="cksE" hidden></div><div><button class="btn" id="cksS" type="button">Save service checks</button></div>';
    document.getElementById('cksS').onclick = async function () {
      var e = document.getElementById('cksE'), n = Number(document.getElementById('cksN').value); e.hidden = true;
      if (!(n >= 1 && n <= 10 && n === Math.floor(n))) { e.textContent = 'Choose a number from 1 to 10.'; e.hidden = false; return; }
      this.disabled = true;
      var s = await env.sb.rpc('va_check_settings_save', { p_on: document.getElementById('cksOn').checked, p_max: n });
      this.disabled = false;
      if (s.error) { e.textContent = env.errText(s.error); e.hidden = false; return; }
      env.toast('Service checks saved'); if (env.after) env.after();
    };
  }

  // ---------- Students ----------
  function student(env) {
    css();
    var st = null, off = false, busy = false, told = {}, esc = env.esc;
    function used() { return st ? st.used : 0; }
    function left() { return st ? Math.max(0, st.max - st.used) : 0; }
    // What's on the record today: when this changes, the counts on the page are refreshed too
    function sig(d) { return d && d.on ? JSON.stringify([d.items.filter(function (i) { return i.status === 'done'; }).map(function (i) { return [i.id, i.ok]; }), d.today]) : ''; }
    function take(d) { var was = st; st = d; paint(); news(); if (was && sig(was) !== sig(d)) env.changed(); }
    var load = single(async function () {
      if (off || busy || document.hidden) return;
      var r = await env.sb.rpc('va_my_checks');
      if (r.error) { if (MISSING.test(r.error.message || '')) off = true; return; }
      if (!busy) take(r.data);
    });
    async function act(fn, args) {
      if (busy) return false; busy = true;
      var r = await env.sb.rpc(fn, args); busy = false;
      if (r.error) { env.toast(env.errText(r.error), true); load(); return false; }
      take(r.data); return true;
    }
    function news() {
      var box = document.getElementById('mychecks'), list = st && st.on ? st.items.filter(function (i) { return !i.seen && (i.status === 'done' || i.status === 'no'); }) : [];
      box.hidden = !list.length;
      var h = list.map(function (i) {
        return i.status === 'done' ? '<div class="cknews"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg><div><b>Service added</b><span>' + esc(i.name) + x(i.ok) + ', checked by ' + esc(i.by) + (i.ok < i.n ? '. You asked for ' + i.n + '.' : '') + '</span></div><button type="button" data-ok="' + i.id + '">OK</button></div>'
          : '<div class="cknews no"><div><b>Not yet: ' + esc(i.name) + x(i.n) + '</b><span>' + esc(i.by) + ': ' + esc(i.reason) + '</span></div><button type="button" data-ok="' + i.id + '">OK</button></div>';
      }).join('');
      if (box._h !== h) { box._h = h; box.innerHTML = h; box.querySelectorAll('[data-ok]').forEach(function (b) { b.onclick = function () { act('va_check_seen', { p_ids: [b.dataset.ok] }); }; }); }
      list.forEach(function (i) { if (!told[i.id + i.at]) { told[i.id + i.at] = 1; try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {} } });
    }
    function paint() {
      var el = document.getElementById('chkcard'); if (!el) return;
      if (!st || !st.on) { el.hidden = true; el.innerHTML = ''; return; }
      el.hidden = false;
      var n = left(), dots = ''; for (var i = 0; i < st.max; i++) dots += '<i' + (i < used() ? ' class="on"' : '') + '></i>';
      var rows = st.items.map(function (r) {
        var done = r.status === 'done', no = r.status === 'no', room = r.n <= n;
        return { at: r.status === 'waiting' ? r.asked_at : r.at, h: '<div class="ckl"><div class="h"><div style="min-width:0"><b>' + esc(r.name) + x(done ? r.ok : r.n) + '</b><small>' + ON[r.on] + '. ' + (done ? 'Checked by ' + esc(r.by) + ', ' + esc(env.time(r.at)) : no ? 'Looked at ' + esc(env.when(r.at)) : r.claimed ? esc(r.claimed) + ' is coming to check' : 'Asked ' + esc(env.when(r.asked_at))) + '</small></div><span class="ckchip' + (done ? ' ok">Service added' : no ? ' no">Not yet' : '">Waiting') + '</span></div>' +
          (no ? '<div class="why"><b>' + esc(r.by) + ':</b> ' + esc(r.reason) + '</div><button type="button" class="lnk" data-again="' + r.id + '"' + (room ? '' : ' disabled') + '>' + (room ? 'Ask again' : 'Ask again once one is checked off') + '</button>' : '') + (r.status === 'waiting' ? '<button type="button" class="lnk" data-cancel="' + r.id + '">Cancel request</button>' : '') + '</div>' };
      }).concat(st.today.map(function (t) { return { at: t.at, h: '<div class="ckl"><div class="h"><div style="min-width:0"><b>' + esc(t.name) + x(t.n) + '</b><small>' + (t.clinic ? 'Clinic client' : 'Added by ' + esc(t.by || 'staff')) + ', ' + esc(env.time(t.at)) + '</small></div><span class="ckchip ok">Service added</span></div></div>' }; }));
      rows.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
      el.innerHTML = '<div class="sc ckask"><div class="top"><div><b>' + (used() ? used() + ' of ' + st.max + ' waiting' : 'Nothing waiting') + '</b><small>' + (n < 1 ? 'One has to be checked off first.' : used() ? 'You can request ' + n + ' more.' : 'You can request up to ' + st.max + '.') + '</small></div><div class="ckdots" aria-hidden="true">' + dots + '</div></div><button type="button" class="btn" id="ckgo"' + (n < 1 ? ' disabled' : '') + '>Request a check</button><div class="note">For work on a manikin or another student. Clinic services add themselves.</div></div>' +
        (rows.length ? '<div class="sc" style="gap:0"><h3 style="margin-bottom:10px">Today</h3>' + rows.map(function (r) { return r.h; }).join('') + '</div>' : '');
      document.getElementById('ckgo').onclick = sheet;
      el.querySelectorAll('[data-cancel]').forEach(function (b) { b.onclick = function () { act('va_check_cancel', { p_id: b.dataset.cancel }); }; });
      el.querySelectorAll('[data-again]').forEach(function (b) { b.onclick = function () { act('va_check_again', { p_id: b.dataset.again }); }; });
    }
    function sheet() {
      var f = { type: '', on: '', n: 1 }, cats = env.categories(), bg = document.createElement('div'); bg.className = 'shbg';
      bg.innerHTML = '<div class="sheet cks" role="dialog" aria-modal="true" aria-label="Request a check"><div class="grab"></div><div class="hd"><h2>Request a check</h2><button type="button" id="ckx">Close</button></div>' +
        '<div><label for="cksv">Service you finished</label><select id="cksv"><option value="">Choose a service</option>' + cats.map(function (c) { var o = c.items.map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + '</option>'; }).join(''); return cats.length > 1 && c.name ? '<optgroup label="' + esc(c.name) + '">' + o + '</optgroup>' : o; }).join('') + '</select></div>' +
        '<div><div class="lb">Done on</div><div class="two"><button type="button" data-on="manikin" aria-pressed="false">Manikin</button><button type="button" data-on="student" aria-pressed="false">Another student</button></div></div>' +
        '<div class="st"><div><div class="lb">How many</div><small>You have room for ' + left() + ' more</small></div><div><button type="button" id="ckm" aria-label="One less">−</button><b id="ckq" aria-live="polite">1</b><button type="button" id="ckp" aria-label="One more">+</button></div></div>' +
        '<div class="warn" id="ckwr" role="status" hidden></div><button type="button" class="btn" id="cksend">Send to instructor</button></div>';
      var g = function (s) { return bg.querySelector(s); }, back = document.activeElement;
      function close() { bg.remove(); document.removeEventListener('keydown', key); var b = document.getElementById('ckgo'); if (b && back) b.focus(); }
      function key(e) { if (e.key === 'Escape') close(); }
      function sync() {
        g('#ckq').textContent = f.n; g('#ckm').disabled = f.n < 2; g('#ckp').disabled = f.n >= left(); g('#cksend').disabled = !f.type || !f.on || left() < 1;
        bg.querySelectorAll('[data-on]').forEach(function (b) { var on = b.dataset.on === f.on; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        var nm = f.type ? g('#cksv').selectedOptions[0].textContent : '', w = st.items.some(function (i) { return i.type === f.type && i.status === 'waiting'; }), t = st.today.filter(function (i) { return i.type === f.type; }).reduce(function (a, i) { return a + i.n; }, 0);
        g('#ckwr').textContent = w ? 'You already have ' + nm + ' waiting. Only send it if you did another one.' : t ? nm + ' is already on your record today (' + t + '). Only ask for one you did as practice.' : ''; g('#ckwr').hidden = !(w || t);
      }
      bg.onclick = function (e) { if (e.target === bg) close(); }; g('#ckx').onclick = close; document.addEventListener('keydown', key);
      g('#cksv').onchange = function () { f.type = this.value; sync(); };
      bg.querySelectorAll('[data-on]').forEach(function (b) { b.onclick = function () { f.on = b.dataset.on; sync(); }; });
      g('#ckm').onclick = function () { f.n = Math.max(1, f.n - 1); sync(); }; g('#ckp').onclick = function () { f.n = Math.min(left(), f.n + 1); sync(); };
      g('#cksend').onclick = async function () { this.disabled = true; if (await act('va_check_request', { p_type: f.type, p_on: f.on, p_qty: f.n })) { close(); env.toast('Sent. An instructor will come check it.'); } else sync(); };
      document.body.appendChild(bg); sync(); g('#cksv').focus();
    }
    listen(env.sb, { ms: 2000 }, function (rec) { load(); if (rec) env.changed(); });
    var ticks = 0;
    setInterval(function () { if (used() || (st && st.items.length) || ++ticks % 4 === 0) load(); }, 3000);
    document.addEventListener('visibilitychange', load);
    load();
    return { paint: paint, load: load };
  }
  window.VAChecks = { staff: staff, student: student, settings: settings };
})();
