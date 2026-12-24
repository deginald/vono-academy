// Vono Academy: Instructor Guide (staff only).
// Beginners: Lessons = where each class stopped, what's next, notes between instructors, and the lessons to read.
// Seniors: Discussions = this week's topics with talking points, and the full schedule.
// The lessons and topics live in the database, never in this file. The database checks the login on every call.
(function () {
  'use strict';
  var data = null, st = null, stText = '', timer = null, env = null, gen = 0;
  var ui = { cls: null, day: {}, open: null, draft: {}, q: '', slot: null, pick: null };

  var CSS = '.gd{display:flex;flex-direction:column;gap:22px;font-size:15px;line-height:1.45}.gd h1{font-size:30px;letter-spacing:-.015em}.gd h2,.gd h3{margin:0}.gd button{font-family:Inter,sans-serif}' +
    '.gdsub{color:var(--muted);margin-top:5px}.gdtabs{display:flex;gap:26px;border-bottom:1px solid #DCE1E9;margin-top:12px;overflow-x:auto}.gdtabs a{display:flex;align-items:center;min-height:46px;font-size:16px;font-weight:600;text-decoration:none;white-space:nowrap;border-bottom:3px solid transparent;color:var(--muted)}.gdtabs a.on{color:var(--ink);border-color:var(--teal)}' +
    '.gdseg{align-self:flex-start;display:inline-flex;max-width:100%;overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:12px;padding:4px;gap:2px}.gdseg a{display:flex;align-items:center;min-height:44px;padding:0 14px;border-radius:9px;font-weight:600;font-size:14px;white-space:nowrap;text-decoration:none;color:#3B4660}.gdseg a.on{background:var(--navy);color:#fff}' +
    '.gd a:focus-visible,.gd button:focus-visible,.gd input:focus-visible,.gd textarea:focus-visible{outline:3px solid var(--navy);outline-offset:2px}.gdhero a:focus-visible,.gdhero button:focus-visible{outline-color:#E3BC72}' +
    '.gdcls{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.gdc{text-align:left;color:var(--ink);background:#fff;border:2px solid transparent;border-radius:16px;padding:16px 18px;cursor:pointer;display:flex;flex-direction:column;gap:4px;min-width:0;font-size:14px;line-height:1.45}.gdc .n{display:flex;align-items:center;gap:8px;font-weight:600}.gdc .n i,.gdl .n i{width:9px;height:9px;border-radius:50%;flex:0 0 auto}.gdc .d{font:700 24px/1.25 "Space Grotesk",sans-serif}.gdc .x{color:#3B4660;min-height:40px}.gdc .b{height:6px;border-radius:4px;background:#E9ECF1;margin:6px 0 4px;overflow:hidden}.gdc .b i{display:block;height:6px;border-radius:4px}.gdc .c{font-size:13px;color:var(--muted)}' +
    '.gdhero{background:var(--navy);color:#fff;border-radius:20px;padding:30px 32px;display:flex;flex-wrap:wrap;gap:26px 36px}.gdhero>.a{flex:1.35 1 300px;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:8px}.gdhero .k{font-weight:600;font-size:14px;color:#E3BC72}.gdhero h2{font-size:32px;line-height:1.15;letter-spacing:-.015em}.gdhero .s{color:#D5DAE4;font-size:16px}.gdhero .w{min-height:48px;padding:0 22px;border-radius:12px;background:#fff;color:var(--ink);border:1px solid #fff;font-weight:600;font-size:15px;cursor:pointer;margin-top:14px}.gdhero .w.on{background:transparent;color:#fff;border-color:rgba(255,255,255,.5)}' +
    '.gdnote{flex:1 1 280px;min-width:0;background:rgba(255,255,255,.08);border-radius:14px;padding:18px 20px;box-sizing:border-box;display:flex;flex-direction:column;gap:8px}.gdnote b{font-size:14px;font-weight:600}.gdnote p{margin:0;font-size:16px;line-height:1.5;overflow-wrap:anywhere;white-space:pre-line}.gdnote small{font-size:13px;color:var(--soft);margin-top:auto;padding-top:6px}' +
    '.gdtwo{display:flex;flex-wrap:wrap;gap:22px;align-items:flex-start}.gdmain{flex:999 1 320px;min-width:0}.gdside{flex:1 1 290px;min-width:0;display:flex;flex-direction:column;gap:22px}.gdcard{background:#fff;border-radius:16px;box-shadow:var(--shadow);padding:20px 22px;box-sizing:border-box}.gdcard h2{font-size:18px;margin-bottom:4px}.gdlesson{padding:22px 24px 6px}.gdlesson>h2{font-size:20px;line-height:1.25}.gdmeta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;font-size:14px;color:var(--muted);padding:4px 0 12px}.gdmeta a{font-weight:600;display:inline-flex;align-items:center;min-height:36px}' +
    '.gds{border-top:1px solid var(--line)}.gdsh{width:100%;background:none;border:0;color:var(--ink);text-align:left;cursor:pointer;padding:14px 0;min-height:62px;display:flex;align-items:center;gap:14px}.gdsh .no{width:34px;height:34px;border-radius:50%;flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}.gdsh .t{flex:1;min-width:0;font-weight:600;font-size:16px;line-height:1.35}.gdsh .t small{display:block;font-size:13px;font-weight:400;color:var(--muted);margin-top:2px}.gdchip{flex:0 0 auto;font-size:13px;font-weight:600;border-radius:99px;padding:5px 11px;white-space:nowrap}' +
    '.gdsb{padding:2px 0 20px 48px}.gdb{display:flex;gap:10px;padding:6px 0;line-height:1.5}.gdb b{font-weight:600;min-width:20px}.gdb.dim{color:var(--muted)}.gdb.sub{padding-left:30px}.gdsb h4,.gdread h4{font:600 15px/1.4 Inter,sans-serif;margin:14px 0 4px}.gdsb p,.gdread p{margin:6px 0}.gdsb p.p,.gdread p.p{color:var(--muted)}.gdst{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px;max-width:460px}.gdst button{min-height:48px;padding:0 4px;border-radius:12px;border:1px solid var(--field);background:#fff;color:var(--ink);font-weight:600;font-size:15px;cursor:pointer}.gdst .on.done{background:var(--teal);border-color:var(--teal);color:#fff}.gdst .on.part{background:#F5C451;border-color:#F5C451;color:#3D2900}.gdst .on.skip{background:#3B4660;border-color:#3B4660;color:#fff}' +
    '.gdstop{margin-top:14px;background:#FEF6E2;border-radius:12px;padding:14px 16px;max-width:460px;box-sizing:border-box}.gdstop div:first-child{font-weight:600;font-size:14px;color:#6B4700;margin-bottom:10px}.gdstop span{display:flex;flex-wrap:wrap;gap:8px}.gdstop button{width:46px;height:46px;border-radius:12px;border:1px solid #C9A24A;background:#fff;color:#6B4700;font-weight:700;font-size:16px;cursor:pointer}.gdstop button.on{background:#6B4700;border-color:#6B4700;color:#fff}' +
    '.gd textarea,.gdf textarea,.gdf input,.gdf select{width:100%;box-sizing:border-box;border:1px solid #8C96A8;border-radius:12px;padding:12px 14px;font:500 16px/1.45 Inter,sans-serif;color:var(--ink);background:#fff}.gd textarea{min-height:104px;resize:vertical}.gdf{display:flex;flex-direction:column;gap:14px}.gdf label{font-size:14px;font-weight:600;display:block;margin-bottom:6px}.gdf input,.gdf select{min-height:48px;padding:0 14px}.gdowe{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0 2px}.gdowe b{font-weight:600;line-height:1.35;display:block}.gdowe small{font-size:13px;color:var(--muted);display:block;margin-top:2px}.gd .btn,.gdf .btn{min-height:48px}.gd .btn.small{min-height:44px}' +
    '.gdt{width:100%;border-collapse:separate;border-spacing:0;min-width:640px}.gdt th,.gdt td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);font-size:14px;vertical-align:middle}.gdt thead th{border-bottom:2px solid var(--navy);font-weight:600;padding:12px 10px}.gdt tbody th{font-weight:600;font-size:15px;padding-left:0;width:44%}.gdt thead th:first-child{padding-left:0}.gdt tbody tr:last-child>*{border-bottom:0}.gdt tbody th a{display:flex;gap:14px;color:var(--ink);text-decoration:none;min-height:36px;align-items:center}.gdt tbody th a:hover span:last-child{text-decoration:underline}.gdt tbody th a span:first-child{min-width:50px;color:var(--muted);font-weight:500;white-space:nowrap}.gdt td a{display:inline-flex;align-items:center;min-height:36px;text-decoration:none;white-space:nowrap;color:var(--muted)}.gdt td a:hover{text-decoration:underline}.gdt td a.fin{color:var(--teal-dark);font-weight:600}.gdt td a.pill{min-height:30px;border-radius:99px;padding:0 11px;font-weight:600;font-size:13px}' +
    '.gdl{border-top:1px solid var(--line);padding:13px 0}.gdl .n{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px}.gdl small{display:block;font-size:13px;color:var(--muted);margin-top:2px}' +
    '.gdlist{flex:1 1 290px;max-width:100%;box-sizing:border-box;padding:20px 14px 12px}.gdlist button{display:flex;flex:0 0 auto;gap:12px;text-align:left;width:100%;min-height:46px;align-items:center;padding:8px 10px;border:0;border-radius:10px;background:none;color:var(--ink);font-weight:500;font-size:14px;line-height:1.35;cursor:pointer}.gdlist button:hover{background:#F5F6F8}.gdlist button.on{background:var(--navy);color:#fff}.gdlist button span:first-child{flex:0 0 48px;font-weight:600;color:var(--muted)}.gdlist button.on span:first-child{color:#E3BC72}.gdlist input{width:100%;box-sizing:border-box;min-height:46px;border:1px solid #8C96A8;border-radius:12px;padding:0 14px;font:500 16px Inter,sans-serif}.gdlb{display:flex;flex-direction:column;gap:2px}' +
    '.gdread{flex:999 1 480px;min-width:0;padding:24px 34px 34px}.gdbar{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px 16px;padding-bottom:18px;border-bottom:1px solid var(--line)}.gdbar>div{display:flex;gap:8px;flex-wrap:wrap}.gdread .in{max-width:720px;font-size:16px;line-height:1.55}.gdread .in>h2{font-size:30px;line-height:1.2;letter-spacing:-.015em;margin:4px 0 6px}.gdread h3{display:flex;gap:14px;font-size:20px;line-height:1.3;margin:32px 0 8px}.gdread h3 span:first-child{color:var(--teal)}.gdread .gdb b{color:var(--teal)}.gdday{font:700 17px "Space Grotesk",sans-serif;color:var(--teal);margin-top:22px}' +
    '.gdwk{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px}.gdwk button{text-align:left;min-width:0;min-height:74px;padding:12px 14px;border-radius:14px;border:2px solid transparent;background:#fff;color:var(--ink);cursor:pointer;font-size:15px;font-weight:600;line-height:1.35}.gdwk button.on{border-color:var(--teal)}.gdwk small{display:block;font-size:13px;font-weight:400;color:var(--muted);margin-top:2px}' +
    '.gdtalk{padding:36px 38px}.gdtalk h2{font-size:38px;line-height:1.18;letter-spacing:-.02em;margin:4px 0 8px;text-wrap:balance}.gdpts{flex:1 1 320px;min-width:0;background:rgba(255,255,255,.08);border-radius:14px;padding:22px 24px;box-sizing:border-box}.gdpts h3{font:600 16px Inter,sans-serif;margin-bottom:6px}.gdpts .r{display:flex;gap:14px;padding:11px 0;font-size:17px;line-height:1.5}.gdpts .r b{min-width:14px;color:#E3BC72;font-weight:600}.gdpts .e{border-top:1px solid rgba(255,255,255,.2);margin-top:10px;padding-top:16px;font-size:17px;line-height:1.5}.gdpts .e b{display:block;font-size:14px;font-weight:600;color:#E3BC72;margin-bottom:4px}' +
    '.gdsc td,.gdsc tbody th{padding:5px;vertical-align:top}.gdsc tbody th{width:16%;padding:14px 10px 10px 0}.gdsc tbody th small{display:block;font-size:13px;font-weight:400;color:var(--muted);margin-top:2px;white-space:nowrap}.gdsc thead th small{display:block;font-size:13px;font-weight:400;color:var(--muted);margin-top:2px}.gdsc thead th:not(:first-child){padding-left:19px}.gdsc td button{display:flex;flex-direction:column;justify-content:flex-start;width:100%;min-height:64px;box-sizing:border-box;text-align:left;border:2px solid transparent;border-radius:10px;background:none;color:var(--ink);padding:9px 12px;font-weight:600;font-size:15px;line-height:1.4;cursor:pointer}.gdsc td button:hover{border-color:var(--field)}.gdsc td button.th{background:#EAF5F3;color:#0B5A54}.gdsc td button.on{border-color:var(--teal)}.gdsc td small{display:block;font-weight:400;font-size:13px;margin-top:3px;color:var(--muted)}' +
    '.gdundo{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:16px;background:var(--navy);color:#fff;border-radius:14px;padding:8px 10px 8px 18px;box-shadow:0 10px 28px rgba(20,33,61,.28);font-size:15px;max-width:calc(100vw - 28px);box-sizing:border-box}.gdundo button{min-height:44px;padding:0 16px;border:0;border-radius:10px;background:rgba(255,255,255,.15);color:#fff;font:600 14px Inter,sans-serif;cursor:pointer}' +
    '.modal.gdm{max-width:560px}.modal.gdm.wide{max-width:820px}.gdhelp{background:var(--bg);border-radius:12px;padding:12px 16px;font-size:14px;line-height:1.55}.gdes{border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}' +
    '@media (max-width:640px){.gdcls{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.gdc{padding:12px 11px;font-size:13px}.gdc .d{font-size:20px}.gdc .x,.gdc em{display:none}.gdhero{padding:22px 20px}.gdhero h2{font-size:25px}.gdtalk h2{font-size:28px}.gdlesson{padding:18px 16px 4px}.gdsb{padding-left:0}.gdread{padding:18px 16px 26px}.gdread .in>h2{font-size:25px}.gdtabs{gap:20px}.gdlb{max-height:190px;overflow:auto}.gdseg a{padding:0 12px}.gdt{min-width:0;display:block}.gdt thead{display:none}.gdt tbody{display:block}.gdt tbody tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 8px;border-bottom:1px solid var(--line);padding:12px 0}.gdt tbody tr:last-child{border-bottom:0}.gdt tbody th,.gdt td{border:0;padding:0;width:auto!important}.gdt tbody th{grid-column:1/-1}.gdt td::before{content:attr(data-l);display:block;font-size:13px;color:var(--muted);font-weight:500}.gdt td a{white-space:normal;color:var(--ink)}.gdsc tbody tr{grid-template-columns:minmax(0,1fr)}.gdsc tbody th{display:flex;gap:10px;align-items:baseline;padding:0 0 4px}.gdsc td::before{padding:6px 12px 0}.gdsc td button{min-height:46px;padding:6px 12px}}';
  function css() { if (document.getElementById('gdcss')) return; var s = document.createElement('style'); s.id = 'gdcss'; s.textContent = CSS; document.head.appendChild(s); }

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function esc(x) { return env.esc(x); }
  function two(i) { return (i < 9 ? '0' : '') + (i + 1); }
  function add(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function md(d) { return MON[+d.slice(5, 7) - 1] + ' ' + (+d.slice(8)); }
  function long(d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }); }
  function t12(t) { var h = +t.slice(0, 2); return ((h + 11) % 12 + 1) + ':' + t.slice(3, 5) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function when(iso) {
    var d = env.localDate(new Date(iso)), t = env.today(), tm = new Date(iso).toLocaleTimeString('en-US', { timeZone: env.tz, hour: 'numeric', minute: '2-digit' });
    return (d === t ? 'today' : d === add(t, -1) ? 'yesterday' : md(d)) + ' at ' + tm;
  }
  // "Barbering Day" reads as "Day class" here, so it can't be mixed up with Day 1, Day 2
  function cname(c) { var n = c.name.replace(/^Barbering\s+/i, ''); return /class$/i.test(n) ? n : n + ' class'; }
  function classes() { return env.classes().filter(function (c) { return c.active !== false; }); }
  function lesson(day) { return data.lessons.filter(function (l) { return l.day === day; })[0]; }
  function mark(c, d, s) { return st.map[c + '|' + d + '|' + s]; }
  // The next thing to teach: the first section not finished or skipped, from Day 1 on
  function next(c) {
    for (var i = 0; i < data.lessons.length; i++) {
      var l = data.lessons[i];
      for (var j = 0; j < l.body.sections.length; j++) {
        var m = mark(c, l.day, l.body.sections[j].id);
        if (!m || m.st === 'part') return { l: l, i: j, m: m || null, step: m && m.n ? m.n + 1 : 0 };
      }
    }
    return null;
  }
  function tally(c, l) { var r = { done: 0, skip: 0, part: 0, n: l.body.sections.length }; l.body.sections.forEach(function (s) { var m = mark(c, l.day, s.id); if (m) r[m.st]++; }); return r; }
  function isStep(b, bs) { var k = bs.some(function (x) { return x[0] === 'N' || x[0] === 'B'; }); return k ? b[0] === 'N' || b[0] === 'B' : b[0] === 'T'; }

  function setState(x) {
    stText = JSON.stringify(x); st = x; st.map = {}; st.noteBy = {}; st.talk = {};
    x.marks.forEach(function (m) { st.map[m.c + '|' + m.d + '|' + m.s] = m; });
    x.notes.forEach(function (n) { st.noteBy[n.c] = n; }); x.talks.forEach(function (t) { st.talk[t.t] = t; });
  }
  async function call(fn, args) {
    var r = await env.sb.rpc(fn, args || {});
    if (r.error) throw r.error;
    return r.data;
  }
  // Saves, then redraws from what the database says
  async function act(fn, args, done) {
    if (act.busy) return false; act.busy = true;
    try { setState(await call(fn, args)); act.busy = false; if (done) done(); draw(); return true; }
    catch (e) { act.busy = false; env.toast(env.errText(e), true); return false; }
  }
  function here() { return (location.hash.slice(1) || '').split('/')[0] === 'guide'; }
  async function poll() {
    if (!here()) { clearInterval(timer); timer = null; hideUndo(); return; }
    var f = document.activeElement;
    if (document.hidden || act.busy || document.querySelector('.modal-bg') || (f && env.main.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName))) return;
    try { var x = await call('va_guide_state'); if (here() && !act.busy && JSON.stringify(x) !== stText) { if (x.ver !== data.ver) data = await call('va_guide_content'); setState(x); draw(); } } catch (e) {}
  }
  var undoT = null;
  function hideUndo() { clearTimeout(undoT); var b = document.getElementById('gdundo'); if (b) b.remove(); }
  function undoBar(text, fn) {
    hideUndo();
    var b = document.createElement('div'); b.id = 'gdundo'; b.className = 'gdundo'; b.setAttribute('role', 'status');
    b.innerHTML = '<span>' + esc(text) + '</span><button type="button">Undo</button>';
    b.querySelector('button').onclick = function () { hideUndo(); fn(); };
    document.body.appendChild(b); undoT = setTimeout(hideUndo, 9000);
  }

  // ---------- Page frame ----------
  function frame(page, inner) {
    var sen = page === 'week' || page === 'schedule';
    function seg(list) { return '<nav class="gdseg" aria-label="View">' + list.map(function (x) { return '<a href="' + x[0] + '"' + (x[2] === page ? ' class="on" aria-current="page"' : '') + '>' + x[1] + '</a>'; }).join('') + '</nav>'; }
    env.main.innerHTML = '<div class="gd"><div><h1>Instructor Guide</h1><div class="gdsub">' + esc(long(env.today())) + '. For staff only.</div>' +
      '<nav class="gdtabs" aria-label="Instructor Guide">' + (data.lessons.length ? '<a href="#guide"' + (sen ? '' : ' class="on" aria-current="true"') + '>Beginners: Lessons</a>' : '') +
      (data.topics.length && st.plan ? '<a href="#guide/seniors"' + (sen ? ' class="on" aria-current="true"' : '') + '>Seniors: Discussions</a>' : '') + '</nav></div>' +
      (sen ? seg([['#guide/seniors', 'This week', 'week'], ['#guide/schedule', 'Full schedule', 'schedule']])
        : seg([['#guide', 'Current lesson', 'now'], ['#guide/days', 'All ' + data.lessons.length + ' days', 'days'], ['#guide/read', 'Read lessons', 'read']])) + inner + '</div>';
  }
  function q(s) { return env.main.querySelector(s); }
  function all(s, fn) { Array.prototype.forEach.call(env.main.querySelectorAll(s), fn); }

  // ---------- Current lesson ----------
  var LOOK = { done: ['Done', '#E0F2EF', '#115E59'], part: ['Partly done', '#FEF0C7', '#6B4700'], skip: ['Skipped', '#E9ECF1', '#3B4660'] };
  function drawNow() {
    var cs = classes();
    if (!cs.length) { frame('now', '<section class="gdcard">Add your classes in School settings first.</section>'); return; }
    if (!cs.some(function (c) { return c.id === ui.cls; })) { var s0 = env.classNow(); ui.cls = s0 && cs.some(function (c) { return c.id === s0; }) ? s0 : cs[0].id; }
    var c = cs.filter(function (x) { return x.id === ui.cls; })[0], nx = next(c.id), nm = cname(c);
    var day = ui.day[c.id] && lesson(ui.day[c.id]) ? ui.day[c.id] : nx ? nx.l.day : data.lessons[data.lessons.length - 1].day;
    ui.day[c.id] = day;
    var l = lesson(day), t = tally(c.id, l), note = st.noteBy[c.id], same = nx && nx.l.day === day;
    var openId = ui.open && ui.open.c === c.id && ui.open.d === day ? ui.open.s : same ? l.body.sections[nx.i].id : null;
    var cards = cs.map(function (k) {
      var n = next(k.id), kl = n ? n.l : data.lessons[data.lessons.length - 1], kt = tally(k.id, kl), col = env.color(k.id), on = k.id === c.id;
      return '<button type="button" class="gdc" data-c="' + k.id + '" aria-pressed="' + on + '"' + (on ? ' style="border-color:' + col + '"' : '') + '><span class="n"><i style="background:' + col + '"></i><span>' + esc(cname(k).replace(/ class$/i, '')) + '<em style="font-style:normal"> class</em></span></span><span class="d">' + (n ? 'Day ' + kl.day : 'Finished') + '</span><span class="x">' +
        (n ? 'Next: ' + esc(kl.body.sections[n.i].t) : 'All ' + data.lessons.length + ' days are done') + '</span><span class="b" aria-hidden="true"><i style="background:' + col + ';width:' + Math.round((kt.done + kt.skip) / kt.n * 100) + '%"></i></span><span class="c">' + kt.done + ' of ' + kt.n + '<em style="font-style:normal"> sections done</em></span></button>';
    }).join('');
    var hero = '<section class="gdhero" aria-label="Where to start"><div class="a"><div class="k">' + esc(nm) + ': ' + (nx ? 'start here' : 'finished') + '</div><h2>' +
      (nx ? 'Day ' + nx.l.day + ', section ' + two(nx.i) + (nx.step ? ', step ' + nx.step : '') : 'All ' + data.lessons.length + ' days are done') + '</h2><div class="s">' + (nx ? esc(nx.l.body.sections[nx.i].t) : 'A director can start the class over at Day 1.') + '</div>' +
      (nx ? '<button type="button" class="w" id="gdgo">' + (same ? 'Open this section' : 'Open Day ' + nx.l.day) + '</button>' : '') + '</div><div class="gdnote"><b>Note from the last instructor</b><p>' + (note ? esc(note.note) : 'No note yet.') + '</p>' + (note ? '<small>' + esc(note.by || 'Staff') + ', ' + esc(when(note.at)) + '</small>' : '') + '</div></section>';
    var secs = l.body.sections.map(function (s, i) {
      var m = mark(c.id, day, s.id), nxt = same && nx.i === i && !m, L = m ? LOOK[m.st] : nxt ? ['Up next', '#14213D', '#fff'] : ['Not started', '#fff', '#5B6477'], open = openId === s.id;
      var h = '<div class="gds" data-sec="' + s.id + '"><button type="button" class="gdsh" data-t="' + s.id + '" aria-expanded="' + open + '"><span class="no" style="background:' + (m ? L[1] : nxt ? '#14213D' : '#F0F2F6') + ';color:' + (m ? L[2] : nxt ? '#fff' : '#3B4660') + '">' + two(i) + '</span><span class="t">' + esc(s.t) +
        (m ? '<small>' + (m.st === 'part' && m.n ? 'Finished through step ' + m.n + ' · ' : '') + esc(m.by || 'Staff') + ', ' + esc(when(m.at)) + '</small>' : '') + '</span><span class="gdchip" style="background:' + L[1] + ';color:' + L[2] + '">' + L[0] + '</span></button>';
      if (!open) return h + '</div>';
      var n = 0, body = s.b.map(function (b) {
        if (isStep(b, s.b)) { n++; return '<div class="gdb' + (m && (m.st === 'done' || (m.st === 'part' && n <= m.n)) ? ' dim' : '') + '"><b>' + n + '</b><span>' + esc(b[1]) + '</span></div>'; }
        return block(b);
      }).join(''), stops = '';
      if (m && m.st === 'part' && n > 1) for (var k = 1; k < n; k++) stops += '<button type="button" data-stop="' + k + '" aria-label="Step ' + k + '" aria-pressed="' + (m.n === k) + '"' + (m.n === k ? ' class="on"' : '') + '>' + k + '</button>';
      return h + '<div class="gdsb">' + body + '<div class="gdst">' + [['done', 'Done'], ['part', 'Partly done'], ['skip', 'Skipped']].map(function (x) { var on = !!m && m.st === x[0]; return '<button type="button" data-m="' + x[0] + '" class="' + x[0] + (on ? ' on' : '') + '" aria-pressed="' + on + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        (stops ? '<div class="gdstop"><div>Last step you finished</div><span>' + stops + '</span></div>' : '') + '</div></div>';
    }).join('');
    var owe = [];
    data.lessons.forEach(function (x) { x.body.sections.forEach(function (s, i) { var m = mark(c.id, x.day, s.id); if (m && m.st === 'skip') owe.push('<div class="gdowe"><div><b>' + esc(s.t) + '</b><small>Day ' + x.day + ', section ' + two(i) + '</small></div><button type="button" class="btn secondary small" data-owe="' + x.day + '|' + s.id + '" aria-label="Mark ' + esc(s.t) + ' done">Mark done</button></div>'); }); });
    frame('now', '<div class="gdcls">' + cards + '</div>' + hero + '<div class="gdtwo"><section class="gdcard gdmain gdlesson" id="gdles"><h2>Day ' + day + ': ' + esc(l.title) + '</h2><div class="gdmeta"><span>' + t.done + ' of ' + t.n + ' sections done</span><a href="#guide/read/' + day + '">Read the full lesson</a>' + (nx && !same ? '<span>' + esc(nm) + ' is on Day ' + nx.l.day + '</span>' : '') + '</div>' + secs + '</section>' +
      '<div class="gdside"><section class="gdcard"><h2>Before you leave</h2><label for="gdn" style="display:block;font-size:14px;color:var(--muted);margin-bottom:12px">Tell the next ' + esc(nm) + ' instructor what they need to know.</label><textarea id="gdn" maxlength="500" placeholder="Example: Repeat the comb rotation drill first.">' + esc(ui.draft[c.id] || '') + '</textarea><button type="button" class="btn block" id="gdns" style="margin-top:12px">Save note</button></section>' +
      '<section class="gdcard"><h2>Come back to</h2>' + (owe.length ? owe.join('') : '<div class="muted" style="font-size:14px">Nothing has been skipped.</div>') + '</section></div></div>');

    all('[data-c]', function (b) { b.onclick = function () { ui.cls = b.dataset.c; ui.open = null; ui.day[ui.cls] = null; hideUndo(); draw(); var f = q('[data-c="' + ui.cls + '"]'); if (f) f.focus(); }; });
    all('[data-t]', function (b) { b.onclick = function () { ui.open = { c: c.id, d: day, s: openId === b.dataset.t ? '' : b.dataset.t }; draw(); var f = q('[data-t="' + b.dataset.t + '"]'); if (f) f.focus(); }; });
    function save(d, sec, state, step, stay) {
      var was = mark(c.id, d, sec), L2 = lesson(d), i = L2.body.sections.findIndex(function (s) { return s.id === sec; });
      return act('va_guide_mark', { p_class: c.id, p_day: d, p_section: sec, p_state: state, p_step: step || 0 }, function () {
        ui.open = stay ? { c: c.id, d: day, s: sec } : null; if (!stay && d === day) { var n2 = next(c.id); if (!n2 || n2.l.day !== day) ui.open = { c: c.id, d: day, s: '' }; }
        undoBar(nm + ': Day ' + d + ', section ' + two(i) + ' marked ' + (state === 'part' ? 'partly done' : state === 'skip' ? 'skipped' : 'done'), function () {
          act('va_guide_mark', { p_class: c.id, p_day: d, p_section: sec, p_state: was ? was.st : null, p_step: was ? was.n : 0 }, function () { ui.cls = c.id; ui.day[c.id] = day; ui.open = { c: c.id, d: day, s: d === day ? sec : '' }; });
        });
      });
    }
    all('[data-m]', function (b) { b.onclick = function () { var s = b.closest('[data-sec]').dataset.sec, sec = l.body.sections.filter(function (x) { return x.id === s; })[0]; var n = sec.b.filter(function (x) { return isStep(x, sec.b); }).length; save(day, s, b.dataset.m, b.dataset.m === 'part' && n > 1 ? 1 : 0, b.dataset.m === 'part'); }; });
    all('[data-stop]', function (b) { b.onclick = function () { save(day, b.closest('[data-sec]').dataset.sec, 'part', +b.dataset.stop, true); }; });
    all('[data-owe]', function (b) { b.onclick = function () { var p = b.dataset.owe.split('|'); save(+p[0], p[1], 'done'); }; });
    var go = q('#gdgo'); if (go) go.onclick = function () { ui.day[c.id] = nx.l.day; ui.open = { c: c.id, d: nx.l.day, s: nx.l.body.sections[nx.i].id }; draw(); var e = q('[data-sec="' + ui.open.s + '"]'); if (e) { e.scrollIntoView({ block: 'center' }); e.querySelector('button').focus({ preventScroll: true }); } };
    var ta = q('#gdn'); ta.oninput = function () { ui.draft[c.id] = ta.value; };
    q('#gdns').onclick = function () { if (!ta.value.trim()) { env.toast('Type a note first', true); ta.focus(); return; } act('va_guide_note', { p_class: c.id, p_note: ta.value }, function () { ui.draft[c.id] = ''; env.toast('Note saved for ' + nm); }); };
  }
  function block(b) {
    return b[0] === 'S' ? '<h4>' + esc(b[1]) + '</h4>' : b[0] === 'P' ? '<p class="p">' + esc(b[1]) + '</p>' : b[0] === 'T' ? '<p>' + esc(b[1]) + '</p>' :
      '<div class="gdb' + (b[0] === 'b' ? ' sub' : '') + '"><b>' + (b[0] === 'N' ? esc(b[2] || '') : '•') + '</b><span>' + esc(b[1]) + '</span></div>';
  }

  // ---------- All days ----------
  function drawDays() {
    var cs = classes(), pos = {}; cs.forEach(function (c) { pos[c.id] = next(c.id); });
    var rows = data.lessons.map(function (l) {
      return '<tr><th scope="row"><a href="#guide/read/' + l.day + '"><span>Day ' + l.day + '</span><span>' + esc(l.title) + '</span></a></th>' + cs.map(function (c) {
        var t = tally(c.id, l), p = pos[c.id], cur = p && p.l.day === l.day, any = t.done + t.skip + t.part;
        var x = cur && any ? ['pill', 'Here now, ' + t.done + ' of ' + t.n, 'background:' + env.color(c.id) + ';color:#fff'] : cur ? ['pill', 'Up next', 'background:' + env.color(c.id) + ';color:#fff'] : t.done === t.n ? ['fin', 'Finished', ''] : t.done + t.skip === t.n ? ['pill', t.skip + ' skipped', 'background:#FEF0C7;color:#6B4700'] : any ? ['', t.done + ' of ' + t.n + ' done', ''] : ['', 'Not started', ''];
        return '<td data-l="' + esc(cname(c).replace(/ class$/i, '')) + '"><a href="#guide/lesson/' + c.id + '/' + l.day + '" class="' + x[0] + '"' + (x[2] ? ' style="' + x[2] + '"' : '') + ' aria-label="' + esc(cname(c)) + ', Day ' + l.day + ': ' + x[1] + '">' + x[1] + '</a></td>';
      }).join('') + '</tr>';
    }).join('');
    var byId = {}; env.classes().forEach(function (c) { byId[c.id] = c; });
    var log = st.log.map(function (x) { var c = byId[x.c]; return '<div class="gdl"><div class="n"><i style="background:' + (c ? env.color(c.id) : '#AEB5C2') + '"></i>' + esc(c ? cname(c) : 'Lessons') + '</div><div style="margin-top:3px">' + esc(x.what) + '</div><small>' + esc(x.by || 'Staff') + ', ' + esc(when(x.at)) + '</small></div>'; }).join('');
    frame('days', '<div class="gdtwo"><section class="gdcard gdmain" style="flex-basis:560px;padding:10px 24px 6px;overflow-x:auto"><table class="gdt"><thead><tr><th scope="col">Lesson</th>' + cs.map(function (c) { return '<th scope="col">' + esc(cname(c)) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></section>' +
      '<div class="gdside" style="flex-basis:270px"><section class="gdcard" style="padding-bottom:8px"><h2 style="margin-bottom:12px">Latest marks</h2>' + (log || '<div class="muted" style="font-size:14px;padding-bottom:12px">Nothing marked yet.</div>') + '</section>' +
      (data.manage && cs.length ? '<section class="gdcard"><h2>Director tools</h2><div class="muted" style="font-size:14px;margin-bottom:14px">Instructors don’t see these.</div><button type="button" class="btn block" id="gdset">Set where a class is</button><button type="button" class="btn secondary block" id="gdre" style="margin-top:10px">Start a class over</button></section>' : '') + '</div></div>');
    function pick(id) { return '<div><label for="' + id + '">Class</label><select id="' + id + '">' + cs.map(function (c) { return '<option value="' + c.id + '">' + esc(cname(c)) + '</option>'; }).join('') + '</select></div>'; }
    var a = q('#gdset'); if (a) a.onclick = function () {
      var m = modal('<h2>Set where a class is</h2><div class="gdf">' + pick('gdsc') + '<div><label for="gdsd">Next lesson to teach</label><select id="gdsd">' + data.lessons.map(function (l) { return '<option value="' + l.day + '">Day ' + l.day + ': ' + esc(l.title) + '</option>'; }).join('') + '</select></div><div class="gdhelp">Every lesson before this one is marked done. This one and everything after it is cleared.</div>' + foot('Save') + '</div>');
      m.el.querySelector('#gdok').onclick = async function () { if (await act('va_guide_set_day', { p_class: m.el.querySelector('#gdsc').value, p_day: +m.el.querySelector('#gdsd').value }, function () { ui.day = {}; ui.open = null; })) { m.close(); env.toast('Saved'); } };
    };
    var b = q('#gdre'); if (b) b.onclick = function () {
      var m = modal('<h2>Start a class over at Day 1</h2><div class="gdf">' + pick('gdsc') + '<div class="gdhelp">Use this when a new group of beginners starts. The class goes back to Day 1 with nothing marked and no note.</div>' + foot('Start over') + '</div>');
      m.el.querySelector('#gdok').onclick = async function () { if (await act('va_guide_restart', { p_class: m.el.querySelector('#gdsc').value }, function () { ui.day = {}; ui.open = null; })) { m.close(); env.toast('Back to Day 1'); } };
    };
  }
  function foot(t) { return '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn secondary" id="gdno">Cancel</button><button type="button" class="btn" id="gdok">' + t + '</button></div>'; }
  function modal(html, wide) { var m = env.modal(html); var x = m.el.classList.contains('modal') ? m.el : m.el.querySelector('.modal'); if (x) x.classList.add('gdm'); if (x && wide) x.classList.add('wide'); var n = m.el.querySelector('#gdno'); if (n) n.onclick = m.close; return m; }

  // ---------- Read lessons ----------
  function lessonHtml(l) {
    return l.body.intro.map(block).join('') + l.body.sections.map(function (s, i) { return '<h3><span>' + two(i) + '</span><span>' + esc(s.t) + '</span></h3>' + s.b.map(block).join(''); }).join('') + l.body.outro.map(block).join('');
  }
  function text(l) { return (l.title + ' ' + l.body.intro.concat(l.body.outro).map(function (b) { return b[1]; }).join(' ') + ' ' + l.body.sections.map(function (s) { return s.t + ' ' + s.b.map(function (b) { return b[1]; }).join(' '); }).join(' ')).toLowerCase(); }
  function drawRead(day) {
    if (!lesson(day)) { var n0 = ui.cls && next(ui.cls); day = n0 ? n0.l.day : data.lessons[0].day; }
    var l = lesson(day), i = data.lessons.indexOf(l);
    frame('read', '<div class="gdtwo"><section class="gdcard gdlist" aria-label="Lessons"><label for="gdq" style="display:block;font-size:14px;font-weight:600;margin:0 8px 6px">Find a topic</label><div style="padding:0 8px"><input id="gdq" type="search" placeholder="Try perm rod or fade" value="' + esc(ui.q) + '"></div><div role="status" id="gdct" style="font-size:13px;color:var(--muted);margin:10px 8px 8px"></div><div class="gdlb" id="gdls"></div></section>' +
      '<article class="gdcard gdread"><div class="gdbar"><div><button type="button" class="btn secondary small" id="gdp"' + (i ? '' : ' disabled') + '>Previous day</button><button type="button" class="btn secondary small" id="gdx"' + (i < data.lessons.length - 1 ? '' : ' disabled') + '>Next day</button></div><div><button type="button" class="btn secondary small" id="gdpr">Print</button>' + (data.manage ? '<button type="button" class="btn secondary small" id="gded">Edit lesson</button>' : '') + '</div></div><div class="in"><div class="gdday">Day ' + day + '</div><h2>' + esc(l.title) + '</h2>' + lessonHtml(l) + '</div></article></div>');
    function list() {
      var s = ui.q.trim().toLowerCase(), hit = data.lessons.filter(function (x) { return !s || text(x).indexOf(s) !== -1; });
      q('#gdct').textContent = !s ? data.lessons.length + ' lessons' : hit.length ? hit.length + (hit.length === 1 ? ' lesson covers this' : ' lessons cover this') : 'No lessons mention that.';
      q('#gdls').innerHTML = hit.map(function (x) { return '<button type="button" data-d="' + x.day + '"' + (x.day === day ? ' class="on" aria-current="true"' : '') + '><span>Day ' + x.day + '</span><span>' + esc(x.title) + '</span></button>'; }).join('');
      all('[data-d]', function (b) { b.onclick = function () { location.hash = '#guide/read/' + b.dataset.d; }; });
    }
    list(); var on = q('.gdlb .on'); if (on && window.innerWidth <= 640) q('#gdls').scrollTop = on.offsetTop - q('#gdls').offsetTop - 60;
    q('#gdq').oninput = function () { ui.q = this.value; list(); };
    q('#gdp').onclick = function () { location.hash = '#guide/read/' + data.lessons[i - 1].day; }; q('#gdx').onclick = function () { location.hash = '#guide/read/' + data.lessons[i + 1].day; };
    q('#gdpr').onclick = function () { print('Day ' + day + ': ' + l.title, '<div class="k">Day ' + day + '</div><h1>' + esc(l.title) + '</h1>' + lessonHtml(l)); };
    var e = q('#gded'); if (e) e.onclick = function () { editLesson(l); };
  }
  function print(title, html) {
    var w = window.open('', '_blank'); if (!w) { env.toast('Allow pop-ups to print', true); return; }
    w.document.write('<!doctype html><title>' + esc(title) + '</title><style>@page{size:letter;margin:.6in}body{font:15px/1.5 Inter,Arial,sans-serif;color:#14213D;margin:0 auto;max-width:760px}h1{font-size:25px;line-height:1.2;margin:2px 0 14px}h2{font-size:18px;border-top:2px solid #14213D;padding-top:12px;margin:22px 0 8px}h3{display:flex;gap:12px;font-size:17px;margin:22px 0 6px;break-after:avoid}h4{font-size:15px;margin:12px 0 3px;break-after:avoid}p{margin:5px 0}p.p,.k,small{color:#5B6477}.k{font-weight:600}.gdb{display:flex;gap:10px;padding:2px 0}.gdb b{min-width:18px}.gdb.sub{padding-left:28px}.r{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;font-size:13.5px}.r h4{font-size:14.5px}.r ol{margin:4px 0;padding-left:18px}.wk{break-inside:avoid}</style>' + html + '<scr' + 'ipt>window.onload=function(){window.print()}</scr' + 'ipt>');
    w.document.close();
  }

  // Lessons are edited as plain lines. The first characters say what each line is.
  function toLines(bs) { return bs.map(function (b) { return b[0] === 'S' ? '# ' + b[1] : b[0] === 'P' ? '> ' + b[1] : b[0] === 'B' ? '- ' + b[1] : b[0] === 'b' ? '-- ' + b[1] : b[0] === 'N' ? (b[2] || '1.') + ' ' + b[1] : b[1]; }).join('\n'); }
  function fromLines(t) {
    return t.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) {
      var m;
      if ((m = x.match(/^#+\s*(.+)$/))) return ['S', m[1]];
      if ((m = x.match(/^>\s*(.+)$/))) return ['P', m[1]];
      if ((m = x.match(/^--\s*(.+)$/))) return ['b', m[1]];
      if ((m = x.match(/^[-•]\s*(.+)$/))) return ['B', m[1]];
      if ((m = x.match(/^(\d{1,2})[.)]\s+(.+)$/))) return ['N', m[2], m[1] + '.'];
      return ['T', x];
    });
  }
  function editLesson(l) {
    function sec(s) { return '<div class="gdes" data-id="' + esc(s.id) + '"><div><label>Section title<input data-st value="' + esc(s.t) + '" maxlength="200" style="margin-top:6px"></label></div><div><label>Section<textarea data-sb rows="' + Math.min(14, Math.max(4, s.b.length + 1)) + '" style="margin-top:6px">' + esc(toLines(s.b)) + '</textarea></label></div><div><button type="button" class="btn danger small" data-rm>Remove this section</button></div></div>'; }
    var m = modal('<h2>Edit Day ' + l.day + '</h2><div class="gdf"><div class="gdhelp">Put each item on its own line. Start the line with <b>-</b> for a bullet, <b>--</b> for a bullet under it, <b>1.</b> for a numbered step, <b>#</b> for a small heading or <b>&gt;</b> for a purpose line.</div>' +
      '<div><label for="gdet">Lesson title</label><input id="gdet" maxlength="200" value="' + esc(l.title) + '"></div><div><label for="gdei">Before the sections</label><textarea id="gdei" rows="6">' + esc(toLines(l.body.intro)) + '</textarea></div><div id="gdess" style="display:flex;flex-direction:column;gap:14px">' + l.body.sections.map(sec).join('') + '</div><div><button type="button" class="btn secondary" id="gdea">Add a section</button></div><div><label for="gdeo">After the sections</label><textarea id="gdeo" rows="6">' + esc(toLines(l.body.outro)) + '</textarea></div>' + foot('Save lesson') + '</div>', true);
    var box = m.el.querySelector('#gdess');
    function bind() { box.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { if (box.children.length < 2) { env.toast('A lesson needs at least one section', true); return; } if (window.confirm('Remove this section? Nothing changes until you save the lesson.')) b.closest('.gdes').remove(); }; }); }
    bind();
    m.el.querySelector('#gdea').onclick = function () { var d = document.createElement('div'); d.innerHTML = sec({ id: 'x' + Date.now().toString(36), t: '', b: [] }); box.appendChild(d.firstChild); bind(); box.lastChild.querySelector('input').focus(); };
    m.el.querySelector('#gdok').onclick = async function () {
      var btn = this, body = { intro: fromLines(m.el.querySelector('#gdei').value), outro: fromLines(m.el.querySelector('#gdeo').value), sections: Array.prototype.map.call(box.children, function (d) { return { id: d.dataset.id, t: d.querySelector('[data-st]').value.trim(), b: fromLines(d.querySelector('[data-sb]').value) }; }) };
      btn.disabled = true;
      try { data = await call('va_guide_lesson_save', { p_day: l.day, p_title: m.el.querySelector('#gdet').value, p_body: body, p_was: l.updated_at }); m.close(); env.toast('Lesson saved'); draw(); }
      catch (e) { btn.disabled = false; env.toast(env.errText(e), true); }
    };
  }

  // ---------- Senior discussions ----------
  function slots() { return st.plan.slots; }
  function dateOf(t) { return add(st.plan.start, 7 * (t.week - 1) + slots()[t.slot].dow - 1); }
  function weeks() { var w = []; data.topics.forEach(function (t) { if (w.indexOf(t.week) === -1) w.push(t.week); }); return w; }
  function ofWeek(w) { return data.topics.filter(function (t) { return t.week === w && slots()[t.slot]; }); }
  function kind(t) { return t.thought ? 'Thought of the Day' : 'Discussion topic'; }
  function drawWeek() {
    var td = env.today(), ws = weeks(), w = ws.filter(function (x) { var l = ofWeek(x); return l.length && dateOf(l[l.length - 1]) >= td; })[0];
    if (w == null) {
      frame('week', '<section class="gdcard"><h2>These discussions are finished</h2><div class="muted">' + (data.manage ? 'When the next group of seniors is ready, set the new start date on the full schedule.' : 'A director sets the start date for the next group of seniors.') + '</div><a class="btn secondary" href="#guide/schedule" style="margin-top:14px">See the full schedule</a></section>'); return;
    }
    var list = ofWeek(w), sel = list.filter(function (t) { return t.id === ui.slot; })[0] || list.filter(function (t) { return dateOf(t) >= td; })[0] || list[0], d = dateOf(sel), on = st.talk[sel.id];
    frame('week', (dateOf(list[0]) > td && w === ws[0] ? '<div class="gdsub" style="margin:0">Starts ' + esc(long(dateOf(list[0]))) + '.</div>' : '') +
      '<div class="gdwk" role="group" aria-label="This week">' + list.map(function (t) { var x = dateOf(t); return '<button type="button" data-w="' + t.id + '" aria-pressed="' + (t === sel) + '"' + (t === sel ? ' class="on"' : '') + '>' + DOW[slots()[t.slot].dow] + '<small>' + (st.talk[t.id] ? 'Discussed' : env.closed(x) ? 'School closed' : x === td ? 'Today' : x < td ? 'Not discussed' : md(x)) + '</small></button>'; }).join('') + '</div>' +
      '<section class="gdhero gdtalk" aria-label="Discussion"><div class="a"><div class="k">' + kind(sel) + '</div><h2>' + esc(sel.title) + '</h2><div class="s">' + DOW[slots()[sel.slot].dow] + ', ' + md(d) + ' at ' + t12(slots()[sel.slot].time) + (env.closed(d) ? '. School is closed this day.' : '') + '</div><button type="button" class="w' + (on ? ' on' : '') + '" id="gdtk" aria-pressed="' + !!on + '">' + (on ? 'Discussed. Tap to undo' : 'Mark as discussed') + '</button>' + (on ? '<div class="s" style="font-size:14px">' + esc(on.by || 'Staff') + ', ' + esc(when(on.at)) + '</div>' : '') + '</div>' +
      '<div class="gdpts"><h3>Talking points</h3>' + sel.points.map(function (p, i) { return '<div class="r"><b>' + (i + 1) + '</b><span>' + esc(p) + '</span></div>'; }).join('') + (sel.closing ? '<div class="e"><b>End with this</b>' + esc(sel.closing) + '</div>' : '') + '</div></section>');
    all('[data-w]', function (b) { b.onclick = function () { ui.slot = b.dataset.w; draw(); var f = q('[data-w="' + ui.slot + '"]'); if (f) f.focus(); }; });
    q('#gdtk').onclick = function () { ui.slot = sel.id; act('va_guide_talk', { p_topic: sel.id, p_done: !on }); };
  }
  function drawSchedule() {
    var ws = weeks(), sl = slots(), last = data.topics[data.topics.length - 1], sel = data.topics.filter(function (t) { return t.id === ui.pick; })[0] || data.topics[0], d = dateOf(sel);
    var rows = ws.map(function (w) {
      var l = ofWeek(w), a = dateOf(l[0]), z = dateOf(l[l.length - 1]);
      return '<tr><th scope="row">Week ' + w + '<small>' + md(a) + (z !== a ? ' to ' + (z.slice(0, 7) === a.slice(0, 7) ? +z.slice(8) : md(z)) : '') + '</small></th>' + sl.map(function (s, i) {
        var t = l.filter(function (x) { return x.slot === i; })[0]; if (!t) return '<td></td>';
        var n = env.closed(dateOf(t)) ? 'School closed' : st.talk[t.id] ? 'Discussed' : '';
        return '<td data-l="' + DOW[s.dow] + (t.thought ? ', Thought of the Day' : '') + '"><button type="button" data-p="' + t.id + '" class="' + (t.thought ? 'th' : '') + (t === sel ? ' on' : '') + '" aria-pressed="' + (t === sel) + '">' + esc(t.title) + (n ? '<small>' + n + '</small>' : '') + '</button></td>';
      }).join('') + '</tr>';
    }).join('');
    frame('schedule', '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px 28px"><div style="flex:1 1 380px;min-width:0"><h2 style="font-size:21px;line-height:1.3">' + esc(st.plan.label) + ', ' + md(dateOf(data.topics[0])) + ' to ' + md(dateOf(last)) + '</h2><div class="gdsub">' + ws.length + ' weeks. Pick a topic to see its talking points.</div></div><div style="display:flex;gap:10px;flex-wrap:wrap">' + (data.manage ? '<button type="button" class="btn secondary" id="gddt">Change dates</button>' : '') + '<button type="button" class="btn" id="gdpw">Print all ' + ws.length + ' weeks</button></div></div>' +
      '<div class="gdtwo"><section class="gdcard gdmain" style="flex-basis:600px;padding:8px 18px 6px 22px;overflow-x:auto"><table class="gdt gdsc"><thead><tr><th scope="col">Week<small>Dates</small></th>' + sl.map(function (s, i) { var th = data.topics.some(function (t) { return t.slot === i && t.thought; }); return '<th scope="col">' + DOW[s.dow] + '<small>' + t12(s.time) + (th ? ', Thought of the Day' : '') + '</small></th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></section>' +
      '<aside class="gdcard gdside" id="gdpn" tabindex="-1" style="display:block;outline:0" aria-label="Selected topic"><div style="font-size:14px;color:var(--muted)">' + DOW[sl[sel.slot].dow] + ', ' + md(d) + ' at ' + t12(sl[sel.slot].time) + '</div><div style="font-weight:600;font-size:14px;color:var(--teal);margin-top:14px">' + kind(sel) + '</div><h2 style="font-size:22px;line-height:1.25;margin:4px 0 12px">' + esc(sel.title) + '</h2>' +
      sel.points.map(function (p, i) { return '<div class="gdb"><b style="color:var(--teal)">' + (i + 1) + '</b><span>' + esc(p) + '</span></div>'; }).join('') + (sel.closing ? '<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:14px;line-height:1.5"><div style="font-size:14px;font-weight:600;color:var(--teal);margin-bottom:3px">End with this</div>' + esc(sel.closing) + '</div>' : '') +
      (data.manage ? '<button type="button" class="btn secondary block" id="gdte" style="margin-top:18px">Edit topic</button>' : '') + '</aside></div>');
    all('[data-p]', function (b) { b.onclick = function () { ui.pick = b.dataset.p; var sc = q('.gdsc').parentNode.scrollLeft; draw(); q('.gdsc').parentNode.scrollLeft = sc; var p = q('#gdpn'), r = p.getBoundingClientRect(); if (r.top > window.innerHeight - 160 || r.bottom < 60) p.scrollIntoView({ block: 'center' }); var f = q('[data-p="' + ui.pick + '"]'); if (f) f.focus({ preventScroll: true }); }; });
    q('#gdpw').onclick = function () {
      print(st.plan.label + ' discussions', '<h1>' + esc(st.plan.label) + ': ' + ws.length + ' weeks of discussions</h1><p class="p">For instructors only.</p>' + ws.map(function (w) { return '<div class="wk"><h2>Week ' + w + '</h2><div class="r">' + ofWeek(w).map(function (t) { return '<div><small>' + DOW[sl[t.slot].dow] + ', ' + md(dateOf(t)) + ' at ' + t12(sl[t.slot].time) + '<br>' + kind(t) + '</small><h4>' + esc(t.title) + '</h4><ol>' + t.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol>' + (t.closing ? '<p><b>End with this:</b> ' + esc(t.closing) + '</p>' : '') + '</div>'; }).join('') + '</div></div>'; }).join(''));
    };
    var e = q('#gdte'); if (e) e.onclick = function () {
      var m = modal('<h2>Edit topic</h2><div class="gdf"><div><label for="gd1">' + (sel.thought ? 'Thought of the Day' : 'Topic') + '</label><input id="gd1" maxlength="200" value="' + esc(sel.title) + '"></div><div><label for="gd2">Talking points, one on each line</label><textarea id="gd2" rows="7">' + esc(sel.points.join('\n')) + '</textarea></div><div><label for="gd3">End with this</label><input id="gd3" maxlength="600" value="' + esc(sel.closing) + '"></div>' + foot('Save topic') + '</div>');
      m.el.querySelector('#gdok').onclick = async function () {
        var btn = this; btn.disabled = true;
        try { data = await call('va_guide_topic_save', { p_id: sel.id, p_title: m.el.querySelector('#gd1').value, p_points: m.el.querySelector('#gd2').value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean), p_closing: m.el.querySelector('#gd3').value, p_was: sel.updated_at }); m.close(); env.toast('Topic saved'); draw(); }
        catch (x) { btn.disabled = false; env.toast(env.errText(x), true); }
      };
    };
    var dt = q('#gddt'); if (dt) dt.onclick = function () {
      var m = modal('<h2>Change dates</h2><div class="gdf"><div><label for="gd1">First day of Week 1</label><input id="gd1" type="date" value="' + dateOf(data.topics[0]) + '"></div>' + sl.map(function (s, i) { return '<div><label for="gdh' + i + '">' + DOW[s.dow] + ' time</label><input id="gdh' + i + '" type="time" value="' + s.time + '"></div>'; }).join('') + '<div class="gdhelp">Changing the first week clears the “Discussed” marks, so it’s ready for the next group of seniors.</div>' + foot('Save dates') + '</div>');
      m.el.querySelector('#gdok').onclick = async function () { if (await act('va_guide_plan_save', { p_start: m.el.querySelector('#gd1').value || null, p_times: sl.map(function (s, i) { return m.el.querySelector('#gdh' + i).value; }) })) { m.close(); env.toast('Dates saved'); } };
    };
  }

  function draw() {
    if (!here() || !data || !st) return;
    var p = location.hash.slice(1).split('/'), y = window.scrollY, pg = p[1] || '';
    if (!data.lessons.length && !(data.topics.length && st.plan)) { env.main.innerHTML = '<div class="gd"><h1>Instructor Guide</h1><section class="gdcard">Nothing has been added yet.</section></div>'; return; }
    if (!data.lessons.length && pg !== 'schedule') pg = 'seniors';
    if ((pg === 'seniors' || pg === 'schedule') && !(data.topics.length && st.plan)) pg = '';
    if (pg === 'lesson') { ui.cls = p[2]; ui.day[p[2]] = +p[3]; ui.open = null; history.replaceState(null, '', '#guide'); pg = ''; }
    if (pg) hideUndo();
    if (pg === 'days') drawDays(); else if (pg === 'read') drawRead(+p[2] || 0); else if (pg === 'seniors') drawWeek(); else if (pg === 'schedule') drawSchedule(); else drawNow();
    window.scrollTo(0, y);
  }

  async function view(e) {
    env = e; css(); var g = ++gen;
    if (!data) env.main.innerHTML = '<div class="loading">Loading…</div>';
    try {
      var r = await Promise.all([data || call('va_guide_content'), call('va_guide_state')]);
      if (r[0].ver !== r[1].ver) r[0] = await call('va_guide_content');
      if (g !== gen || !here()) return;
      data = r[0]; setState(r[1]);
    } catch (x) { if (g === gen && here()) env.main.innerHTML = '<div class="gd"><h1>Instructor Guide</h1><div class="error-box">' + esc(env.errText(x)) + '</div></div>'; return; }
    draw(); window.scrollTo(0, 0);
    if (!timer) timer = setInterval(poll, 20000);
  }
  window.VAGuide = { view: view, _lines: { to: toLines, from: fromLines } };
})();
