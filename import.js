/* Vono Academy: Import from a spreadsheet (current students, graduates, dropped students, clients).
   The file is read in the browser; nothing is saved until "Import" is pressed.
   Used by director.html: VAImport.view({ main, head, esc, can, classes, sb, reload, startKind }) */
(function () {
  'use strict';
  var XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  var HOLD = '2099-12-31';   // "not tracking yet": a start date far in the future
  var KINDS = {
    current: { label: 'Current students', hint: 'Enrolled now. Their hours carry over.', perm: 'students_edit' },
    graduated: { label: 'Graduates', hint: 'Finished the program.', perm: 'students_edit' },
    dropped: { label: 'Dropped or withdrawn', hint: 'Left before finishing.', perm: 'students_edit' },
    clients: { label: 'Clients', hint: 'Clinic clients for the front desk.', perm: 'clinic' }
  };
  // Fields each kind can use: [key, label, required]
  var FIELDS = {
    students: [['name', 'Name (both names in one column)'], ['first', 'First name'], ['last', 'Last name'], ['code', 'Student ID', 1], ['start', 'Start / entry date', 1],
      ['end', 'Graduation or drop date'], ['sched', 'Scheduled graduation (contract end)'], ['hours', 'Hours they already have'], ['program', 'Program or class'], ['status', 'Status'], ['email', 'Email']],
    clients: [['name', 'Name (both names in one column)'], ['first', 'First name'], ['last', 'Last name'], ['phone', 'Phone'], ['email', 'Email'], ['notes', 'Notes']]
  };
  var GUESS = {
    name: /^(student|client|customer)?\s*(full\s*)?name$|^name\b|student name|client name/i,
    first: /first/i, last: /^last\s*name$|^last$|surname/i,
    code: /student\s*(id|#|no|number)|^id$|^id\s*(#|no|number)/i,
    start: /entry|^start|enroll|begin|contract\s*start/i, sched: /contract\s*(end|grad|comp)|expected|sched|anticipat|projected|^contract$/i,
    end_graduated: /grad|complet/i, end_dropped: /withdr|drop|termin|^lda$|last\s*day/i,
    hours: /hours|hrs/i, program: /program|class|course|shift/i, status: /status/i,
    email: /e-?mail/i, phone: /phone|cell|mobile|tel/i, notes: /note|comment/i
  };

  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = XLSX_URL;
      s.onload = function () { ok(); };
      s.onerror = function () { bad(new Error('Couldn\u2019t load the spreadsheet reader. Check the internet connection and try again.')); };
      document.head.appendChild(s);
    });
  }

  // ---------- Reading the file ----------
  function txt(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  var HEADWORDS = /name|student|client|\bid\b|entry|start|date|hours|hrs|program|status|phone|email|e-mail|grad|withdr|class|first|last|visit|note/i;
  var JUNK = /^(program\s*:|total\b\s*(:|\d|$)|totals?$|page(\s*\d+.*)?$|report\s*(date|:)|printed|run date|grand total|student count|count\s*:)/i;

  function shape(aoa) {
    var best = -1, bestScore = 1;
    for (var r = 0; r < Math.min(aoa.length, 60); r++) {
      var score = 0;
      (aoa[r] || []).forEach(function (c) { var t = txt(c); if (t && t.length < 40 && HEADWORDS.test(t) && !/^\d/.test(t)) score++; });
      if (score > bestScore) { best = r; bestScore = score; }
    }
    var header = best >= 0 ? aoa[best].map(txt) : [];
    var headKey = header.join('|').toLowerCase();
    var data = [];
    for (var i = best + 1; i < aoa.length; i++) {
      var row = aoa[i] || [], vals = row.map(txt), filled = vals.filter(Boolean);
      if (filled.length < 2) continue;
      if (vals.join('|').toLowerCase() === headKey) continue;
      if (JUNK.test(filled[0])) continue;
      if (filled.length <= 3 && /^(total|grand total|number of|count|sum)\b/i.test(filled[0])) continue;
      data.push({ n: i + 1, cells: row });
    }
    var width = 0;
    data.forEach(function (d) { width = Math.max(width, d.cells.length); });
    width = Math.max(width, header.length);
    var cols = [];
    for (var c = 0; c < width; c++) {
      var used = data.filter(function (d) { return txt(d.cells[c]) !== ''; }).length;
      if (!header[c] && used < Math.max(1, data.length * 0.2)) continue;
      if (!used) continue;
      var title = header[c] || '';
      // a title that sits one column to the left of its data (merged cells in some reports)
      if (!title && c > 0 && header[c - 1] && !data.some(function (d) { return txt(d.cells[c - 1]) !== ''; })) title = header[c - 1];
      var samples = [];
      data.some(function (d) { var t = txt(d.cells[c]); if (t) samples.push(t); return samples.length >= 3; });
      cols.push({ i: c, title: title, label: title || ('Column ' + colName(c) + ' (no title)'), samples: samples });
    }
    return { cols: cols, data: data };
  }

  function guessMap(kind, cols) {
    var map = {}, fields = FIELDS[kind === 'clients' ? 'clients' : 'students'];
    fields.forEach(function (f) {
      var key = f[0], re = key === 'end' ? GUESS['end_' + kind] : GUESS[key];
      if (!re) return;
      var hit = cols.find(function (c) { return c.title && re.test(c.title) && !Object.values(map).includes(c.i) && !(key === 'name' && /first|last|visit/i.test(c.title)) && !(key === 'start' && /visit/i.test(c.title)); });
      if (hit) map[key] = hit.i;
    });
    if (map.first != null || map.last != null) delete map.name;
    if (map.name == null && map.first == null) {   // a name column without a title (some reports leave it blank)
      var nm = cols.find(function (c) { return !c.title && c.samples.length && c.samples.every(function (s) { return /[a-z]/i.test(s) && /[ ,]/.test(s) && !/@/.test(s) && !/^\d/.test(s); }); });
      if (nm) map.name = nm.i;
    }
    if (kind === 'clients' && map.phone == null) {
      var ph = cols.find(function (c) { return !Object.values(map).includes(c.i) && c.samples.length && c.samples.every(function (s) { return /^\+?1?[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(s); }); });
      if (ph) map.phone = ph.i;
    }
    return map;
  }

  // ---------- Cleaning values ----------
  function caseWord(w) {
    if (/^(ii|iii|iv|vi|vii|viii)\.?$/i.test(w)) return w.toUpperCase();
    if (w === w.toLowerCase() || w === w.toUpperCase()) return w.toLowerCase().replace(/(^|[-'\u2019])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  function caseName(s) { return s.split(' ').filter(Boolean).map(caseWord).join(' '); }
  function cleanName(raw) {
    var s = txt(raw).replace(/\s*-\s*(PT|FT|P|F)\s*$/i, '');
    var c = s.replace(/[^A-Za-z\u00C0-\u024F' \-\.,\u2019]/g, '').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
    return { text: c, fixed: c.replace(/\s/g, '').toLowerCase() !== s.replace(/[\s]/g, '').toLowerCase() };
  }
  function splitName(raw, order) {
    var cn = cleanName(raw), s = cn.text, first, last, odd = false;
    if (s.indexOf(',') !== -1) {
      last = s.slice(0, s.indexOf(',')); first = s.slice(s.indexOf(',') + 1).replace(/,/g, ' ');
    } else {
      var w = s.split(' ').filter(Boolean);
      if (w.length > 2) odd = true;
      if (order === 'lastfirst') { last = w[0] || ''; first = w.slice(1).join(' '); }
      else { last = w.length > 1 ? w[w.length - 1] : ''; first = w.slice(0, Math.max(1, w.length - 1)).join(' '); }
    }
    return { first: caseName(txt(first)), last: caseName(txt(last)), fixed: cn.fixed, odd: odd, raw: txt(raw) };
  }
  function toDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && v > 1000 && v < 80000) {
      var d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return d.toISOString().slice(0, 10);
    }
    var t = txt(v), m;
    if (/^\d{5}(\.\d+)?$/.test(t)) return toDate(parseFloat(t));
    if ((m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))) {
      var y = +m[3]; if (y < 100) y += y < 50 ? 2000 : 1900;
      if (+m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31) return null;
      return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
    }
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    var p = Date.parse(t);
    return isNaN(p) ? null : new Date(p).toISOString().slice(0, 10);
  }
  function toHours(v) {
    if (v == null || txt(v) === '') return 0;
    var n = typeof v === 'number' ? v : parseFloat(txt(v).replace(/,/g, ''));
    return isNaN(n) ? null : Math.round(n * 100) / 100;
  }
  function statusKind(v) {
    var t = txt(v).toLowerCase();
    if (!t) return null;
    if (/grad|complet/.test(t)) return 'graduated';
    if (/drop|withdr|termin|cancel|expel|dismiss/.test(t)) return 'dropped';
    if (/current|active|enroll|attend|loa|leave|re-?ent/.test(t)) return 'current';
    return null;
  }
  function us(d) { if (!d) return ''; var p = d.split('-'); return p[1] + '/' + p[2] + '/' + p[0]; }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function fmtPhone(s) { var d = digits(s); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : txt(s); }

  // ---------- The page ----------
  function view(env) {
    var esc = env.esc, sb = env.sb;
    var kinds = Object.keys(KINDS).filter(function (k) { return env.can(KINDS[k].perm); });
    var st = { kind: kinds.indexOf(env.startKind) !== -1 ? env.startKind : kinds[0], file: null, shape: null, map: {}, order: 'lastfirst', classMap: {}, track: 'hold', trackDate: '', update: false, rows: [], fixes: {}, onlyProblems: false, busy: false, result: null };

    env.main.innerHTML = env.head('Import from a spreadsheet', 'Excel (.xls, .xlsx) or .csv. Nothing is saved until you press Import.') + '<div id="imp" class="imp"></div>';
    var root = document.getElementById('imp');

    function isStudents() { return st.kind !== 'clients'; }
    function draw() {
      var h = '<section class="card"><h2 style="margin:0 0 10px">1 · What’s in the file</h2><div class="impkinds">' + kinds.map(function (k) {
        return '<label class="impkind' + (st.kind === k ? ' on' : '') + '"><input type="radio" name="ik" value="' + k + '"' + (st.kind === k ? ' checked' : '') + '><span><b>' + KINDS[k].label + '</b><span class="d">' + KINDS[k].hint + '</span></span></label>';
      }).join('') + '</div>' +
        '<label class="impdrop" for="ifile"><input type="file" id="ifile" accept=".xls,.xlsx,.csv,.txt" hidden><b>' + (st.file ? '✓ ' + esc(st.file) : 'Choose a file') + '</b><span class="d">' + (st.file ? (st.shape ? st.shape.data.length + ' rows found · choose another file' : '') : 'Excel or CSV export, like Discovery Pro reports') + '</span></label>' +
        '<div id="ierr"></div></section>';
      if (st.shape) h += mapHtml() + previewHtml();
      if (st.result) h += resultHtml();
      root.innerHTML = h;
      bind();
    }

    // ----- step 2: columns
    function mapHtml() {
      var fields = FIELDS[isStudents() ? 'students' : 'clients'].filter(function (f) { return !(f[0] === 'end' && st.kind === 'current'); });
      var opts = function (key) {
        return '<option value="">Not in this file</option>' + st.shape.cols.map(function (c) { return '<option value="' + c.i + '"' + (st.map[key] === c.i ? ' selected' : '') + '>' + esc(c.label) + (c.samples[0] ? ' · e.g. ' + esc(c.samples[0].slice(0, 28)) : '') + '</option>'; }).join('');
      };
      var h = '<section class="card"><h2 style="margin:0 0 4px">2 · Check the columns</h2><div class="muted" style="font-size:14px;margin-bottom:10px">Vono matched these from the column titles. Change any that are wrong.</div><div class="impmap">' +
        fields.map(function (f) {
          var label = f[1] + (f[0] === 'end' ? (st.kind === 'graduated' ? ' (graduation date)' : ' (drop date)') : '');
          var req = f[2] || (f[0] === 'end' && st.kind !== 'current');
          return '<div class="field"><label for="im_' + f[0] + '">' + esc(label) + (req ? ' <span style="color:var(--red)">*</span>' : '') + '</label><select id="im_' + f[0] + '" data-map="' + f[0] + '">' + opts(f[0]) + '</select></div>';
        }).join('') + '</div>';
      if (st.map.name != null) {
        var ex = (st.shape.data[0] && txt(st.shape.data[0].cells[st.map.name])) || 'smith john';
        if (ex.indexOf(',') === -1) {
          var a = splitName(ex, 'lastfirst'), b = splitName(ex, 'firstlast');
          h += '<fieldset class="impradio"><legend class="label-caps">Names are written</legend>' +
            '<label><input type="radio" name="iord" value="lastfirst"' + (st.order === 'lastfirst' ? ' checked' : '') + '> Last name first (“' + esc(ex) + '” is <b>' + esc(a.first + ' ' + a.last) + '</b>)</label>' +
            '<label><input type="radio" name="iord" value="firstlast"' + (st.order === 'firstlast' ? ' checked' : '') + '> First name first (“' + esc(ex) + '” is <b>' + esc(b.first + ' ' + b.last) + '</b>)</label></fieldset>';
        }
      }
      if (isStudents()) {
        var progs = programs();
        var classOpts = function (val, prog) {
          var o = st.kind === 'current' ? '' : '<option value="">No class</option>';
          o += env.classes.map(function (c) { return '<option value="' + c.id + '"' + (val === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('');
          if (st.kind === 'current') {
            var nm = prog || 'New class';
            if (!env.classes.some(function (c) { return c.name.toLowerCase() === nm.toLowerCase(); })) o += '<option value="new:' + esc(nm) + '"' + (val === 'new:' + nm ? ' selected' : '') + '>+ Make a new class named “' + esc(nm) + '”</option>';
          }
          return o;
        };
        h += '<div class="label-caps" style="margin-top:12px">' + (progs.length ? 'Programs in the file go to these classes' : 'Class') + '</div><div class="impmap">' +
          (progs.length ? progs : ['']).map(function (p) {
            return '<div class="field"><label for="ic_' + encodeURIComponent(p) + '">' + (p ? esc(p) : 'Put everyone in') + '</label><select data-cls="' + esc(p) + '" id="ic_' + encodeURIComponent(p) + '">' + classOpts(st.classMap[p], p) + '</select></div>';
          }).join('') + '</div>';
        if (st.kind === 'current') {
          h += '<fieldset class="impradio"><legend class="label-caps">Start tracking attendance and hours</legend>' +
            '<label><input type="radio" name="itr" value="hold"' + (st.track === 'hold' ? ' checked' : '') + '> Not yet. Front desk and rotation only (no absences until you switch)</label>' +
            '<label><input type="radio" name="itr" value="today"' + (st.track === 'today' ? ' checked' : '') + '> Today</label>' +
            '<label><input type="radio" name="itr" value="date"' + (st.track === 'date' ? ' checked' : '') + '> On <input type="date" id="itrd" value="' + esc(st.trackDate) + '" style="width:auto;height:36px;margin-left:6px"></label></fieldset>' +
            '<label class="impchk"><input type="checkbox" id="iupd"' + (st.update ? ' checked' : '') + '> Students already in Vono with the same ID and name: update their hours and start date (use this when switching to the time clock)</label>';
        }
      }
      return h + '</section>';
    }

    function programs() {
      if (st.map.program == null) return [];
      var seen = {};
      st.shape.data.forEach(function (d) { var p = txt(d.cells[st.map.program]); if (p) seen[p] = 1; });
      return Object.keys(seen).sort();
    }

    // ----- building rows
    function build() {
      var out = [], seen = {}, today = new Date().toISOString().slice(0, 10);
      st.shape.data.forEach(function (d) {
        var g = function (k) { return st.map[k] == null ? '' : d.cells[st.map[k]]; };
        var r = { row: d.n, notes: [], state: 'ok', reason: '' };
        var nm;
        if (st.map.first != null || st.map.last != null) {
          var a = cleanName(g('first')), b = cleanName(g('last'));
          nm = { first: caseName(a.text.replace(/,/g, '')), last: caseName(b.text.replace(/,/g, '')), fixed: a.fixed || b.fixed, odd: false, raw: txt(g('first')) + ' ' + txt(g('last')) };
        } else nm = splitName(g('name'), st.order);
        var fx = st.fixes[d.n];
        if (fx) { nm.first = fx.first; nm.last = fx.last; nm.fixed = false; nm.odd = false; }
        r.first = nm.first; r.last = nm.last;
        if (!r.first && !r.last) return;   // blank line
        if (nm.fixed) { r.state = 'warn'; r.notes.push('Cleaned up from “' + nm.raw + '”'); }
        if (nm.odd) { r.state = 'warn'; r.notes.push('Check how the name was split'); }
        if (isStudents()) {
          r.code = txt(g('code')); r.start = toDate(g('start')); r.end = toDate(g('end')); r.hours = toHours(g('hours'));
          r.program = txt(g('program')); r.email = txt(g('email')); r.sched = toDate(g('sched'));
          var sk = statusKind(g('status'));
          if (st.map.status != null && sk && sk !== st.kind) { r.state = 'skip'; r.reason = 'Status in the file is “' + txt(g('status')) + '”'; }
          else if (!r.first) { r.state = 'skip'; r.reason = 'No first name'; }
          else if (!r.code) { r.state = 'skip'; r.reason = 'No student ID'; }
          else if (!r.start) { r.state = 'skip'; r.reason = 'No start date'; }
          else if (st.kind !== 'current' && !r.end) { r.state = 'skip'; r.reason = st.kind === 'graduated' ? 'No graduation date' : 'No drop date'; }
          else if (r.hours === null) { r.state = 'skip'; r.reason = 'Hours can’t be read'; }
          else if (seen['c' + r.code]) { r.state = 'skip'; r.reason = 'Listed twice in the file'; }
          var cls = st.classMap[st.map.program == null ? '' : r.program];
          r.cls = cls || '';
          if (r.state !== 'skip' && st.kind === 'current' && !cls) { r.state = 'skip'; r.reason = 'No class picked'; }
          seen['c' + r.code] = 1;
          // what goes on the record
          if (st.kind === 'current') {
            r.note = 'Imported · entry date ' + us(r.start);
            r.startSave = st.track === 'hold' ? HOLD : st.track === 'today' ? today : (st.trackDate || '');
            if (r.state !== 'skip' && !r.startSave) { r.state = 'skip'; r.reason = 'Pick the date to start tracking'; }
          } else {
            r.note = 'Imported' + (r.program ? ' · ' + r.program : '') + (st.kind === 'dropped' && !r.hours ? ' · Registered, didn\u2019t start' : '');
            r.startSave = r.start;
          }
        } else {
          r.phone = fmtPhone(g('phone')); r.email = txt(g('email')); r.notesText = txt(g('notes'));
          var key = digits(r.phone) ? digits(r.phone) + '|' + r.last.toLowerCase() + '|' + r.first.charAt(0).toLowerCase() : 'n|' + r.first.toLowerCase() + '|' + r.last.toLowerCase();
          if (!r.first) { r.state = 'skip'; r.reason = 'No first name'; }
          else if (seen[key]) { r.state = 'skip'; r.reason = 'Listed twice in the file'; }
          seen[key] = 1;
        }
        out.push(r);
      });
      st.rows = out;
    }

    // ----- step 3: preview
    function previewHtml() {
      build();
      var ok = st.rows.filter(function (r) { return r.state === 'ok'; }).length, warn = st.rows.filter(function (r) { return r.state === 'warn'; }).length, skip = st.rows.length - ok - warn;
      var list = st.onlyProblems ? st.rows.filter(function (r) { return r.state !== 'ok'; }) : st.rows;
      var cols = isStudents() ? ['Name', 'ID', st.kind === 'current' ? 'Class' : (st.kind === 'graduated' ? 'Graduated' : 'Dropped'), st.kind === 'current' ? 'Entry date' : 'Started', 'Hours', ''] : ['Name', 'Phone', 'Email', ''];
      var clsName = function (v) { if (!v) return '—'; if (v.indexOf('new:') === 0) return v.slice(4) + ' (new)'; var c = env.classes.find(function (k) { return k.id === v; }); return c ? c.name : '—'; };
      var body = list.slice(0, 400).map(function (r) {
        var tag = r.state === 'skip' ? '<span class="impst skip">Skipped: ' + esc(r.reason) + '</span>' : r.state === 'warn' ? '<span class="impst warn">' + esc(r.notes.join(' · ')) + ' <button type="button" class="lnk" data-fix="' + r.row + '">Fix</button></span>' : '<span class="impst ok">Ready</span>';
        var cells = isStudents()
          ? [esc(r.last ? r.last + ', ' + r.first : r.first), esc(r.code), esc(st.kind === 'current' ? clsName(r.cls) : us(r.end)), esc(us(r.start)), r.hours == null ? '?' : r.hours.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })]
          : [esc(r.last ? r.last + ', ' + r.first : r.first), esc(r.phone || '—'), esc(r.email || '—')];
        return '<tr class="' + r.state + '"><td class="d">' + r.row + '</td>' + cells.map(function (c, i) { return '<td' + (isStudents() && i === 4 ? ' class="num"' : '') + '>' + c + '</td>'; }).join('') + '<td>' + tag + '</td></tr>';
      }).join('');
      var n = ok + warn;
      return '<section class="card"><h2 style="margin:0 0 10px">3 · Preview, then import</h2>' +
        '<div class="impcounts"><span class="chip ok">' + ok + ' ready</span>' + (warn ? '<span class="chip warn">' + warn + ' cleaned up (check them)</span>' : '') + (skip ? '<span class="chip skip">' + skip + ' skipped</span>' : '') +
        '<label class="impchk" style="margin-left:auto"><input type="checkbox" id="ionly"' + (st.onlyProblems ? ' checked' : '') + '> Show only rows to check</label></div>' +
        '<div class="table-wrap impprev"><table class="t"><thead><tr><th>Row</th>' + cols.map(function (c) { return '<th' + (c === 'Hours' ? ' class="num"' : '') + '>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' + (body || '<tr><td colspan="7" class="muted">Nothing to show.</td></tr>') + '</tbody></table></div>' +
        (list.length > 400 ? '<div class="d">Showing the first 400 of ' + list.length + '.</div>' : '') +
        '<div class="row" style="margin-top:12px"><button class="btn" id="igo" type="button"' + (n && !st.busy ? '' : ' disabled') + '>' + (st.busy ? 'Importing…' : 'Import ' + n + ' ' + (isStudents() ? (n === 1 ? 'student' : 'students') : (n === 1 ? 'client' : 'clients'))) + '</button>' +
        '<span class="d">Rows already in Vono are skipped, so running the same file again won’t make doubles.</span></div></section>';
    }

    function resultHtml() {
      var r = st.result;
      return '<section class="card impresult"><h2 style="margin:0">Done</h2><div style="font-size:16px"><b>' + r.added + '</b> added' + (r.updated ? ' · <b>' + r.updated + '</b> updated' : '') + (r.skipped.length ? ' · <b>' + r.skipped.length + '</b> skipped' : '') + '</div>' +
        (r.skipped.length ? '<div class="table-wrap" style="max-height:260px"><table class="t"><thead><tr><th>Row</th><th>Name</th><th>Why</th></tr></thead><tbody>' + r.skipped.slice(0, 300).map(function (s) { return '<tr><td>' + s.row + '</td><td>' + esc(s.name || '') + (s.code ? ' (' + esc(s.code) + ')' : '') + '</td><td>' + esc(s.reason) + '</td></tr>'; }).join('') + '</tbody></table></div><button class="btn secondary" id="iskip" type="button">Download the skipped list</button>' : '') +
        '<div class="row"><a class="btn" href="' + (isStudents() ? '#students' : '#clients') + '">Go to ' + (isStudents() ? 'Students' : 'Clients') + '</a></div></section>';
    }

    // ----- events
    function bind() {
      root.querySelectorAll('input[name=ik]').forEach(function (x) { x.onchange = function () { st.kind = x.value; st.result = null; st.fixes = {}; if (st.shape) { st.map = guessMap(st.kind, st.shape.cols); autoClasses(); } draw(); }; });
      document.getElementById('ifile').onchange = function (e) { var f = e.target.files[0]; if (f) readFile(f); };
      root.querySelectorAll('[data-map]').forEach(function (s) { s.onchange = function () { var v = s.value === '' ? null : +s.value; if (v == null) delete st.map[s.dataset.map]; else st.map[s.dataset.map] = v; if (s.dataset.map === 'program') autoClasses(); draw(); }; });
      root.querySelectorAll('input[name=iord]').forEach(function (x) { x.onchange = function () { st.order = x.value; draw(); }; });
      root.querySelectorAll('[data-cls]').forEach(function (s) { s.onchange = function () { st.classMap[s.dataset.cls] = s.value; draw(); }; });
      root.querySelectorAll('input[name=itr]').forEach(function (x) { x.onchange = function () { st.track = x.value; draw(); }; });
      var td = document.getElementById('itrd'); if (td) td.onchange = function () { st.trackDate = td.value; st.track = 'date'; draw(); };
      var up = document.getElementById('iupd'); if (up) up.onchange = function () { st.update = up.checked; };
      var on = document.getElementById('ionly'); if (on) on.onchange = function () { st.onlyProblems = on.checked; draw(); };
      root.querySelectorAll('[data-fix]').forEach(function (b) { b.onclick = function () { fixRow(+b.dataset.fix); }; });
      var go = document.getElementById('igo'); if (go) go.onclick = run;
      var sk = document.getElementById('iskip'); if (sk) sk.onclick = downloadSkipped;
    }

    function autoClasses() {
      st.classMap = {};
      if (!isStudents()) return;
      var progs = programs();
      (progs.length ? progs : ['']).forEach(function (p) {
        var hit = env.classes.find(function (c) { return p && c.name.toLowerCase() === p.toLowerCase(); }) ||
          (p ? env.classes.find(function (c) { var a = c.name.toLowerCase(), b = p.toLowerCase(); return a.indexOf(b) !== -1 || b.indexOf(a) !== -1; }) : null);
        if (hit) st.classMap[p] = hit.id;
        else if (st.kind === 'current') st.classMap[p] = env.classes.length && !p ? env.classes[0].id : 'new:' + (p || 'New class');
        else st.classMap[p] = '';
      });
    }

    function fixRow(n) {
      var r = st.rows.find(function (x) { return x.row === n; }); if (!r) return;
      var m = VA.modal('<h2 style="margin:0">Fix the name (row ' + n + ')</h2><div class="row"><div class="field"><label for="ffn">First name</label><input id="ffn" value="' + esc(r.first) + '"></div><div class="field"><label for="fln">Last name</label><input id="fln" value="' + esc(r.last) + '"></div></div>' +
        '<div class="row"><button class="btn secondary" type="button" id="ffc">Cancel</button><button class="btn" type="button" id="ffs">Save</button></div>');
      m.el.querySelector('#ffc').onclick = m.close;
      m.el.querySelector('#ffs').onclick = function () { st.fixes[n] = { first: caseName(txt(m.el.querySelector('#ffn').value)), last: caseName(txt(m.el.querySelector('#fln').value)) }; m.close(); draw(); };
    }

    async function readFile(f) {
      var err = document.getElementById('ierr');
      err.innerHTML = '<div class="muted">Reading ' + esc(f.name) + '…</div>';
      try {
        await loadXLSX();
        var buf = await f.arrayBuffer();
        var wb = window.XLSX.read(buf, { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        var aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        var sh = shape(aoa);
        if (!sh.data.length) throw new Error('No rows found in that file. Is it the right report?');
        st.file = f.name; st.shape = sh; st.result = null; st.fixes = {};
        st.map = guessMap(st.kind, sh.cols); autoClasses();
        draw();
      } catch (e) { err.innerHTML = '<div class="error-box">' + esc(e.message || String(e)) + '</div>'; }
    }

    async function run() {
      var rows = st.rows.filter(function (r) { return r.state !== 'skip'; });
      if (!rows.length) return;
      st.busy = true; draw();
      var res = { added: 0, updated: 0, skipped: st.rows.filter(function (r) { return r.state === 'skip'; }).map(function (r) { return { row: r.row, name: (r.first + ' ' + r.last).trim(), code: r.code || '', reason: r.reason }; }) };
      try {
        if (isStudents()) {
          // make any new classes first
          var made = {};
          for (var key in st.classMap) {
            var v = st.classMap[key];
            if (v && v.indexOf('new:') === 0 && !made[v]) {
              var c = await sb.rpc('va_import_make_class', { p_name: v.slice(4) });
              if (c.error) throw c.error;
              made[v] = c.data;
            }
          }
          var payload = rows.map(function (r) {
            return { row: r.row, first: r.first, last: r.last, code: r.code, start: r.startSave, end: r.end || '', hours: r.hours || 0, class_id: made[r.cls] || r.cls || '', note: r.note, email: r.email };
          });
          for (var i = 0; i < payload.length; i += 400) {
            var x = await sb.rpc('va_import_students', { p_kind: st.kind, p_rows: payload.slice(i, i + 400), p_update: st.kind === 'current' && st.update });
            if (x.error) throw x.error;
            res.added += x.data.added; res.updated += x.data.updated; res.skipped = res.skipped.concat(x.data.skipped || []);
          }
          var sch = rows.filter(function (r) { return r.sched; }).map(function (r) { return { code: r.code, sched: r.sched }; });
          for (var k = 0; k < sch.length; k += 400) { var z = await sb.rpc('va_import_sched', { p_rows: sch.slice(k, k + 400) }); if (z.error) throw z.error; }
        } else {
          var cp = rows.map(function (r) { return { row: r.row, first: r.first, last: r.last, phone: r.phone, email: r.email, notes: r.notesText }; });
          for (var j = 0; j < cp.length; j += 400) {
            var y = await sb.rpc('va_import_clients', { p_rows: cp.slice(j, j + 400) });
            if (y.error) throw y.error;
            res.added += y.data.added; res.skipped = res.skipped.concat(y.data.skipped || []);
          }
        }
        res.skipped.sort(function (a, b) { return a.row - b.row; });
        st.result = res; st.busy = false;
        if (env.reload) await env.reload();
        draw();
        var rs = root.querySelector('.impresult'); if (rs) rs.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        st.busy = false; draw();
        document.getElementById('ierr').innerHTML = '<div class="error-box">' + esc(VA.errText(e)) + (res.added ? ' (' + res.added + ' were already added before this stopped. Running the file again is safe.)' : '') + '</div>';
        document.getElementById('ierr').scrollIntoView({ block: 'center' });
      }
    }

    function downloadSkipped() {
      var lines = [['Row', 'Name', 'ID', 'Why skipped']].concat(st.result.skipped.map(function (s) { return [s.row, s.name, s.code || '', s.reason]; }));
      var csv = lines.map(function (l) { return l.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = 'Import skipped rows.csv'; document.body.appendChild(a); a.click(); a.remove();
    }

    draw();
  }

  window.VAImport = { view: view, _test: { shape: shape, guessMap: guessMap, splitName: splitName, toDate: toDate, toHours: toHours, statusKind: statusKind } };
})();
