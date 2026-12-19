/* Vono Academy: hours and absence math.
   Pure functions, no network. Used by every page and by the tests. */
(function (root) {
  'use strict';

  // ---------- Dates and time zones ----------

  function partsIn(date, tz) {
    var f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    var o = {};
    f.formatToParts(date).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour, mm: +o.minute, ss: +o.second };
  }

  function tzOffsetMs(date, tz) {
    var p = partsIn(date, tz);
    var asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // "YYYY-MM-DD" of an instant, in the school's time zone
  function localDate(date, tz) {
    var p = partsIn(date, tz);
    return p.y + '-' + pad(p.m) + '-' + pad(p.d);
  }

  // Minutes after midnight of an instant, in the school's time zone
  function localMinutes(date, tz) {
    var p = partsIn(date, tz);
    return p.hh * 60 + p.mm;
  }

  // The instant for a wall-clock date and time in the school's time zone
  function zoned(dateStr, timeStr, tz) {
    var a = dateStr.split('-').map(Number);
    var b = String(timeStr).split(':').map(Number);
    var guess = Date.UTC(a[0], a[1] - 1, a[2], b[0] || 0, b[1] || 0, b[2] || 0);
    var off = tzOffsetMs(new Date(guess), tz);
    var t = guess - off;
    var off2 = tzOffsetMs(new Date(t), tz);
    if (off2 !== off) t = guess - off2;
    return new Date(t);
  }

  function addDays(dateStr, n) {
    var a = dateStr.split('-').map(Number);
    var d = new Date(Date.UTC(a[0], a[1] - 1, a[2] + n));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  function dow(dateStr) {
    var a = dateStr.split('-').map(Number);
    return new Date(Date.UTC(a[0], a[1] - 1, a[2])).getUTCDay();
  }

  function timeToMin(t) {
    var b = String(t).split(':').map(Number);
    return b[0] * 60 + (b[1] || 0);
  }

  // ---------- Schedule ----------

  // Closed for a holiday or break (single days or date ranges)
  function isClosed(dateStr, school) {
    if ((school.closed_dates || []).indexOf(dateStr) !== -1) return true;
    return (school.breaks || []).some(function (b) { return b.start <= dateStr && dateStr <= (b.end || b.start); });
  }

  // A day the student was on leave, or after they left the school (no hours expected, no absences)
  function isPaused(dateStr, pauses) {
    return (pauses || []).some(function (p) { return p.start_date <= dateStr && (!p.end_date || dateStr <= p.end_date); });
  }

  // An in-person class day (students clock in)
  function isClassDay(dateStr, cls, school) {
    if (!cls) return false;
    if (isClosed(dateStr, school)) return false;
    return (cls.days || []).indexOf(dow(dateStr)) !== -1;
  }

  // Hours credited for an online day (0 if not an online day)
  function onlineHours(dateStr, cls, school) {
    if (!cls || !cls.online_days || isClosed(dateStr, school)) return 0;
    var h = Number(cls.online_days[String(dow(dateStr))]);
    return h > 0 ? h : 0;
  }

  // Minutes a student is expected to work on a class day (lunch excluded)
  function requiredMinutes(cls) {
    return Math.max(0, timeToMin(cls.end_time) - timeToMin(cls.start_time) - (cls.lunch_minutes || 0));
  }

  // ---------- One day of punches ----------

  function msToMin(ms) { return ms / 60000; }

  function punchEnd(p, now) { return p.out_at ? new Date(p.out_at) : now; }

  // Minutes worked in a day (all punches), lunch taken out when deducted automatically
  function dayWorked(dayPunches, cls, now) {
    var raw = 0;
    dayPunches.forEach(function (p) {
      raw += Math.max(0, msToMin(punchEnd(p, now) - new Date(p.in_at)));
    });
    if (cls && cls.lunch_mode === 'auto') {
      var windowMin = timeToMin(cls.end_time) - timeToMin(cls.start_time);
      if (raw > windowMin / 2) raw -= (cls.lunch_minutes || 0);
    }
    return Math.max(0, raw);
  }

  // Absence minutes for one scheduled day
  function dayAbsence(dateStr, dayPunches, cls, school, now) {
    var tz = school.timezone;
    var ws = zoned(dateStr, cls.start_time, tz).getTime();
    var we = zoned(dateStr, cls.end_time, tz).getTime();
    var grace = (school.grace_minutes || 0) * 60000;
    var sorted = dayPunches.slice().sort(function (a, b) { return new Date(a.in_at) - new Date(b.in_at); });
    var spans = [];
    var lateMin = 0;
    sorted.forEach(function (p, i) {
      var s = new Date(p.in_at).getTime();
      var e = punchEnd(p, now).getTime();
      if (i === 0 && s > ws) {
        if (s - ws <= grace) s = ws;
        else lateMin = Math.round(msToMin(s - ws));
      }
      s = Math.max(s, ws); e = Math.min(e, we);
      if (e > s) spans.push([s, e]);
    });
    spans.sort(function (a, b) { return a[0] - b[0]; });
    var covered = 0, curS = null, curE = null;
    spans.forEach(function (sp) {
      if (curE === null || sp[0] > curE) {
        if (curE !== null) covered += curE - curS;
        curS = sp[0]; curE = sp[1];
      } else if (sp[1] > curE) curE = sp[1];
    });
    if (curE !== null) covered += curE - curS;
    var lunchAllowed = cls.lunch_mode === 'clock' ? (cls.lunch_minutes || 0) : 0;
    var missing = Math.max(0, msToMin(we - ws - covered) - lunchAllowed);
    missing = Math.round(missing);
    var label = '';
    if (missing > 0) {
      if (!sorted.length) label = 'Absent';
      else if (lateMin > 0 && missing <= lateMin + 1) label = 'Late ' + lateMin + ' min';
      else if (lateMin > 0) label = 'Late ' + lateMin + ' min, partial day';
      else label = 'Partial day';
    }
    return { date: dateStr, missing: missing, label: label, lateMin: lateMin };
  }

  function groupByDay(punches, tz) {
    var by = {};
    punches.forEach(function (p) {
      var k = localDate(new Date(p.in_at), tz);
      (by[k] = by[k] || []).push(p);
    });
    return by;
  }

  // ---------- A student's whole picture ----------

  // punches: this student's punches covering at least the semester
  // workedMinutes: all-time total from the database (student_totals)
  // removals: this student's online-credit removals ({day, restored_at, ...})
  function studentSummary(student, cls, school, punches, workedMinutes, now, removals) {
    now = now || new Date();
    var tz = school.timezone;
    var today = localDate(now, tz);
    var byDay = groupByDay(punches, tz);
    var result = {
      totalHours: (Number(student.starting_hours) || 0) + (workedMinutes || 0) / 60,
      requiredHours: Number(school.required_hours) || 0,
      absenceMinutes: 0,
      absenceLimitMinutes: (Number(school.absence_limit_hours) || 0) * 60,
      absenceDays: [],
      expectedMinutes: 0,
      behindMinutes: 0,
      weekMinutes: 0,
      onlineMinutes: 0,
      onlineDays: [],
      clockedIn: null,
      level: null
    };

    var open = punches.filter(function (p) { return !p.out_at; })
      .sort(function (a, b) { return new Date(b.in_at) - new Date(a.in_at); })[0];
    if (open) result.clockedIn = open.in_at;

    // This week (Sunday to today)
    var weekStart = addDays(today, -dow(today));
    // The class the student was in on a given day (students can change class)
    var moves = (student.moves || []).slice().sort(function (x, y) { return x.effective_date < y.effective_date ? -1 : x.effective_date > y.effective_date ? 1 : 0; });
    var byId = student.classesById || {};
    function classOn(day) {
      if (!moves.length) return cls;
      var id = moves[0].from_class_id;
      moves.forEach(function (m) { if (m.effective_date <= day) id = m.to_class_id; });
      return id ? (byId[id] || (cls && cls.id === id ? cls : null)) : null;
    }
    Object.keys(byDay).forEach(function (d) {
      if (d >= weekStart && d <= today) result.weekMinutes += dayWorked(byDay[d], classOn(d), now);
    });

    if (!cls && !moves.length) return finish(result, school);

    var todayCls = classOn(today);
    var endedToday = todayCls ? localMinutes(now, tz) >= timeToMin(todayCls.end_time) : true;
    var lastDay = endedToday ? today : addDays(today, -1);
    var start = student.start_date;
    var pauses = student.pauses || [];

    // Expected work since the student started, for "behind schedule"
    for (var d = start; d && d <= lastDay; d = addDays(d, 1)) {
      var dc = classOn(d);
      if (dc && isClassDay(d, dc, school) && !isPaused(d, pauses)) result.expectedMinutes += requiredMinutes(dc);
    }

    // Online days: credited automatically from the day they arrive, up to the school's limit
    var removedBy = {};
    (removals || []).forEach(function (r) { if (!r.restored_at) removedBy[r.day] = r; });
    var capMin = school.online_hours_cap === null || school.online_hours_cap === undefined || school.online_hours_cap === ''
      ? Infinity : Number(school.online_hours_cap) * 60;
    for (var o = start; o && o <= today; o = addDays(o, 1)) {
      var oh = onlineHours(o, classOn(o), school);
      if (!oh || isPaused(o, pauses)) continue;
      result.expectedMinutes += oh * 60;
      // Clocking in on an online day replaces the online credit
      var od = { date: o, hours: oh, minutes: 0, removal: removedBy[o] || null, capped: false, clockedIn: !!(byDay[o] && byDay[o].length) };
      if (!od.removal && !od.clockedIn) {
        var room = Math.max(0, capMin - result.onlineMinutes);
        od.minutes = Math.min(oh * 60, room);
        od.capped = od.minutes < oh * 60;
        result.onlineMinutes += od.minutes;
        if (o >= weekStart) result.weekMinutes += od.minutes;
      }
      result.onlineDays.push(od);
    }
    result.onlineDays.reverse();
    result.onlineCapMinutes = capMin === Infinity ? null : capMin;
    result.totalHours += result.onlineMinutes / 60;
    result.behindMinutes = Math.round(result.expectedMinutes - (workedMinutes || 0) - result.onlineMinutes);

    // Absences within this semester
    var excuses = {};
    (student.excuses || []).forEach(function (x) { excuses[x.day] = x; });
    result.excusedMinutes = 0;
    var semStart = school.semester_start && school.semester_start > start ? school.semester_start : start;
    var semEnd = school.semester_end && school.semester_end < lastDay ? school.semester_end : lastDay;
    for (var e = semStart; e && e <= semEnd; e = addDays(e, 1)) {
      var ec = classOn(e);
      if (!ec || !isClassDay(e, ec, school) || isPaused(e, pauses)) continue;
      var a = dayAbsence(e, byDay[e] || [], ec, school, now);
      if (a.missing > 0) {
        var ex = excuses[e];
        if (ex) { a.excused = true; a.excuseNote = ex.note; a.counts = ex.counts !== false; }
        if (!ex || ex.counts !== false) result.absenceMinutes += a.missing;
        else result.excusedMinutes += a.missing;
        result.absenceDays.push(a);
      }
    }
    result.absenceDays.reverse();
    // Absence hours carried over from before tracking started (for example, from Discovery Pro)
    var carried = (Number(student.starting_absence_hours) || 0) * 60;
    if (carried && (!school.semester_start || start >= school.semester_start) && (!school.semester_end || start <= school.semester_end)) {
      result.absenceMinutes += carried;
      result.carriedAbsenceMinutes = carried;
    }
    return finish(result, school);
  }

  // ---------- Projected graduation date ----------
  // Walks forward through the student's class days (skipping breaks and closed days), adding the hours
  // they usually earn per class day, until they reach the hours to graduate.
  // rate: share of scheduled in-person minutes actually worked over the last 4 weeks (1 = perfect).
  function gradProjection(student, cls, school, punches, summary, now) {
    now = now || new Date();
    var req = (Number(school.required_hours) || 0) * 60;
    if (!cls || !req || !summary) return null;
    var tz = school.timezone, today = localDate(now, tz);
    var left = Math.max(0, req - summary.totalHours * 60);
    var perDay = requiredMinutes(cls);
    var hasOnline = cls.online_days && Object.keys(cls.online_days).some(function (k) { return Number(cls.online_days[k]) > 0; });
    if (!perDay && !hasOnline) return null;
    var pauses = student.pauses || [];
    var capLeft = summary.onlineCapMinutes == null ? Infinity : Math.max(0, summary.onlineCapMinutes - summary.onlineMinutes);

    // Attendance over the last 4 weeks of finished class days
    var endedToday = localMinutes(now, tz) >= timeToMin(cls.end_time);
    var last = endedToday ? today : addDays(today, -1);
    var first = addDays(last, -27);
    if (student.start_date > first) first = student.start_date;
    var byDay = groupByDay(punches || [], tz), exp = 0, got = 0;
    for (var d = first; d <= last; d = addDays(d, 1)) {
      if (!isClassDay(d, cls, school) || isPaused(d, pauses)) continue;
      exp += perDay;
      got += Math.min(perDay, dayWorked(byDay[d] || [], cls, now));
    }
    var rate = exp >= perDay * 3 ? Math.max(0.2, Math.min(1, got / exp)) : 1;

    function walk(from, need, r, cap) {
      if (need <= 0) return from;
      for (var i = 0, day = from; i < 3650; i++, day = addDays(day, 1)) {
        if (isPaused(day, pauses) && day <= today) continue;
        if (isClassDay(day, cls, school)) need -= perDay * r;
        var oh = onlineHours(day, cls, school) * 60;
        if (oh && cap > 0) { var take = Math.min(oh, cap); need -= take; cap -= take; }
        if (need <= 0.5) return day;
      }
      return null;
    }
    var startFrom = endedToday ? addDays(today, 1) : today;
    var projected = walk(startFrom, left, rate, capLeft);
    var perfect = walk(startFrom, left, 1, capLeft);
    var origCap = summary.onlineCapMinutes == null ? Infinity : summary.onlineCapMinutes;
    var original = walk(student.start_date, req - (Number(student.starting_hours) || 0) * 60, 1, origCap);
    var status = 'onpace', weeks = 0;
    if (!left) status = 'done';
    else if (projected && original) {
      var diff = Math.round((Date.parse(projected) - Date.parse(original)) / 86400000);
      if (diff > 7) { status = 'behind'; weeks = Math.max(1, Math.round(diff / 7)); }
      else if (diff < -7) { status = 'ahead'; weeks = Math.max(1, Math.round(-diff / 7)); }
    }
    return { date: projected, perfect: perfect, original: original, rate: rate, attendance: exp ? Math.min(1, got / exp) : null, leftMinutes: left, status: status, weeks: weeks,
      pct: Math.min(100, summary.totalHours * 60 / req * 100), perDay: perDay };
  }

  function finish(r, school) {
    r.level = warningLevel(r.absenceMinutes, r.absenceLimitMinutes, school);
    return r;
  }

  function warningLevel(used, limit, school) {
    if (!limit) return null;
    var f = used / limit;
    if (f >= (Number(school.warn_alert) || 0.9)) return 'alert';
    if (f >= (Number(school.warn_serious) || 0.75)) return 'serious';
    if (f >= (Number(school.warn_headsup) || 0.5)) return 'headsup';
    return null;
  }

  // ---------- Services ----------

  // types: active service types (sorted); done: {typeId: total}
  function servicesSummary(types, done) {
    done = done || {};
    var need = 0, got = 0, cats = [], byCat = {};
    types.forEach(function (t) {
      var d = Number(done[t.id] || 0), r = Number(t.required || 0);
      var item = { id: t.id, name: t.name, category: t.category || '', done: d, required: r, left: Math.max(0, r - d), complete: r > 0 && d >= r };
      if (r > 0) { need += r; got += Math.min(d, r); }
      if (!byCat[item.category]) { byCat[item.category] = { name: item.category, items: [] }; cats.push(byCat[item.category]); }
      byCat[item.category].items.push(item);
    });
    var all = [].concat.apply([], cats.map(function (c) { return c.items; }));
    var mostNeeded = all.filter(function (i) { return i.left > 0; })
      .sort(function (a, b) { return (b.left / b.required) - (a.left / a.required); }).slice(0, 3);
    return { categories: cats, items: all, pct: need ? Math.round(got / need * 100) : null, mostNeeded: mostNeeded };
  }

  // ---------- Formatting ----------

  function hrs(minutes, digits) {
    var h = (minutes || 0) / 60;
    var dgt = digits === undefined ? 1 : digits;
    var s = h.toFixed(dgt);
    if (dgt > 0 && /\.0+$/.test(s)) s = String(Math.round(h));
    return Number(s).toLocaleString('en-US', { maximumFractionDigits: dgt });
  }

  // Total hours, shown exactly to the hundredth: 1533.95 -> "1,533.95", 18.5 -> "18.50"
  function hx(hours) {
    var h = Math.round((Number(hours) || 0) * 100) / 100;
    return h.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtTime(date, tz) {
    return new Date(date).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  }

  function fmtDate(dateStr) {
    var a = dateStr.split('-').map(Number);
    return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toLocaleDateString('en-US',
      { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  }

  // "Nov 29" (no weekday)
  function fmtMD(dateStr) { var a = String(dateStr).split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }); }

  // Employee hours between two dates: days, weeks (Sunday to Saturday) and the total.
  // rule = { lunch_min, lunch_after } takes lunch off days longer than lunch_after hours.
  // An entry with no clock-out counts 0 and is flagged, except today's (still at work).
  // opts.shiftFor(date) gives that day's schedule {start, end} ('HH:MM') or null.
  // opts.setHours counts only time inside the scheduled hours. opts.grace = minutes before "late".
  function empHours(punches, tz, from, to, rule, now, opts) {
    now = now || new Date(); rule = rule || {}; opts = opts || {};
    var today = localDate(now, tz), lunchMin = Number(rule.lunch_min) || 0, after = (Number(rule.lunch_after) || 0) * 60;
    var grace = Number(opts.grace) || 0, sf = opts.shiftFor, setH = !!opts.setHours && !!sf;
    var byDay = {};
    (punches || []).forEach(function (p) {
      var d = localDate(new Date(p.in_at), tz);
      if (d < from || d > to) return;
      (byDay[d] = byDay[d] || []).push(p);
    });
    var dates = Object.keys(byDay);
    if (sf) for (var x = from; x <= to && x <= today; x = addDays(x, 1)) if (!byDay[x] && sf(x)) dates.push(x);
    var days = dates.sort().map(function (d) {
      var shift = sf ? sf(d) : null, flags = [];
      var ws = shift ? zoned(d, shift.start, tz) : null, we = shift ? zoned(d, shift.end, tz) : null;
      var ents = (byDay[d] || []).slice().sort(function (a, b) { return a.in_at < b.in_at ? -1 : 1; }).map(function (p) {
        var open = !p.out_at, working = open && d === today, inT = new Date(p.in_at), outT = p.out_at ? new Date(p.out_at) : (working ? now : null);
        var mins = outT ? Math.max(0, (outT - inT) / 60000) : 0, cin = null, cout = null, counted = mins;
        if (setH) {
          if (shift && outT) { var a = Math.max(inT, ws), b = Math.min(outT, we); counted = b > a ? (b - a) / 60000 : 0; if (b > a) { cin = new Date(a).toISOString(); cout = new Date(b).toISOString(); } }
          else counted = 0;
        }
        return { id: p.id, in_at: p.in_at, out_at: p.out_at, mins: mins, counted: counted, cin: cin, cout: cout, open: open, working: working, missing: open && !working, edits: p.edits || [] };
      });
      if (shift && ents.length) {
        var late = Math.round((new Date(ents[0].in_at) - ws) / 60000);
        if (late > grace) flags.push({ k: 'late', t: 'In ' + late + ' min late' });
        var last = ents[ents.length - 1];
        if (last.out_at) { var early = Math.round((we - new Date(last.out_at)) / 60000); if (early > grace) flags.push({ k: 'early', t: 'Left ' + early + ' min early' }); }
      }
      if (sf && !shift && ents.length) flags.push({ k: 'unsched', t: setH ? 'Not scheduled · 0 counted' : 'Not scheduled' });
      var noClock = shift && !ents.length && (d < today || now > we);
      if (shift && !ents.length) { if (noClock) flags.push({ k: 'noclock', t: 'Scheduled, no clock-in' }); else return null; }
      var mins = ents.reduce(function (a, e) { return a + e.counted; }, 0);
      var lunch = lunchMin && mins > after && !ents.some(function (e) { return e.working; }) ? Math.min(lunchMin, mins) : 0;
      return { date: d, shift: shift, entries: ents, mins: mins, lunch: lunch, net: mins - lunch, flags: flags, missing: ents.some(function (e) { return e.missing; }) };
    }).filter(Boolean);
    var weeks = [], wk = null, limit = Number(opts.limit) || 0;
    days.forEach(function (d) {
      var start = addDays(d.date, -dow(d.date));
      if (!wk || wk.start !== start) { wk = { start: start, net: 0, days: [] }; weeks.push(wk); }
      wk.net += d.net; wk.days.push(d);
    });
    weeks.forEach(function (w) { w.over = limit ? w.net > limit * 60 : w.net > 40 * 60; w.limit = limit || null; });
    return { days: days, weeks: weeks, total: days.reduce(function (a, d) { return a + d.net; }, 0), missing: days.filter(function (d) { return d.missing; }).length };
  }

  // A schedule lookup for one employee. sched = { patterns, changes, closed, timeoff }
  // Approved time off: a whole day makes it off; part of a day trims the shift (or leaves it, marked, if the time off is in the middle).
  function empShiftFor(sched, empId) {
    sched = sched || {};
    var pats = (sched.patterns || []).filter(function (p) { return p.employee_id === empId; }).sort(function (a, b) { return a.effective_from < b.effective_from ? -1 : 1; });
    var chg = {}; (sched.changes || []).forEach(function (c) { if (c.employee_id === empId) chg[c.day] = c; });
    var closed = {}; (sched.closed || []).forEach(function (d) { closed[d] = true; });
    var offs = (sched.timeoff || []).filter(function (t) { return t.employee_id === empId; });
    function offOn(d) { for (var i = 0; i < offs.length; i++) if (offs[i].first <= d && offs[i].last >= d) return offs[i]; return null; }
    function base(d) {
      var c = chg[d]; if (c) return c.working ? { start: c.start, end: c.end, changed: true, note: c.note } : null;
      var p = null; for (var i = 0; i < pats.length; i++) if (pats[i].effective_from <= d) p = pats[i];
      var v = p && p.days ? p.days[String(dow(d))] : null;
      return v ? { start: v[0], end: v[1] } : null;
    }
    function withOff(d, r) {
      var t = offOn(d); if (!t || !r) return r;
      if (!t.start) return null;
      var s0 = timeToMin(r.start), e0 = timeToMin(r.end), a = timeToMin(t.start), b = timeToMin(t.end);
      var out = { start: r.start, end: r.end, changed: r.changed, note: r.note, timeoff: t, partOff: true };
      if (a <= s0 && b >= e0) return null;
      if (a <= s0 && b > s0) out.start = t.end;
      else if (a < e0 && b >= e0) out.end = t.start;
      return out;
    }
    var f = function (d) {
      if (closed[d]) return null;
      return withOff(d, base(d));
    };
    f.info = function (d) {
      if (closed[d]) return { closed: true };
      var b = base(d), t = offOn(d), r = withOff(d, b);
      if (b && !r && t) return { off: true, timeoff: t, regular: b };
      if (r) return r;
      var c = chg[d]; if (c && !c.working) return { off: true, changed: true, note: c.note };
      return { off: true };
    };
    f.timeoffOn = offOn;
    f.regular = function (d) { var p = null; for (var i = 0; i < pats.length; i++) if (pats[i].effective_from <= d) p = pats[i]; return p; };
    return f;
  }

  var api = {
    partsIn: partsIn, localDate: localDate, localMinutes: localMinutes, zoned: zoned,
    addDays: addDays, dow: dow, timeToMin: timeToMin, isClassDay: isClassDay, isClosed: isClosed, onlineHours: onlineHours,
    requiredMinutes: requiredMinutes, dayWorked: dayWorked, dayAbsence: dayAbsence,
    groupByDay: groupByDay, studentSummary: studentSummary, gradProjection: gradProjection, isPaused: isPaused, servicesSummary: servicesSummary, warningLevel: warningLevel,
    hrs: hrs, hx: hx, fmtTime: fmtTime, fmtDate: fmtDate, empHours: empHours, empShiftFor: empShiftFor, fmtMD: fmtMD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VACalc = api;
})(this);
