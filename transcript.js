// Vono Academy: transcripts. Used by director.html (official) and student.html (unofficial copy).
// Needs VACalc (calc.js).
(function () {
  var STATUS = { enrolled: 'Enrolled', graduated: 'Graduated', dropped: 'Dropped', withdrew: 'Withdrew', transferred: 'Transferred', leave: 'On leave of absence' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function d(str, withYear) {
    if (!str) return '';
    var a = String(str).slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: withYear === false ? undefined : 'numeric' });
  }
  function range(a, b) {
    if (!a) return '';
    if (!b) return d(a) + ' – now';
    return (a.slice(0, 4) === b.slice(0, 4) ? d(a, false) : d(a)) + ' – ' + d(b);
  }
  function num(n, digits) { return n == null || n === '' || isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 }); }
  function letter(g) { return g >= 90 ? 'A' : g >= 80 ? 'B' : g >= 70 ? 'C' : g >= 60 ? 'D' : 'F'; }

  // Put together everything the transcript shows
  function build(o) {
    var C = o.C, sc = o.school, st = o.student, m = o.summary, tz = sc.timezone, now = new Date(), today = C.localDate(now, tz);
    var moves = (st.moves || []).slice().sort(function (a, b) { return a.effective_date < b.effective_date ? -1 : 1; });
    var byId = st.classesById || {};
    function classOn(day) {
      if (!moves.length) return o.cls;
      var id = moves[0].from_class_id;
      moves.forEach(function (x) { if (x.effective_date <= day) id = x.to_class_id; });
      return id ? (byId[id] || (o.cls && o.cls.id === id ? o.cls : null)) : null;
    }
    var byDay = C.groupByDay(o.punches || [], tz);
    function hoursBetween(from, to) {
      var mins = 0;
      Object.keys(byDay).forEach(function (x) { if (x >= from && x <= to) mins += C.dayWorked(byDay[x], classOn(x), now); });
      (m.onlineDays || []).forEach(function (od) { if (od.date >= from && od.date <= to && !od.clockedIn && !od.removal) mins += od.minutes; });
      return mins / 60;
    }
    var rows = [];
    (o.past || []).forEach(function (p) {
      rows.push({ name: p.name, start: p.start_date, end: p.end_date, level: p.level || '', scheduled: p.scheduled_hours, attended: Number(p.attended_hours), absence: p.absence_hours,
        final: p.final_grade == null ? null : Number(p.final_grade), result: p.result || '' });
    });
    var curSent = false;
    (o.reportcards || []).filter(function (r) { return r.status === 'sent'; }).forEach(function (r) {
      var x = r.data || {};
      if (r.period_key === sc.semester_start) curSent = true;
      rows.push({ name: r.period_label || 'Program', start: x.start, end: x.end, level: x.level_now || String(x.course_level || '').split(' · ')[0], scheduled: x.scheduled_hours,
        attended: Number(x.attended_hours) || 0, absence: x.missed_hours, final: x.final === '' || x.final == null ? null : Number(x.final), result: x.result || '' });
    });
    // This semester, if it hasn't had a report card yet
    var status = st.status || (st.active ? 'enrolled' : 'withdrew');
    if (sc.semester_start && sc.semester_end && !curSent && st.start_date <= sc.semester_end && (status === 'enrolled' || status === 'leave')) {
      var from = sc.semester_start > st.start_date ? sc.semester_start : st.start_date, to = sc.semester_end < today ? sc.semester_end : today, sched = 0;
      for (var x = from; x <= sc.semester_end; x = C.addDays(x, 1)) {
        var c = classOn(x); if (!c) continue;
        if (C.isClassDay(x, c, sc)) sched += C.requiredMinutes(c);
        sched += (C.onlineHours(x, c, sc) || 0) * 60;
      }
      rows.push({ name: sc.semester_name || 'This semester', start: sc.semester_start, end: sc.semester_end, level: st.level || '', scheduled: Math.round(sched / 6) / 10,
        attended: Math.round(hoursBetween(from, to) * 10) / 10, absence: Math.round(((m.absenceMinutes || 0) + (m.excusedMinutes || 0)) / 6) / 10, final: null, result: 'In progress' });
    }
    rows.sort(function (a, b) { return String(a.start) < String(b.start) ? -1 : 1; });
    var gw = 0, gs = 0;
    rows.forEach(function (r) { if (r.final != null && r.attended > 0) { gw += r.attended; gs += r.final * r.attended; } });
    var overall = gw ? Math.round(gs / gw * 10) / 10 : null;
    // Expected completion, from the last 8 weeks' pace
    var expected = null, left = (Number(m.requiredHours) || 0) - m.totalHours;
    if (status === 'enrolled' && left > 0) {
      var rate = hoursBetween(C.addDays(today, -56), today) / 8;
      if (rate >= 2) { var t = new Date(now.getTime() + left / rate * 7 * 86400000); expected = t.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
    }
    var events = [];
    (st.pauses || []).filter(function (p) { return p.kind === 'leave'; }).forEach(function (p) { events.push({ at: p.start_date, t: range(p.start_date, p.end_date) + ': Leave of absence' }); });
    moves.forEach(function (mv) {
      var a = byId[mv.from_class_id], b = byId[mv.to_class_id];
      events.push({ at: mv.effective_date, t: d(mv.effective_date) + ': Moved' + (a ? ' from ' + a.name : '') + (b ? ' to ' + b.name : ' out of class') });
    });
    events.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    var ns = o.ns || {}, lh = ns.letterhead || {};
    return {
      official: !!o.official, issuedBy: o.issuedBy || '', issued: today,
      school: { name: lh.name || sc.name, line2: lh.line2 || '', street: lh.street || '', city: lh.city || '', logo: lh.logo || '' },
      student: { name: st.first_name + ' ' + st.last_name, code: st.student_code, start: st.start_date, status: STATUS[status] || status, status_date: status !== 'enrolled' ? st.status_date : null, level: st.level || '' },
      program: ns.program || '', required: Number(m.requiredHours) || 0,
      rows: rows, total: m.totalHours, online: (m.onlineMinutes || 0) / 60, before: Number(st.starting_hours) || 0,
      services_pct: o.services ? o.services.pct : null, services: o.services ? o.services.items.filter(function (i) { return i.required; }) : [],
      overall: overall, expected: expected, events: events.map(function (e) { return e.t; }), pass: Number(ns.rc_pass) || 70
    };
  }

  function html(t) {
    var title = (t.official ? 'OFFICIAL' : 'UNOFFICIAL') + ' TRANSCRIPT';
    var svc = t.services, half = Math.ceil(svc.length / 2), svcRows = '';
    for (var i = 0; i < half; i++) {
      var a = svc[i], b = svc[i + half];
      svcRows += '<tr><td>' + esc(a.name) + '</td><td class="r">' + a.done + '</td><td class="r">' + a.required + '</td><td></td>' +
        (b ? '<td>' + esc(b.name) + '</td><td class="r">' + b.done + '</td><td class="r">' + b.required + '</td>' : '<td></td><td></td><td></td>') + '</tr>';
    }
    var pct = t.required ? Math.round(t.total * 100 / t.required) : 0;
    var lvl = !!t.student.level || t.rows.some(function (r) { return r.level; });
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + esc(t.student.name) + ' – ' + (t.official ? 'Transcript' : 'Unofficial transcript') + '</title><style>' +
      '@page{size:letter portrait;margin:0.5in}' +
      'body{margin:0;background:#E9ECF1;font-family:Helvetica,Arial,sans-serif;color:#14213D}' +
      '.bar{position:sticky;top:0;background:#14213D;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font:500 14px Helvetica,Arial,sans-serif}' +
      '.bar button{height:36px;padding:0 16px;border-radius:8px;border:0;background:#0F766E;color:#fff;font:600 14px Helvetica,Arial,sans-serif;cursor:pointer}' +
      '.page{width:7.5in;min-height:10in;margin:16px auto;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.15);padding:0.5in;box-sizing:content-box;font-size:10pt;line-height:1.35;position:relative}' +
      '@media print{body{background:#fff}.bar{display:none}.page{margin:0;box-shadow:none;padding:0;width:auto;min-height:0}}' +
      '.sec{color:#1F4F66;font-weight:700;font-size:11pt;border-bottom:1px solid #1F4F66;padding-bottom:2px;margin:14px 0 6px;break-after:avoid}' +
      'table{width:100%;border-collapse:collapse}th{text-align:left;font-weight:700;border-bottom:1px solid #8A93A6;padding:3px 4px;font-size:8.5pt;vertical-align:bottom}td{border-bottom:.5px solid #C9D0DC;padding:3px 4px;font-size:9.5pt}' +
      'tr{break-inside:avoid}thead{display:table-header-group}.r{text-align:right}.kv{display:grid;grid-template-columns:1fr 1fr;gap:3px 18px}.kv span{color:#6B7385}' +
      '.wm{position:absolute;top:42%;left:0;right:0;text-align:center;font-size:64pt;font-weight:700;color:rgba(20,33,61,.06);transform:rotate(-24deg);pointer-events:none}' +
      '</style></head><body><div class="bar"><button onclick="window.print()">Print or save as PDF</button><span>Letter size, portrait. Choose “Save as PDF” as the printer to keep a copy.</span></div>' +
      '<div class="page">' + (t.official ? '' : '<div class="wm">UNOFFICIAL</div>') +
      (t.school.logo ? '<div style="text-align:center;margin-bottom:8px"><img src="' + esc(t.school.logo) + '" alt="" style="max-height:54px;max-width:240px"></div>' : '') +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start"><div style="line-height:1.4"><b>' + esc(t.school.name) + '</b>' + (t.school.line2 ? '<br><b>' + esc(t.school.line2) + '</b>' : '') +
      (t.school.street ? '<br>' + esc(t.school.street) : '') + (t.school.city ? '<br>' + esc(t.school.city) : '') + '</div>' +
      '<div style="text-align:right"><div style="font-size:16pt;font-weight:700;color:#1F4F66">' + title + '</div><div style="font-size:10pt;color:#1F4F66">' + (t.official ? 'Issued ' : 'Printed ') + d(t.issued) + '</div></div></div>' +
      '<div style="border-bottom:1.5px solid #14213D;margin:10px 0 8px"></div>' +
      '<div class="kv"><div><span>Student:</span> <b>' + esc(t.student.name) + '</b></div><div><span>Student ID:</span> <b>' + esc(t.student.code) + '</b></div>' +
      '<div><span>Program:</span> <b>' + (t.program ? esc(t.program) + ' (' + num(t.required) + ' hours)' : num(t.required) + ' hours') + '</b></div><div><span>Start date:</span> <b>' + d(t.student.start) + '</b></div>' +
      '<div><span>Status:</span> <b>' + esc(t.student.status) + (t.student.status_date ? ', ' + d(t.student.status_date) : '') + '</b></div>' + (t.student.level ? '<div><span>Current level:</span> <b>' + esc(t.student.level) + '</b></div>' : '') + '</div>' +
      '<div class="sec">SEMESTER RECORD</div>' +
      (t.rows.length ? '<table><thead><tr><th>Semester</th><th>Dates</th>' + (lvl ? '<th>Level</th>' : '') + '<th class="r">Hours<br>scheduled</th><th class="r">Hours<br>attended</th><th class="r">Absence<br>hours</th><th class="r">Final<br>grade</th><th>Result</th></tr></thead><tbody>' +
        t.rows.map(function (r) {
          return '<tr><td>' + esc(r.name) + '</td><td>' + range(r.start, r.end) + '</td>' + (lvl ? '<td>' + esc(r.level || '—') + '</td>' : '') + '<td class="r">' + num(r.scheduled, r.scheduled % 1 ? 1 : 0) + '</td><td class="r">' + num(r.attended, 1) +
            '</td><td class="r">' + num(r.absence, 1) + '</td><td class="r">' + (r.final == null ? '—' : num(r.final, 1) + '% ' + letter(r.final)) + '</td><td>' + esc(r.result || '—') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div style="color:#6B7385">No semesters on record yet.</div>') +
      '<div class="sec">PROGRAM TOTALS</div><div class="kv">' +
      '<div><span>Hours completed:</span> <b>' + num(Math.round(t.total * 100) / 100, 2) + ' of ' + num(t.required) + ' (' + pct + '%)</b></div><div><span>Overall average:</span> <b>' + (t.overall == null ? '—' : num(t.overall, 1) + '% (' + letter(t.overall) + ')') + '</b></div>' +
      '<div><span>Online hours credited:</span> <b>' + num(t.online, 1) + '</b></div><div><span>Required services completed:</span> <b>' + (t.services_pct == null ? '—' : t.services_pct + '%') + '</b></div>' +
      '<div><span>Hours before Vono Academy:</span> <b>' + num(t.before, 2) + '</b></div>' + (t.expected ? '<div><span>Expected completion:</span> <b>' + esc(t.expected) + '</b></div>' : '<div></div>') + '</div>' +
      (t.events.length ? '<div class="sec">LEAVE OF ABSENCE AND CLASS CHANGES</div><div>' + t.events.map(esc).join('<br>') + '</div>' : '') +
      (svc.length ? '<div class="sec">SERVICES</div><table><thead><tr><th>Service</th><th class="r">Done</th><th class="r">Req.</th><th style="width:22px"></th><th>Service</th><th class="r">Done</th><th class="r">Req.</th></tr></thead><tbody>' + svcRows + '</tbody></table>' : '') +
      '<div style="margin-top:18px;font-size:8pt;color:#6B7385;line-height:1.5"><div>Grading scale: A 90–100 · B 80–89 · C 70–79 · D 60–69 · F below 60 · Passing grade ' + t.pass + '% · Overall average is weighted by hours attended.' + (t.expected ? ' Expected completion is an estimate from the last 8 weeks’ attendance.' : '') + '</div>' +
      '<div>' + (t.official ? 'Issued by ' + esc(t.issuedBy) + ' on ' + d(t.issued) + ' from Vono Academy records.' : 'Unofficial copy printed by the student. For an official transcript, contact the school office.') + '</div></div>' +
      '</div></body></html>';
  }

  // Opens the transcript in a new tab, ready to print. Call from a click so the browser allows the tab.
  function open(t) {
    var w = window.open('', '_blank');
    if (!w) return false;
    w.document.open(); w.document.write(html(t)); w.document.close();
    return true;
  }

  window.VATranscript = { build: build, html: html, open: open, letter: letter };
})();
