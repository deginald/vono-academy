// Vono Academy: va-notify
// Check-ins and Attendance Reporting Notices on a schedule, and emailed PDF letters.
// Deploy in Supabase: Edge Functions -> Deploy a new function -> Via Editor, name it va-notify, paste this whole file.
// Secrets it uses: RESEND_API_KEY, EMAIL_FROM, CRON_SECRET (Supabase supplies the others).
// This file is generated from calc.js and logic.js. Edit those, then run build.py.
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as PDFLib from 'npm:pdf-lib@1.17.1';

// ---------- calc.js (the same hours math the app uses) ----------
const C = (function () { const module = { exports: {} };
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

  // A schedule lookup for one employee. sched = { patterns, changes, closed }
  function empShiftFor(sched, empId) {
    sched = sched || {};
    var pats = (sched.patterns || []).filter(function (p) { return p.employee_id === empId; }).sort(function (a, b) { return a.effective_from < b.effective_from ? -1 : 1; });
    var chg = {}; (sched.changes || []).forEach(function (c) { if (c.employee_id === empId) chg[c.day] = c; });
    var closed = {}; (sched.closed || []).forEach(function (d) { closed[d] = true; });
    var f = function (d) {
      if (closed[d]) return null;
      var c = chg[d]; if (c) return c.working ? { start: c.start, end: c.end, changed: true, note: c.note } : null;
      var p = null; for (var i = 0; i < pats.length; i++) if (pats[i].effective_from <= d) p = pats[i];
      var v = p && p.days ? p.days[String(dow(d))] : null;
      return v ? { start: v[0], end: v[1] } : null;
    };
    f.info = function (d) {
      if (closed[d]) return { closed: true };
      var c = chg[d]; if (c) return c.working ? { start: c.start, end: c.end, changed: true, note: c.note } : { off: true, changed: true, note: c.note };
      var r = f(d); return r || { off: true };
    };
    f.regular = function (d) { var p = null; for (var i = 0; i < pats.length; i++) if (pats[i].effective_from <= d) p = pats[i]; return p; };
    return f;
  }

  var api = {
    partsIn: partsIn, localDate: localDate, localMinutes: localMinutes, zoned: zoned,
    addDays: addDays, dow: dow, timeToMin: timeToMin, isClassDay: isClassDay, isClosed: isClosed, onlineHours: onlineHours,
    requiredMinutes: requiredMinutes, dayWorked: dayWorked, dayAbsence: dayAbsence,
    groupByDay: groupByDay, studentSummary: studentSummary, isPaused: isPaused, servicesSummary: servicesSummary, warningLevel: warningLevel,
    hrs: hrs, fmtTime: fmtTime, fmtDate: fmtDate, empHours: empHours, empShiftFor: empShiftFor, fmtMD: fmtMD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VACalc = api;
})(this);

return module.exports; })();

// ---------- logic.js ----------
const VANotify = (function () { const module = { exports: {} };
// Vono Academy: notices logic, shared by the va-notify server function and the tests.
// Needs: C (the hours math from calc.js) and PDFLib (pdf-lib).

var NOTICE_DEFAULTS = {
  categories: ['Attendance / tardiness', 'Dress code', 'Conduct', 'Cell phone', 'Sanitation / state board rules', 'Other'],
  reply_to: '',
  attendance_on: true,
  attendance_pct: 75,
  overlimit_on: true,
  checkin_on: true,
  checkin_minutes: 60,
  midterm_on: true,
  midterm_pct: 50,
  reportcard_on: true,
  reportcard_days: 14,
  rc_weights: [{ area: 'Participation', weight: 10 }, { area: 'Homework', weight: 20 }, { area: 'Quiz', weight: 30 }, { area: 'Test/Exams', weight: 40 }],
  rc_pass: 70,
  program: '',
  letterhead: { logo: '', name: '', line2: '', street: '', city: '', website: '', phone: '', signer_name: '', signer_title: '', program_name: '' },
  dismissal_text:
    'We regret to inform you that you are being **dismissed from the {program_name} Program** due to exceeding the maximum allowable absence limit. ' +
    'According to program policy, students who accumulate **{absence_limit} or more hours of missed instruction** are withdrawn from the program for failure to meet attendance requirements.\n\n' +
    'We understand that unforeseen circumstances may arise, and we encourage you to **reapply for the next available registration period**. ' +
    'Re-entry into the program is available on a **first-come, first-served basis** during the next open enrollment.\n\n' +
    'Please visit our official website at {website} to review upcoming registration dates, re-entry procedures, and additional program information.\n\n' +
    'We value your interest in this profession and hope that you will take advantage of the opportunity to complete your training in the future. ' +
    'If you have any questions or need guidance about re-enrollment, please contact the school office at **{phone}**.',
  attendance_notes: [
    '{program_name} requires consistent attendance to meet state board training requirements.',
    'Excessive absences may cause you to be dropped from the program.',
    'Students are responsible for obtaining and completing all missed work.'
  ]
};

function noticeSettings(school) {
  var s = (school && (school.notice_settings || school.settings)) || {};
  var out = {};
  Object.keys(NOTICE_DEFAULTS).forEach(function (k) { out[k] = s[k] === undefined || s[k] === null ? NOTICE_DEFAULTS[k] : s[k]; });
  out.letterhead = Object.assign({}, NOTICE_DEFAULTS.letterhead, s.letterhead || {});
  if (!out.letterhead.name) out.letterhead.name = (school && school.name) || '';
  if (!out.letterhead.program_name) out.letterhead.program_name = [out.letterhead.name, out.letterhead.line2].filter(Boolean).join(' ');
  return out;
}

// ---------- Deciding which automatic notices to make ----------

function classOnFor(student, cls, byId) {
  var moves = (student.moves || []).slice().sort(function (a, b) { return a.effective_date < b.effective_date ? -1 : 1; });
  return function (day) {
    if (!moves.length) return cls;
    var id = moves[0].from_class_id;
    moves.forEach(function (m) { if (m.effective_date <= day) id = m.to_class_id; });
    return id ? byId[id] || null : null;
  };
}

function fullName(s) { return s.first_name + ' ' + s.last_name; }

// snapshot: [{ school, classes, students }] from va_notify_snapshot(). Returns rows for va_notify_insert.
function decide(C, snapshot, now) {
  var rows = [];
  (snapshot || []).forEach(function (entry) {
    var school = entry.school, set = noticeSettings(school), tz = school.timezone;
    var byId = {};
    (entry.classes || []).forEach(function (c) { byId[c.id] = c; });
    var today = C.localDate(now, tz), mins = C.localMinutes(now, tz);
    (entry.students || []).forEach(function (st) {
      var cls = byId[st.class_id] || null;
      var keys = {};
      (st.keys || []).forEach(function (k) { keys[k] = true; });
      var student = Object.assign({}, st, { classesById: byId, starting_hours: 0 });
      var classOn = classOnFor(st, cls, byId);

      // "We missed you in class today": some time after class starts, no clock-in yet
      if (set.checkin_on && st.start_date <= today && !keys['checkin:' + today]) {
        var dc = classOn(today);
        if (dc && C.isClassDay(today, dc, school) && !C.isPaused(today, st.pauses) && !C.onlineHours(today, dc, school)) {
          var startM = C.timeToMin(dc.start_time), endM = C.timeToMin(dc.end_time);
          var inToday = (st.punches || []).some(function (p) { return C.localDate(new Date(p.in_at), tz) === today; });
          if (!inToday && mins >= startM + (Number(set.checkin_minutes) || 60) && mins < endM) {
            rows.push({ school_id: school.id, student_id: st.id, kind: 'checkin', title: 'We missed you in class today',
              must_ack: 'none', send_email: false, dedupe_key: 'checkin:' + today,
              data: { date: today, class_name: dc.name, message: 'We noticed you weren’t in class today. Is everything OK? If you’re running late or something came up, please let your instructor know.' } });
          }
        }
      }

      // Attendance Reporting Notice: once per semester, at the set % of allowed absence hours
      if (set.attendance_on) {
        var periodFrom = school.semester_start && school.semester_start > st.start_date ? school.semester_start : st.start_date;
        var key = 'attendance:' + (school.semester_start || st.start_date);
        if (!keys[key]) {
          var sum = C.studentSummary(student, cls, school, st.punches || [], 0, now, st.removals || []);
          var limit = sum.absenceLimitMinutes;
          if (limit > 0 && sum.absenceMinutes >= limit * (Number(set.attendance_pct) || 75) / 100) {
            rows.push({ school_id: school.id, student_id: st.id, kind: 'attendance', title: 'Attendance Reporting Notice',
              must_ack: 'sign', send_email: true, dedupe_key: key, data: attendanceData(sum, st, cls, school, periodFrom, today) });
          }
        }
      }
    });
  });
  return rows;
}

// "Late 12 min" -> "Late arrival (12 min)", "Partial day" -> "Left early / partial day"
function plainLabel(l) {
  if (!l) return '';
  var m = /^Late (\d+) min(, partial day)?$/.exec(l);
  if (m) return m[2] ? 'Late arrival (' + m[1] + ' min), partial day' : 'Late arrival (' + m[1] + ' min)';
  if (l === 'Partial day') return 'Left early / partial day';
  return l;
}

function attendanceData(sum, st, cls, school, periodFrom, today) {
  var days = sum.absenceDays.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  return {
    report_date: today,
    period_from: periodFrom,
    period_to: today,
    semester_name: school.semester_name || null,
    level: st.level || null,
    schedule: cls ? cls.schedule || null : null,
    days_missed: days.filter(function (a) { return a.label === 'Absent'; }).length,
    hours_missed: Math.round(sum.absenceMinutes / 6) / 10,
    limit_hours: Math.round(sum.absenceLimitMinutes / 6) / 10,
    carried_hours: sum.carriedAbsenceMinutes ? Math.round(sum.carriedAbsenceMinutes / 6) / 10 : 0,
    rows: days.map(function (a) {
      return { date: a.date, hours: Math.round(a.missing / 6) / 10, excused: !!a.excused, counts: a.counts !== false,
        notes: [plainLabel(a.label), a.excuseNote].filter(Boolean).join(' · ') };
    })
  };
}

// ---------- Text helpers ----------

function fmtLong(dateStr) {
  if (!dateStr) return '';
  var a = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
}
function fmtShort(dateStr) {
  var a = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a[0], a[1] - 1, a[2])).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
}
function fill(text, vals) {
  return String(text || '').replace(/\{(\w+)\}/g, function (m, k) { return vals[k] !== undefined && vals[k] !== null && vals[k] !== '' ? String(vals[k]) : m; });
}
function escHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

function letterVals(item) {
  var set = noticeSettings(item.school), lh = set.letterhead, n = item.notice;
  return {
    date: fmtLong(n.data && n.data.date || String(n.created_at).slice(0, 10)),
    student_name: item.student.first_name + ' ' + item.student.last_name,
    school_name: lh.name, program_name: lh.program_name,
    absence_limit: Number(item.school.absence_limit_hours) || '',
    website: lh.website, phone: lh.phone, signer_name: lh.signer_name, signer_title: lh.signer_title
  };
}

// ---------- PDFs ----------

async function buildPdf(PDFLib, item) {
  var doc = await PDFLib.PDFDocument.create();
  var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  var bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  var W = 612, H = 792, M = 72;   // US Letter, 1-inch margins
  var page = doc.addPage([W, H]), y = H - M;
  var ink = PDFLib.rgb(0.08, 0.13, 0.24), blue = PDFLib.rgb(0.12, 0.31, 0.4), grey = PDFLib.rgb(0.45, 0.48, 0.55);
  var set = noticeSettings(item.school), lh = set.letterhead, n = item.notice, d = n.data || {}, st = item.student;

  function safe(f, t) {
    t = String(t == null ? '' : t).replace(/ /g, ' ');
    var out = '';
    for (var i = 0; i < t.length; i++) { var ch = t[i]; try { f.encodeText(ch); out += ch; } catch (e) { out += '?'; } }
    return out;
  }
  function need(h) { if (y - h < M) { page = doc.addPage([W, H]); y = H - M; } }
  function text(t, o) {
    o = o || {}; var f = o.bold ? bold : font, size = o.size || 11;
    need(size + 4);
    t = safe(f, t);
    var x = o.center ? (W - f.widthOfTextAtSize(t, size)) / 2 : (o.x || M);
    page.drawText(t, { x: x, y: y - size, size: size, font: f, color: o.color || ink });
    y -= (o.lh || size * 1.35);
  }
  // A paragraph with **bold** parts, wrapped to the page width
  function para(t, o) {
    o = o || {}; var size = o.size || 11, lh = size * 1.45, x0 = o.x || M, maxW = (o.w || (W - 2 * M));
    var words = [];
    String(t).split('**').forEach(function (part, i) {
      part.split(/(\s+)/).forEach(function (w) { if (w) words.push({ w: w, b: i % 2 === 1 }); });
    });
    var line = [], lineW = 0;
    function flush() {
      need(lh);
      var x = x0;
      while (line.length && /^\s+$/.test(line[line.length - 1].w)) line.pop();
      line.forEach(function (p) {
        var f = p.b ? bold : font, s = safe(f, p.w);
        page.drawText(s, { x: x, y: y - size, size: size, font: f, color: o.color || ink });
        x += f.widthOfTextAtSize(s, size);
      });
      y -= lh; line = []; lineW = 0;
    }
    words.forEach(function (p) {
      var f = p.b ? bold : font, wdt = f.widthOfTextAtSize(safe(f, p.w), size);
      if (/^\s+$/.test(p.w)) { if (line.length) { line.push(p); lineW += wdt; } return; }
      if (lineW + wdt > maxW && line.length) flush();
      line.push(p); lineW += wdt;
    });
    if (line.length) flush();
    y -= (o.after === undefined ? size * 0.6 : o.after);
  }
  function rule(thick) { need(10); y -= 4; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: thick || 1, color: ink }); y -= 10; }
  function label(l, v) {
    need(16); var s = 11;
    var lt = safe(bold, l + ' ');
    page.drawText(lt, { x: M, y: y - s, size: s, font: bold, color: ink });
    page.drawText(safe(font, v || ''), { x: M + bold.widthOfTextAtSize(lt, s), y: y - s, size: s, font: font, color: ink });
    y -= s * 1.45;
  }
  function boxes(l, opts) {
    need(16); var s = 10.5, x = M;
    var lt = safe(bold, l + ' ');
    page.drawText(lt, { x: x, y: y - s, size: s, font: bold, color: ink }); x += bold.widthOfTextAtSize(lt, s);
    opts.forEach(function (o) {
      if (o.sep) { page.drawText(' - ', { x: x, y: y - s, size: s, font: font, color: ink }); x += font.widthOfTextAtSize(' - ', s); return; }
      page.drawRectangle({ x: x, y: y - s, width: 8, height: 8, borderColor: ink, borderWidth: 0.8 });
      if (o.on) {
        page.drawLine({ start: { x: x + 1.5, y: y - s + 4 }, end: { x: x + 3.5, y: y - s + 1.5 }, thickness: 1.2, color: ink });
        page.drawLine({ start: { x: x + 3.5, y: y - s + 1.5 }, end: { x: x + 7, y: y - s + 7 }, thickness: 1.2, color: ink });
      }
      x += 11;
      var t = safe(font, o.label) + '   ';
      page.drawText(t, { x: x, y: y - s, size: s, font: font, color: ink }); x += font.widthOfTextAtSize(t, s);
    });
    y -= s * 1.6;
  }
  function table(headers, rows, widths, align, compact) {
    var s = compact ? 9.5 : 10, rh = compact ? 15.5 : 18, x0 = M;
    align = align || [];
    function row(cells, isHead) {
      if (!isHead && y - rh < M) { page = doc.addPage([W, H]); y = H - M; row(headers, true); }
      need(rh);
      var x = x0;
      cells.forEach(function (c, i) {
        var f = isHead ? font : font, t = safe(f, c), wmax = widths[i] - 8;
        while (t.length > 1 && f.widthOfTextAtSize(t, s) > wmax) t = t.slice(0, -2) + '…';
        var tx = align[i] === 'right' ? x + widths[i] - 4 - f.widthOfTextAtSize(t, s) : x + 4;
        page.drawText(t, { x: tx, y: y - rh + (compact ? 4.5 : 5), size: s, font: isHead ? bold : font, color: ink });
        if (i > 0) page.drawLine({ start: { x: x, y: y }, end: { x: x, y: y - rh }, thickness: 0.6, color: grey });
        x += widths[i];
      });
      y -= rh;
      page.drawLine({ start: { x: x0, y: y }, end: { x: x0 + widths.reduce(function (a, b) { return a + b; }, 0), y: y }, thickness: 0.6, color: grey });
    }
    row(headers, true);
    if (!rows.length) row(['None', '', '', ''].slice(0, headers.length), false);
    rows.forEach(function (r) { row(r, false); });
    y -= 8;
  }
  async function logo(maxH) {
    if (!lh.logo || !/^data:image\/(jpeg|jpg|png);base64,/.test(lh.logo)) return;
    try {
      var b64 = lh.logo.split(',')[1];
      var bytes = typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64') : Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
      var img = /png/.test(lh.logo.slice(0, 30)) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      var hgt = maxH || 64, wdt = img.width * hgt / img.height;
      if (wdt > 260) { wdt = 260; hgt = img.height * wdt / img.width; }
      page.drawImage(img, { x: (W - wdt) / 2, y: y - hgt, width: wdt, height: hgt });
      y -= hgt + (maxH ? 10 : 18);
    } catch (e) { /* a bad logo never stops the letter */ }
  }
  function letterhead() {
    text(lh.name, { bold: true });
    if (lh.line2) text(lh.line2, { bold: true });
    if (lh.street) text(lh.street);
    if (lh.city) text(lh.city);
    if (lh.website) text(lh.website, { color: blue });
    y -= 6;
  }
  var name = st.first_name + ' ' + st.last_name;
  // A checkbox at (x, baseline y), ticked when on
  function cbox(x, by, on) {
    page.drawRectangle({ x: x, y: by, width: 8, height: 8, borderColor: ink, borderWidth: 0.8 });
    if (on) {
      page.drawLine({ start: { x: x + 1.5, y: by + 4 }, end: { x: x + 3.5, y: by + 1.5 }, thickness: 1.2, color: ink });
      page.drawLine({ start: { x: x + 3.5, y: by + 1.5 }, end: { x: x + 7, y: by + 7 }, thickness: 1.2, color: ink });
    }
  }
  // A list of checkboxes, one per line
  function checks(opts, s) {
    s = s || 10.5;
    opts.forEach(function (o) {
      need(s * 1.55); cbox(M + 2, y - s, o.on);
      var t = safe(o.on ? bold : font, o.label), x = M + 16, maxW = W - M - x;
      if ((o.on ? bold : font).widthOfTextAtSize(t, s) <= maxW) { page.drawText(t, { x: x, y: y - s, size: s, font: o.on ? bold : font, color: ink }); y -= s * 1.55; }
      else { var y0 = y; para(o.on ? '**' + o.label + '**' : o.label, { x: x, w: maxW, size: s, after: 2 }); if (y0 - y < s * 1.55) y = y0 - s * 1.55; }
    });
  }
  function section(t) { y -= 6; need(40); text(t, { bold: true, size: 12.5, color: blue, lh: 15 }); page.drawLine({ start: { x: M, y: y + 1 }, end: { x: W - M, y: y + 1 }, thickness: 0.8, color: blue }); y -= 8; }
  function comment(l, v) {
    text(l, { bold: true, size: 10.5, lh: 15 });
    if (v && String(v).trim()) para(String(v).trim(), { size: 10.5, after: 6 });
    else { for (var i = 0; i < 2; i++) { need(18); y -= 16; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 0.5, color: grey }); } y -= 8; }
  }
  // Label/value pairs in two columns
  function pairs(list) {
    var s = 10.5, colW = (W - 2 * M) / 2;
    for (var i = 0; i < list.length; i += 2) {
      need(s * 1.6);
      [list[i], list[i + 1]].forEach(function (pv, k) {
        if (!pv) return;
        var x = M + k * colW, lt = safe(font, pv[0] + ': ');
        page.drawText(lt, { x: x, y: y - s, size: s, font: font, color: grey });
        page.drawText(safe(bold, pv[1] == null || pv[1] === '' ? '\u2014' : String(pv[1])), { x: x + font.widthOfTextAtSize(lt, s), y: y - s, size: s, font: bold, color: ink });
      });
      y -= s * 1.6;
    }
  }

  if (n.kind === 'dismissal') {
    await logo();
    letterhead();
    var v = letterVals(item);
    label('Date:', v.date);
    y -= 14;
    para('Dear ' + name + ',');
    String(fill(set.dismissal_text, v)).split(/\n\s*\n/).forEach(function (p) { if (p.trim()) para(p.trim()); });
    y -= 4;
    para('Sincerely,', { after: 0 });
    para('**' + [lh.signer_name, lh.signer_title].filter(Boolean).join(' – ') + '**', { after: 0 });
    para(lh.program_name);
  } else if (n.kind === 'writeup') {
    await logo();
    letterhead();
    text('Student Write-Up', { size: 18, color: blue, lh: 28 });
    label('Student Name:', name);
    label('Student ID:', st.student_code);
    label('Date:', fmtLong(d.date || String(n.created_at).slice(0, 10)));
    label('Category:', d.category || '');
    label('From:', n.created_by_name || '');
    rule();
    text(n.title, { bold: true, size: 13, lh: 20 });
    text('What happened', { bold: true, color: blue });
    para(d.what || '');
    if (d.next) { text('Next step', { bold: true, color: blue }); para(d.next); }
    rule();
    para('This write-up was also delivered in the Vono Academy app, where the student confirms they have read it. Reading it does not mean the student agrees.', { size: 9.5, color: grey });
  } else if (n.kind === 'attendance') {
    var program = lh.program_name || lh.name;
    text(program, { size: 18, color: blue, lh: 24 });
    text('Attendance Reporting Notice', { size: 13, color: blue, lh: 22 });
    label('Student Name:', name);
    label('Student ID:', st.student_code);
    var levels = (item.school.levels || []).map(function (l) { return { label: l, on: l === (d.level || st.level) }; });
    if (!levels.length && set.program) levels = [{ label: set.program, on: true }];
    var sched = d.schedule || st.class_schedule;
    boxes('Program:', levels.concat(levels.length ? [{ sep: true }] : [], [{ label: 'Part-Time', on: sched === 'Part-Time' }, { label: 'Full-Time', on: sched === 'Full-Time' }]));
    y -= 6;
    label('Date of Report:', fmtLong(d.report_date));
    rule(1.5);
    text('Attendance Summary', { bold: true, size: 14, color: blue, lh: 20 });
    label('Total Days Missed:', String(d.days_missed));
    label('Total Hours Missed:', String(d.hours_missed) + (d.limit_hours ? ' of ' + d.limit_hours + ' allowed' : ''));
    label('Reporting Period:', 'From ' + fmtShort(d.period_from) + '  To ' + fmtShort(d.period_to));
    rule(0.6);
    text('Attendance Breakdown', { bold: true, size: 14, color: blue, lh: 20 });
    var rows = (d.rows || []).map(function (r) {
      return [fmtShort(r.date), Number(r.hours).toFixed(1), r.excused ? 'Excused' : 'Unexcused', r.notes + (r.excused && !r.counts ? ' (not counted)' : '')];
    });
    if (d.carried_hours) rows.unshift(['Before tracking', Number(d.carried_hours).toFixed(1), '', 'Carried over']);
    table(['Date Missed', 'Hours Missed', 'Excused/Unexcused', 'Notes'], rows, [110, 90, 110, 174]);
    rule(1.5);
    text('Important Notes', { bold: true, size: 14, color: blue, lh: 20 });
    (set.attendance_notes || []).forEach(function (t) { para('•  ' + fill(t, letterVals(item)), { after: 2 }); });
    rule(1.5);
    text('Student Acknowledgment', { bold: true, size: 14, color: blue, lh: 20 });
    para('I acknowledge that I have received this Attendance Reporting Notice and understand the information provided.');
    if (n.signed_at) {
      label('Student Signature:', 'Signed electronically: ' + n.signed_name);
      label('Date:', new Date(n.signed_at).toLocaleString('en-US', { timeZone: item.school.timezone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }));
    } else {
      label('Student Signature:', '______________________________   (or sign in the Vono Academy app)');
      label('Date:', '_______________');
    }
    rule(1.5);
    para('If you have questions about your attendance, please contact your instructor or the school office.', { size: 10 });
  } else if (n.kind === 'progress') {
    await logo(46);
    var top = y;
    letterhead();
    var after = y;
    // Title on the right of the letterhead
    var t1 = 'Progress Report', t2 = d.month || '';
    page.drawText(safe(font, t1), { x: W - M - font.widthOfTextAtSize(t1, 17), y: top - 17, size: 17, font: font, color: blue });
    page.drawText(safe(font, t2), { x: W - M - font.widthOfTextAtSize(safe(font, t2), 11), y: top - 34, size: 11, font: font, color: blue });
    y = after;
    rule(1.5);
    label('Student:', name + '     Student ID: ' + st.student_code);
    label('Class:', [st.class_name, st.level].filter(Boolean).join(' \u00b7 ') || '\u2014');
    label('Report date:', fmtLong(d.date));
    y -= 6;
    text('Summary', { bold: true, size: 14, color: blue, lh: 20 });
    var pct = d.required_hours ? Math.round(d.total_hours * 100 / d.required_hours) : 0;
    var sched = d.behind_minutes > 30 ? (Math.round(d.behind_minutes / 6) / 10) + ' hours behind' : d.behind_minutes < -30 ? (Math.round(-d.behind_minutes / 6) / 10) + ' hours ahead' : 'On schedule';
    table(['Item', 'Result'], [
      ['Total hours', d.total_hours + ' of ' + Number(d.required_hours).toLocaleString('en-US') + ' (' + pct + '%)'],
      ['Hours in ' + d.month, String(d.month_hours)],
      ['Schedule', sched],
      ['Absence hours' + (d.semester_name ? ' (' + d.semester_name + ')' : ''), d.absence_hours + (d.absence_limit ? ' of ' + d.absence_limit : '')],
      ['Services', d.services_pct === null || d.services_pct === undefined ? 'None required' : d.services_pct + '% of required']
    ], [228, 240], null, true);
    if ((d.services || []).length) {
      text('Services', { bold: true, size: 14, color: blue, lh: 20 });
      table(['Service', 'Done', 'Required', '%'], d.services.map(function (x) {
        return [x.name, String(x.done), String(x.required), (x.required ? Math.min(100, Math.round(x.done * 100 / x.required)) : 0) + '%'];
      }), [258, 70, 70, 70], ['left', 'right', 'right', 'right'], true);
    }
    y -= 6;
    para('Questions about your progress? Talk with your instructor.', { size: 9.5, color: grey });
  } else if (n.kind === 'midterm') {
    await logo(46);
    var mtop = y;
    letterhead();
    var mafter = y;
    var mt1 = 'MID-TERM PROGRESS REPORT';
    page.drawText(mt1, { x: W - M - bold.widthOfTextAtSize(mt1, 14), y: mtop - 15, size: 14, font: bold, color: blue });
    if (d.label) page.drawText(safe(font, d.label), { x: W - M - font.widthOfTextAtSize(safe(font, d.label), 11), y: mtop - 31, size: 11, font: font, color: blue });
    y = Math.min(mafter, mtop - 40);
    rule(1.5);
    pairs([['Student Name', name], ['Student ID', st.student_code], ['Course/Level', d.course_level], ['Report Date', fmtShort(d.report_date)], ['Course Start Date', fmtShort(d.start)], ['Course End Date', d.end ? fmtShort(d.end) : '']]);

    section('ATTENDANCE PROGRESS');
    pairs([['Scheduled Semester Hours', d.scheduled_hours], ['Hours attended this semester', d.attended_hours], ['Hours Missed', d.missed_hours]]);
    need(70);
    text('Current Attendance Status:', { bold: true, size: 10.5, lh: 15 });
    checks(['Satisfactory', 'Needs Improvement', 'At Risk'].map(function (o) { return { label: o, on: d.attendance_status === o }; }));
    comment('Attendance Comments:', d.attendance_comments);

    section('ACADEMIC / THEORY PROGRESS');
    var gw = [196, 84, 188], gs = 10.5, grh = 19;
    function grow(cells, head) {
      need(grh); var x = M;
      cells.forEach(function (c, i) {
        if (i === 2 && !head) {
          cbox(x + 4, y - 13, c === 'Satisfactory'); page.drawText('Satisfactory', { x: x + 16, y: y - 13, size: gs, font: c === 'Satisfactory' ? bold : font, color: ink });
          cbox(x + 92, y - 13, c === 'Needs Improvement'); page.drawText('Needs Improvement', { x: x + 104, y: y - 13, size: gs, font: c === 'Needs Improvement' ? bold : font, color: ink });
        } else page.drawText(safe(head ? bold : font, c), { x: x + 4, y: y - 13, size: gs, font: head || (i === 1 && c) ? bold : font, color: ink });
        x += gw[i];
      });
      y -= grh; page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.5, color: grey });
    }
    grow(['Area', 'Current Grade', 'Status'], true);
    (d.grades || []).forEach(function (g) { grow([g.area, g.grade === '' || g.grade == null ? '_____%' : g.grade + '%', g.status], false); });
    y -= 6;
    comment('Academic Comments:', d.academic_comments);

    section('CLINIC / SERVICE PROGRESS');
    pairs([['Services Completed', d.services_completed], ['Average Services Per Lab Day', d.avg_per_lab_day]]);
    need(88);
    text('Current Service Pace:', { bold: true, size: 10.5, lh: 15 });
    checks(['Ahead of Pace', 'On Pace', 'Slightly Behind Pace', 'Significantly Behind Pace'].map(function (o) { return { label: o, on: d.pace === o }; }));
    comment('Areas Needing Additional Practice:', d.practice_areas);

    section('PROFESSIONALISM & WORKPLACE READINESS');
    var pw = [228, 80, 80, 80], prh = 18;
    function prow(cells, head) {
      if (!head && y - prh < M) { page = doc.addPage([W, H]); y = H - M; prow(['Area', 'Excellent', 'Satisfactory', 'Needs Improvement'], true); }
      need(prh); var x = M;
      cells.forEach(function (c, i) {
        if (i === 0 || head) { var f = head ? bold : font, t = safe(f, c), sz = head && i === 3 ? 9 : 10.5;
          page.drawText(t, { x: i === 0 ? x + 4 : x + (pw[i] - f.widthOfTextAtSize(t, sz)) / 2, y: y - 12.5, size: sz, font: f, color: ink }); }
        else cbox(x + pw[i] / 2 - 4, y - 12.5, c);
        x += pw[i];
      });
      y -= prh; page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.5, color: grey });
    }
    prow(['Area', 'Excellent', 'Satisfactory', 'Needs Improvement'], true);
    (d.prof || []).forEach(function (r) { prow([r.area, r.rating === 'Excellent', r.rating === 'Satisfactory', r.rating === 'Needs Improvement'], false); });

    section('OVERALL MID-TERM STATUS');
    checks([
      ['Excellent Progress', 'Excellent Progress – Student is exceeding course expectations.'],
      ['Satisfactory Progress', 'Satisfactory Progress – Student is currently meeting course expectations.'],
      ['Needs Improvement', 'Needs Improvement – Specific areas require improvement to maintain satisfactory progress.'],
      ['At Risk', 'At Risk – Immediate improvement is needed in attendance, academics, practical performance, and/or professionalism.']
    ].map(function (o) { return { label: o[1], on: d.overall === o[0] }; }));

    section('INSTRUCTOR FOLLOW-UP');
    checks(['No Follow-Up Required', 'Follow-Up Conference Recommended', 'Attendance Improvement Plan Required', 'Academic Improvement Plan Required',
      'Practical Skills Improvement Plan Required', 'Professionalism Improvement Plan Required'].map(function (o) { return { label: o, on: (d.followups || []).indexOf(o) >= 0 }; }));
    pairs([['Follow-Up Date', d.followup_date ? fmtShort(d.followup_date) : '______________'], ['Instructor', d.instructor || n.created_by_name || '']]);
    if (n.read_at) { y -= 4; para('Read by the student in the Vono Academy app on ' + new Date(n.read_at).toLocaleDateString('en-US', { timeZone: item.school.timezone, month: 'short', day: 'numeric', year: 'numeric' }) + '.', { size: 9.5, color: grey }); }
  } else if (n.kind === 'reportcard') {
    await logo(46);
    var rtop = y;
    letterhead();
    var rafter = y;
    var rt1 = 'END OF COURSE REPORT CARD';
    page.drawText(rt1, { x: W - M - bold.widthOfTextAtSize(rt1, 14), y: rtop - 15, size: 14, font: bold, color: blue });
    if (d.label) page.drawText(safe(font, d.label), { x: W - M - font.widthOfTextAtSize(safe(font, d.label), 11), y: rtop - 31, size: 11, font: font, color: blue });
    y = Math.min(rafter, rtop - 40);
    rule(1.5);
    pairs([['Student', name], ['Student ID', st.student_code], ['Course/Level', d.course_level], ['Course dates', fmtShort(d.start) + (d.end ? ' – ' + fmtShort(d.end) : '')],
      ['Instructor', d.instructor || n.created_by_name || ''], ['Report date', fmtShort(d.report_date)]]);
    // Three result boxes
    y -= 6; need(52);
    var bw = (W - 2 * M - 20) / 3, by = y;
    [['FINAL COURSE GRADE', d.final == null || d.final === '' ? '—' : d.final + '% · ' + (d.letter || '')], ['RESULT', String(d.result || '—').toUpperCase()], ['NEXT LEVEL', d.move_up && d.next_level ? d.next_level : (d.level_now || '—') + (d.move_up ? '' : ' (stays)')]].forEach(function (b, i) {
      var x = M + i * (bw + 10);
      page.drawRectangle({ x: x, y: by - 46, width: bw, height: 46, borderColor: blue, borderWidth: 1.3 });
      var k = safe(font, b[0]), v = safe(bold, b[1]), vs = 15;
      while (vs > 9 && bold.widthOfTextAtSize(v, vs) > bw - 10) vs -= 0.5;
      page.drawText(k, { x: x + (bw - font.widthOfTextAtSize(k, 8)) / 2, y: by - 14, size: 8, font: font, color: grey });
      page.drawText(v, { x: x + (bw - bold.widthOfTextAtSize(v, vs)) / 2, y: by - 34, size: vs, font: bold, color: blue });
    });
    y = by - 52;

    section('ACADEMIC / THEORY');
    table(['Area', 'Weight', 'Mid-term', 'Final'], (d.grades || []).map(function (g) {
      return [g.area, g.weight + '%', g.mid === '' || g.mid == null ? '—' : g.mid + '%', g.grade === '' || g.grade == null ? '—' : g.grade + '%'];
    }).concat([['Final course grade', '100%', d.mid_final == null ? '—' : d.mid_final + '%', d.final == null || d.final === '' ? '—' : d.final + '% (' + (d.letter || '') + ')']]),
      [228, 70, 85, 85], ['left', 'right', 'right', 'right'], true);

    section('ATTENDANCE');
    pairs([['Scheduled hours', d.scheduled_hours], ['Hours attended', d.attended_hours + (d.attended_pct != null ? ' (' + d.attended_pct + '%)' : '')],
      ['Hours missed', d.missed_hours + (d.absence_limit ? ' of ' + d.absence_limit + ' allowed' : '')], ['Total program hours', d.total_hours + ' of ' + Number(d.required_hours || 0).toLocaleString('en-US')]]);

    section('PROFESSIONALISM');
    var rpw = [228, 80, 80, 80], rprh = 17;
    function rprow(cells, head) {
      need(rprh); var x = M;
      cells.forEach(function (c, i) {
        if (i === 0 || head) { var f = head ? bold : font, t = safe(f, c), sz = head && i === 3 ? 9 : 10;
          page.drawText(t, { x: i === 0 ? x + 4 : x + (rpw[i] - f.widthOfTextAtSize(t, sz)) / 2, y: y - 12, size: sz, font: f, color: ink }); }
        else cbox(x + rpw[i] / 2 - 4, y - 12, c);
        x += rpw[i];
      });
      y -= rprh; page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.5, color: grey });
    }
    rprow(['Area', 'Excellent', 'Satisfactory', 'Needs Improvement'], true);
    (d.prof || []).forEach(function (r) { rprow([r.area, r.rating === 'Excellent', r.rating === 'Satisfactory', r.rating === 'Needs Improvement'], false); });

    section('INSTRUCTOR COMMENTS');
    para(d.comments && String(d.comments).trim() ? String(d.comments).trim() : 'None.', { size: 10.5 });
    y -= 4;
    var sc2 = (item.school.settings || {});
    para('Grading scale: A 90–100 · B 80–89 · C 70–79 · D 60–69 · F below 60 · Passing grade ' + (d.pass_pct || sc2.rc_pass || 70) + '%', { size: 8.5, color: grey, after: 2 });
    if (n.read_at) para('Read by the student in the Vono Academy app on ' + new Date(n.read_at).toLocaleDateString('en-US', { timeZone: item.school.timezone, month: 'short', day: 'numeric', year: 'numeric' }) + '.', { size: 8.5, color: grey });
  } else {
    text(n.title, { bold: true, size: 16 });
    para(d.message || '');
  }
  return await doc.save();
}

// ---------- Emails ----------

function buildEmail(item) {
  var n = item.notice, st = item.student, set = noticeSettings(item.school);
  var school = set.letterhead.program_name || item.school.name;
  var hi = 'Hi ' + escHtml(st.first_name) + ',';
  var foot = '<p style="color:#5B6477;font-size:13px">' + escHtml(school) + '</p>';
  var p = function (t) { return '<p>' + t + '</p>'; };
  if (n.kind === 'dismissal') {
    return { subject: 'Important: your enrollment at ' + school, filename: 'Dismissal letter.pdf',
      html: p(hi) + p('Please see the attached letter from ' + escHtml(school) + '.') + p('If you have questions, reply to this email or contact the school office.') + foot };
  }
  if (n.kind === 'writeup') {
    return { subject: 'Write-up: ' + n.title, filename: 'Write-up.pdf',
      html: p(hi) + p('You have received a write-up from ' + escHtml(n.created_by_name || 'your instructor') + ': <b>' + escHtml(n.title) + '</b>. The full write-up is attached.') +
        p('Please open the Vono Academy app and tap <b>I’ve read this</b>.') + foot };
  }
  if (n.kind === 'attendance') {
    var d = n.data || {};
    return { subject: 'Attendance Reporting Notice: ' + d.hours_missed + ' of ' + d.limit_hours + ' absence hours used', filename: 'Attendance Reporting Notice.pdf',
      html: p(hi) + p('You’ve missed <b>' + d.hours_missed + ' of the ' + d.limit_hours + '</b> absence hours allowed' + (d.semester_name ? ' this semester (' + escHtml(d.semester_name) + ')' : '') + '. Your Attendance Reporting Notice is attached.') +
        p('Please open the Vono Academy app to read and sign it. If something is keeping you from class, talk with your instructor or the director.') + foot };
  }
  if (n.kind === 'progress') {
    var pd = n.data || {};
    return { subject: 'Your progress report: ' + (pd.month || ''), filename: 'Progress report ' + (pd.month || '') + '.pdf',
      html: p(hi) + p('Your progress report for <b>' + escHtml(pd.month || '') + '</b> is attached.') +
        p('<b>Total hours:</b> ' + pd.total_hours + ' of ' + Number(pd.required_hours).toLocaleString('en-US') + '<br><b>Hours this month:</b> ' + pd.month_hours +
          '<br><b>Absence hours:</b> ' + pd.absence_hours + (pd.absence_limit ? ' of ' + pd.absence_limit : '') +
          (pd.services_pct === null || pd.services_pct === undefined ? '' : '<br><b>Services:</b> ' + pd.services_pct + '% of required')) +
        p('You can also see it anytime in the Vono Academy app.') + foot };
  }
  if (n.kind === 'reportcard') {
    var rd = n.data || {};
    return { subject: 'Your report card' + (rd.label ? ': ' + rd.label : ''), filename: 'Report card' + (rd.label ? ' ' + rd.label : '') + '.pdf',
      html: p(hi) + p('Your end of course report card' + (rd.label ? ' for <b>' + escHtml(rd.label) + '</b>' : '') + ' is attached.') +
        p('<b>Final course grade:</b> ' + (rd.final == null || rd.final === '' ? '—' : rd.final + '% (' + escHtml(rd.letter || '') + ')') + '<br><b>Result:</b> ' + escHtml(rd.result || '—') +
          (rd.move_up && rd.next_level ? '<br><b>Next level:</b> ' + escHtml(rd.next_level) : '')) +
        p('Please open the Vono Academy app and tap <b>I’ve read this</b>.') + foot };
  }
  if (n.kind === 'midterm') {
    var md = n.data || {};
    return { subject: 'Your mid-term progress report' + (md.label ? ': ' + md.label : ''), filename: 'Mid-term progress report' + (md.label ? ' ' + md.label : '') + '.pdf',
      html: p(hi) + p('Your mid-term progress report' + (md.label ? ' for <b>' + escHtml(md.label) + '</b>' : '') + ' from ' + escHtml(md.instructor || n.created_by_name || 'your instructor') + ' is attached.') +
        p('<b>Overall status:</b> ' + escHtml(md.overall || '—') + '<br><b>Attendance:</b> ' + escHtml(md.attendance_status || '—') + '<br><b>Service pace:</b> ' + escHtml(md.pace || '—') +
          ((md.followups || []).filter(function (f) { return f !== 'No Follow-Up Required'; }).length ? '<br><b>Follow-up:</b> ' + escHtml(md.followups.filter(function (f) { return f !== 'No Follow-Up Required'; }).join(', ')) + (md.followup_date ? ' (' + fmtShort(md.followup_date) + ')' : '') : '')) +
        p('Please open the Vono Academy app and tap <b>I’ve read this</b>.') + foot };
  }
  return { subject: n.title, html: p(hi) + p(escHtml((n.data || {}).message || n.title)) + foot };
}

function b64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  var s = '', chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

async function emailOne(deps, item) {
  var n = item.notice, st = item.student, set = noticeSettings(item.school);
  if (!st.email) { await deps.admin.rpc('va_notify_mark', { p_notice: n.id, p_ok: false, p_error: 'No email on file' }); return { id: n.id, ok: false, error: 'No email on file' }; }
  var e = buildEmail(item);
  var pdf = n.kind === 'checkin' ? null : await buildPdf(deps.PDFLib, item);
  var addr = (deps.env.EMAIL_FROM || 'Vono Academy <notices@vonoacademy.com>').match(/<([^>]+)>/);
  var from = (set.letterhead.name || item.school.name) + ' via Vono Academy <' + (addr ? addr[1] : deps.env.EMAIL_FROM) + '>';
  var payload = { from: from, to: [st.email], subject: e.subject, html: e.html };
  if (set.reply_to) payload.reply_to = set.reply_to;
  if (pdf) payload.attachments = [{ filename: e.filename, content: b64(pdf) }];
  var r;
  try { r = await deps.sendEmail(payload); } catch (x) { r = { ok: false, error: String(x && x.message || x) }; }
  await deps.admin.rpc('va_notify_mark', { p_notice: n.id, p_ok: !!r.ok, p_error: r.ok ? null : r.error });
  return { id: n.id, ok: !!r.ok, error: r.error };
}

// ---------- The request handler ----------


// ---------- State forms ----------
// mapping = { labels: {key: label}, fields: [ {page, x, y, value|text, size, maxWidth, align, equals, mark} or {pdf_field, value} ],
//             rows: { page, y, step, count, cols: [ {x, value, size, maxWidth, align} ] } }
// Values are a flat object ({"student.name": "..."}) plus rows: [ {n, name, first, last, id, month_hours, total_hours}, ... ].
function sampleVals() {
  var v = { 'school.name': 'Sample Academy', 'school.program': 'Cosmetology', 'school.street': '100 Main Street', 'school.city_state_zip': 'Wilmington, NC 28401', 'school.phone': '(910) 555-0100',
    'school.license': 'BS-0000', 'school.director': 'Pat Director', 'student.name': 'Jordan Sample', 'student.first': 'Jordan', 'student.last': 'Sample', 'student.id': '1234',
    'student.start_date': '01/12/2026', 'student.level': '', 'student.class': 'Day Class', 'student.status': 'Enrolled', 'student.status_date': '', 'student.total_hours': '1,104.5',
    'student.hours_before': '0.0', 'student.absence_hours': '21.5', 'student.services_pct': '68%', 'student.graduation_date': '', 'student.birth_date': '',
    'month.label': 'November 2026', 'month.start': '11/01/2026', 'month.end': '11/30/2026', 'today': '12/01/2026', 'prepared_by': 'Pat Director', rows: [] };
  var names = ['Brooks, Aaliyah', 'Carter, Jaylen', 'Coleman, Tyrese', 'Howard, Destiny', 'Johnson, Marcus', 'Lewis, Kiara', 'Mitchell, Andre', 'Price, Imani', 'Reed, Marcus', 'Scott, Brianna',
    'Adams, Chris', 'Baker, Dana', 'Cruz, Eli', 'Diaz, Fran', 'Evans, Gabe', 'Fox, Hana', 'Gray, Ian', 'Hill, Jo', 'Ivy, Kai', 'Jones, Lee', 'King, Max', 'Lane, Nia'];
  names.forEach(function (nm, i) { v.rows.push({ n: String(i + 1), name: nm, last: nm.split(', ')[0], first: nm.split(', ')[1], id: String(2001 + i), month_hours: (120 + i * 1.5).toFixed(1), total_hours: (400 + i * 37.5).toFixed(1) }); });
  return v;
}
async function fillForm(PDFLib, srcB64, mapping, vals) {
  var bytes = typeof Buffer !== 'undefined' ? Buffer.from(srcB64, 'base64') : Uint8Array.from(atob(srcB64), function (c) { return c.charCodeAt(0); });
  var doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  var black = PDFLib.rgb(0, 0, 0);
  function clean(s) {
    s = String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');
    var out = ''; for (var i = 0; i < s.length; i++) { try { font.encodeText(s[i]); out += s[i]; } catch (e) { out += '?'; } }
    return out;
  }
  function get(key, row) {
    if (key == null) return '';
    if (row && /^row\./.test(key)) return row[key.slice(4)] == null ? '' : row[key.slice(4)];
    return vals[key] == null ? '' : vals[key];
  }
  function draw(page, f, row) {
    var t = f.text != null ? f.text : get(f.value, row);
    if (f.equals != null) t = String(t).toLowerCase() === String(f.equals).toLowerCase() ? (f.mark || 'X') : '';
    t = clean(t); if (!t) return;
    var size = Number(f.size) || 10;
    if (f.maxWidth) while (size > 5 && font.widthOfTextAtSize(t, size) > f.maxWidth) size -= 0.25;
    var w = font.widthOfTextAtSize(t, size), x = Number(f.x);
    if (f.align === 'right') x -= w; else if (f.align === 'center') x -= w / 2;
    page.drawText(t, { x: x, y: Number(f.y), size: size, font: font, color: black });
  }
  var fields = mapping.fields || [], rows = mapping.rows, nTpl = doc.getPageCount();
  var all = vals.rows || [], per = rows ? Math.max(1, Number(rows.count) || 1) : 0;
  var copies = rows && all.length > per ? Math.ceil(all.length / per) : 1;
  if (copies > 1) {
    var tpl = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    for (var c = 1; c < copies; c++) {
      var pages = await doc.copyPages(tpl, tpl.getPageIndices());
      pages.forEach(function (pg) { doc.addPage(pg); });
    }
  }
  // Fillable PDF fields (first copy only)
  var form = null;
  fields.filter(function (f) { return f.pdf_field; }).forEach(function (f) {
    try {
      form = form || doc.getForm();
      var fld = form.getField(f.pdf_field), val = f.text != null ? f.text : get(f.value);
      if (fld.constructor.name === 'PDFCheckBox' || typeof fld.check === 'function') { var on = f.equals != null ? String(val).toLowerCase() === String(f.equals).toLowerCase() : !!val; if (on) fld.check(); else fld.uncheck(); }
      else if (typeof fld.setText === 'function') fld.setText(clean(val));
      else if (typeof fld.select === 'function') fld.select(String(val));
    } catch (e) { /* field name not in this PDF */ }
  });
  for (var k = 0; k < copies; k++) {
    var off = k * nTpl;
    fields.filter(function (f) { return !f.pdf_field; }).forEach(function (f) {
      var pg = doc.getPage(off + (Number(f.page) || 1) - 1); if (pg) draw(pg, f, null);
    });
    if (rows) {
      var rp = doc.getPage(off + (Number(rows.page) || 1) - 1);
      all.slice(k * per, (k + 1) * per).forEach(function (r, i) {
        (rows.cols || []).forEach(function (col) { draw(rp, Object.assign({}, col, { y: Number(rows.y) - i * Number(rows.step) }), r); });
      });
    }
  }
  return await doc.save();
}


// ---------- Employee hours PDF ----------
async function empHoursPdf(PDFLib, C, d, now) {
  var doc = await PDFLib.PDFDocument.create();
  var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  var W = 612, H = 792, M = 54, page = doc.addPage([W, H]), y = H - M;
  var ink = PDFLib.rgb(0.08, 0.13, 0.24), blue = PDFLib.rgb(0.12, 0.31, 0.4), grey = PDFLib.rgb(0.42, 0.45, 0.52), line = PDFLib.rgb(0.85, 0.87, 0.9), band = PDFLib.rgb(0.96, 0.965, 0.975);
  var set = noticeSettings(d.school), lh = set.letterhead, tz = d.school.timezone, e = d.employee;
  var em = (d.school.notice_settings || {}).emp || {}, rule = { lunch_min: Number(em.lunch_min) || 0, lunch_after: em.lunch_after == null ? 6 : Number(em.lunch_after) };
  function safe(f, t) { t = String(t == null ? '' : t); var o = ''; for (var i = 0; i < t.length; i++) { try { f.encodeText(t[i]); o += t[i]; } catch (x) { o += t[i] === '−' ? '-' : t[i] === '–' ? '-' : '?'; } } return o; }
  function tx(t, x, o) { o = o || {}; var f = o.bold ? bold : font, sz = o.size || 9.5, s2 = safe(f, t); var w = f.widthOfTextAtSize(s2, sz);
    if (o.maxW) while (w > o.maxW && s2.length > 3) { s2 = s2.slice(0, -2) + '…'; s2 = safe(f, s2); w = f.widthOfTextAtSize(s2, sz); }
    page.drawText(s2, { x: o.right ? x - w : o.center ? x - w / 2 : x, y: y - sz, size: sz, font: f, color: o.color || ink }); }
  function h2(m) { return (Math.round(m / 60 * 100) / 100).toFixed(2); }
  var sch = d.schedule || {}, hasS = (sch.patterns || []).some(function (p) { return p.employee_id === e.id; }) || (sch.changes || []).some(function (c) { return c.employee_id === e.id; });
  var setH = !!e.set_hours && hasS;
  var res = C.empHours(d.punches || [], tz, d.from, d.to, rule, now || new Date(), { shiftFor: hasS ? C.empShiftFor(sch, e.id) : null, setHours: e.set_hours, grace: sch.grace, limit: e.week_limit });
  // Letterhead
  tx(lh.name || d.school.name, W / 2, { bold: true, size: 14, center: true }); y -= 18;
  [lh.line2, lh.street, lh.city, [lh.phone, lh.website].filter(Boolean).join(' · ')].filter(Boolean).forEach(function (l) { tx(l, W / 2, { size: 9.5, center: true, color: grey }); y -= 13; });
  y -= 4; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 1.5, color: ink }); y -= 18;
  tx('Employee Hours', M, { bold: true, size: 16, color: blue }); y -= 26;
  tx('Employee: ', M, { size: 10.5 }); tx(e.name, M + 60, { bold: true, size: 10.5 }); tx('Employee ID: ', W / 2, { size: 10.5 }); tx(e.employee_code, W / 2 + 70, { bold: true, size: 10.5 }); y -= 16;
  tx('Dates: ', M, { size: 10.5 }); tx(C.fmtMD(d.from) + ' - ' + C.fmtMD(d.to) + ', ' + d.to.slice(0, 4), M + 60, { bold: true, size: 10.5 }); tx('Total hours: ', W / 2, { size: 10.5 }); tx(h2(res.total), W / 2 + 70, { bold: true, size: 10.5 }); y -= 24;
  var cols = [M, M + 92, M + 160, M + 236, M + 290, M + 344, M + 360];   // date, in, out, time(r), lunch(r), hours(r), note
  function head() {
    [['Date', cols[0]], [setH ? 'Counted in' : 'In', cols[1]], [setH ? 'Counted out' : 'Out', cols[2]]].forEach(function (c) { tx(c[0], c[1], { bold: true, size: 8.5, color: grey }); });
    tx('Time', cols[3], { bold: true, size: 8.5, color: grey, right: true }); tx('Lunch', cols[4], { bold: true, size: 8.5, color: grey, right: true }); tx('Hours', cols[5], { bold: true, size: 8.5, color: grey, right: true }); tx('Note', cols[6], { bold: true, size: 8.5, color: grey });
    y -= 12; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 0.8, color: grey }); y -= 4;
  }
  function need(h) { if (y - h < M + 20) { page = doc.addPage([W, H]); y = H - M; head(); } }
  head();
  if (!res.days.length) { y -= 6; tx('No time between these dates.', M, { color: grey }); y -= 14; }
  res.weeks.forEach(function (w) {
    w.days.forEach(function (dd) {
      if (!dd.entries.length) {
        need(15); tx(C.fmtDate(dd.date), cols[0]); tx('-', cols[1]); tx('-', cols[2]); tx('-', cols[3], { right: true }); tx('-', cols[4], { right: true }); tx('0.00', cols[5], { right: true, bold: true });
        tx(dd.flags.map(function (f) { return f.t; }).join('; '), cols[6], { size: 8.5, color: PDFLib.rgb(0.7, 0.1, 0.1), maxW: W - M - cols[6] });
        y -= 12; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 0.4, color: line }); y -= 3;
      }
      dd.entries.forEach(function (en, i) {
        need(15);
        var bits = [];
        if (i === 0) dd.flags.forEach(function (f) { bits.push(f.t); });
        if (en.missing) bits.push('No clock-out'); else if (en.working) bits.push('At work');
        if (setH && en.out_at) bits.push('Clocked ' + C.fmtTime(en.in_at, tz) + '-' + C.fmtTime(en.out_at, tz));
        if (en.edits && en.edits.length) bits.push('Edited: ' + en.edits[en.edits.length - 1].note);
        var note = bits.join('; ');
        if (i === 0) tx(C.fmtDate(dd.date), cols[0]);
        tx(setH ? (en.cin ? C.fmtTime(en.cin, tz) : '-') : C.fmtTime(en.in_at, tz), cols[1]); tx(setH ? (en.cout ? C.fmtTime(en.cout, tz) : '-') : (en.out_at ? C.fmtTime(en.out_at, tz) : '-'), cols[2]);
        tx(en.out_at || en.working ? h2(setH ? en.counted : en.mins) : '-', cols[3], { right: true });
        if (i === dd.entries.length - 1) { tx(dd.lunch ? '-' + h2(dd.lunch) : '-', cols[4], { right: true }); tx(h2(dd.net), cols[5], { right: true, bold: true }); }
        if (note) tx(note, cols[6], { size: 8.5, color: en.missing ? PDFLib.rgb(0.7, 0.1, 0.1) : grey, maxW: W - M - cols[6] });
        y -= 12; page.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 0.4, color: line }); y -= 3;
      });
    });
    need(16);
    page.drawRectangle({ x: M, y: y - 13, width: W - 2 * M, height: 15, color: band });
    tx('Week of ' + C.fmtMD(w.start) + (w.limit ? ' (limit ' + w.limit + ')' : ''), cols[0] + 3, { bold: true }); tx(h2(w.net), cols[5], { bold: true, right: true });
    if (w.over) tx(w.limit ? 'Over the ' + w.limit + '-hour limit' : 'Over 40 hours', cols[6], { size: 8.5, bold: !!w.limit, color: w.limit ? PDFLib.rgb(0.7, 0.1, 0.1) : PDFLib.rgb(0.6, 0.35, 0.05) });
    y -= 19;
  });
  need(20); y -= 2; tx('Total', cols[0], { bold: true, size: 10.5 }); tx(h2(res.total), cols[5], { bold: true, size: 10.5, right: true }); y -= 22;
  need(30);
  if (setH) { tx('Counts scheduled hours only: time before the scheduled start or after the scheduled end is not counted. Real clock times are kept.', M, { size: 8, color: grey }); y -= 12; }
  tx((rule.lunch_min ? 'Lunch: ' + rule.lunch_min + ' minutes taken off days longer than ' + rule.lunch_after + ' hours. ' : '') + 'Printed ' + new Date(now || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' from Vono Academy records.', M, { size: 8, color: grey });
  if (res.missing) { y -= 12; tx('Days marked "No clock-out" count 0 hours until the director fixes them.', M, { size: 8, color: grey }); }
  return { bytes: await doc.save(), total: res.total };
}

async function handle(body, headers, deps) {
  var action = body && body.action;
  if (action === 'cron') {
    if (!deps.env.CRON_SECRET || headers['x-cron-secret'] !== deps.env.CRON_SECRET) return { status: 401, body: { error: 'Not allowed' } };
    var snap = await deps.admin.rpc('va_notify_snapshot');
    if (snap.error) return { status: 500, body: { error: snap.error.message } };
    var rows = decide(deps.C, snap.data, deps.now());
    var made = 0;
    if (rows.length) {
      var ins = await deps.admin.rpc('va_notify_insert', { p_rows: rows });
      if (ins.error) return { status: 500, body: { error: ins.error.message } };
      made = ins.data;
    }
    var pend = await deps.admin.rpc('va_notify_pending', {});
    var sent = [];
    for (var i = 0; i < (pend.data || []).length; i++) sent.push(await emailOne(deps, pend.data[i]));
    return { status: 200, body: { made: made, emailed: sent } };
  }

  // "Request a demo" form on the website (no sign-in)
  if (action === 'demo') {
    var f = body.form || {};
    if (f.website) return { status: 200, body: { ok: true } }; // hidden field only robots fill in
    var add = await deps.admin.rpc('va_demo_request_add', { p: f });
    if (add.error) return { status: 400, body: { error: add.error.message } };
    var to = (add.data && add.data.to) || [];
    if (!to.length) return { status: 200, body: { ok: true } };
    var row = function (k, v) { return v ? '<tr><td style="padding:4px 14px 4px 0;color:#5B6477">' + k + '</td><td style="padding:4px 0"><b>' + escHtml(v) + '</b></td></tr>' : ''; };
    var addrD = (deps.env.EMAIL_FROM || 'Vono Academy <notices@vonoacademy.com>').match(/<([^>]+)>/);
    var payloadD = {
      from: 'Vono Academy website <' + (addrD ? addrD[1] : deps.env.EMAIL_FROM) + '>', to: to,
      reply_to: String(f.email || '').trim(),
      subject: 'Demo request: ' + String(f.school || '').trim().slice(0, 120),
      html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#14213D"><p>New demo request from vonoacademy.com. Reply to this email to answer them directly.</p><table>' +
        row('Name', f.name) + row('School', f.school) + row('Email', f.email) + row('Phone', f.phone) + row('Programs', f.programs) + row('Students', f.students) + '</table>' +
        (f.notes ? '<p style="white-space:pre-wrap;border-left:3px solid #0F766E;padding-left:10px">' + escHtml(f.notes) + '</p>' : '') +
        '<p style="color:#5B6477;font-size:13px">Also saved in the Owner dashboard under Demo requests.</p></div>'
    };
    var rd;
    try { rd = await deps.sendEmail(payloadD); } catch (x) { rd = { ok: false, error: String(x && x.message || x) }; }
    await deps.admin.rpc('va_demo_request_mark', { p_id: add.data.id, p_ok: !!rd.ok, p_error: rd.ok ? null : rd.error });
    return { status: 200, body: { ok: true } };
  }

  // Everything else is for a signed-in person
  var token = String(headers.authorization || '').replace(/^Bearer\s+/i, '');
  var who = token ? await deps.admin.auth.getUser(token) : { data: null };
  var caller = who && who.data && who.data.user ? who.data.user.id : null;
  if (!caller) return { status: 401, body: { error: 'Please sign in again' } };

  if (action === 'send') {
    var okr = await deps.admin.rpc('va_notify_can_send', { p_caller: caller, p_notice: body.notice_id });
    if (!okr.data) return { status: 403, body: { error: 'Your login doesn’t allow sending this notice' } };
    var one = await deps.admin.rpc('va_notify_pending', { p_notice: body.notice_id });
    if (!one.data || !one.data.length) return { status: 200, body: { emailed: [], note: 'Nothing to email' } };
    var res = await emailOne(deps, one.data[0]);
    return { status: res.ok ? 200 : 502, body: res.ok ? { emailed: [res] } : { error: 'The notice was saved, but the email didn’t send: ' + res.error } };
  }

  if (action === 'pdf') {
    var g = await deps.admin.rpc('va_notify_get', { p_caller: caller, p_notice: body.notice_id });
    if (!g.data) return { status: 404, body: { error: 'Notice not found' } };
    var bytes = await buildPdf(deps.PDFLib, g.data);
    return { status: 200, body: { pdf: b64(bytes), filename: buildEmail(g.data).filename || 'Notice.pdf' } };
  }

  if (action === 'fillform') {
    var ff = await deps.admin.rpc('va_notify_form_fill', { p_caller: caller, p_fill: body.fill_id });
    if (!ff.data) return { status: 403, body: { error: 'Form not found, or your login doesn’t allow state forms' } };
    var fb = await fillForm(deps.PDFLib, ff.data.b64, ff.data.mapping || {}, ff.data.vals || {});
    return { status: 200, body: { pdf: b64(fb), filename: ff.data.name + (ff.data.label ? ' ' + ff.data.label : '') + '.pdf' } };
  }
  if (action === 'testform') {
    var tf = await deps.admin.rpc('va_notify_form_test', { p_caller: caller, p_form: body.form_id });
    if (!tf.data) return { status: 403, body: { error: 'Owners only' } };
    var tm = body.mapping || tf.data.mapping;
    if (!tm) return { status: 400, body: { error: 'Paste the setup code first' } };
    var tb = await fillForm(deps.PDFLib, tf.data.b64, tm, sampleVals());
    return { status: 200, body: { pdf: b64(tb), filename: 'Test fill.pdf' } };
  }
  if (action === 'preview') {
    var pv = await deps.admin.rpc('va_notify_preview_item', { p_caller: caller, p_student: body.student_id });
    if (!pv.data) return { status: 403, body: { error: 'Your login doesn’t allow sending notices' } };
    var it = pv.data;
    it.notice = { kind: ['midterm', 'reportcard'].indexOf(body.kind) >= 0 ? body.kind : 'progress', title: 'Preview', data: body.data || {}, created_at: new Date().toISOString(), created_by_name: (body.data || {}).instructor || '' };
    var pb = await buildPdf(deps.PDFLib, it);
    return { status: 200, body: { pdf: b64(pb), filename: 'Preview.pdf' } };
  }

  if (action === 'emphours') {
    var ed = await deps.admin.rpc('va_notify_emp_hours', { p_caller: caller, p_emp: body.employee_id, p_from: body.from, p_to: body.to });
    if (ed.error) return { status: 400, body: { error: ed.error.message } };
    if (!ed.data) return { status: 403, body: { error: 'Your login doesn’t allow emailing employee hours' } };
    var emp = ed.data.employee;
    if (!emp || !emp.email) return { status: 400, body: { error: 'This employee has no email' } };
    var out = await empHoursPdf(deps.PDFLib, deps.C, ed.data, deps.now());
    var setE = noticeSettings(ed.data.school), schoolName = setE.letterhead.name || ed.data.school.name;
    var addrE = (deps.env.EMAIL_FROM || 'Vono Academy <notices@vonoacademy.com>').match(/<([^>]+)>/);
    var range = deps.C.fmtMD(body.from) + ' – ' + deps.C.fmtMD(body.to) + ', ' + String(body.to).slice(0, 4);
    var payE = { from: schoolName + ' via Vono Academy <' + (addrE ? addrE[1] : deps.env.EMAIL_FROM) + '>', to: [emp.email],
      subject: 'Your hours: ' + range,
      html: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#14213D"><p>Hi ' + escHtml(String(emp.name).split(' ')[0]) + ',</p><p>Your hours for <b>' + escHtml(range) + '</b> are attached: <b>' + (Math.round(out.total / 60 * 100) / 100).toFixed(2) + ' hours</b>.</p><p>If something looks wrong, please let the office know.</p><p>' + escHtml(schoolName) + '</p></div>',
      attachments: [{ filename: 'Hours ' + String(emp.name).replace(/[^A-Za-z0-9 .-]/g, '') + ' ' + body.from + ' to ' + body.to + '.pdf', content: b64(out.bytes) }] };
    if (setE.reply_to) payE.reply_to = setE.reply_to;
    var re;
    try { re = await deps.sendEmail(payE); } catch (x) { re = { ok: false, error: String(x && x.message || x) }; }
    return re.ok ? { status: 200, body: { ok: true } } : { status: 502, body: { error: 'The email didn’t send: ' + re.error } };
  }

  return { status: 400, body: { error: 'Unknown request' } };
}

var VANotify = { plainLabel: plainLabel, NOTICE_DEFAULTS: NOTICE_DEFAULTS, noticeSettings: noticeSettings, decide: decide, buildPdf: buildPdf, buildEmail: buildEmail, handle: handle, fill: fill, letterVals: letterVals };
if (typeof module !== 'undefined' && module.exports) module.exports = VANotify;

return module.exports; })();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const env = { RESEND_API_KEY: Deno.env.get('RESEND_API_KEY'), EMAIL_FROM: Deno.env.get('EMAIL_FROM'), CRON_SECRET: Deno.env.get('CRON_SECRET') };
  // New Supabase projects give keys as SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS; older ones as the legacy names.
  const pickKey = (plural, legacy) => {
    const raw = Deno.env.get(plural);
    if (raw) {
      try { const j = JSON.parse(raw); if (typeof j === 'string') return j; if (j && typeof j === 'object') return j.default || Object.values(j)[0]; }
      catch (_) { return raw.split(',')[0].trim(); }
    }
    return Deno.env.get(legacy);
  };
  const admin = createClient(Deno.env.get('SUPABASE_URL'), pickKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const deps = {
    admin, env, C, PDFLib, now: () => new Date(),
    sendEmail: async (payload) => {
      if (!env.RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY is not set in Edge Function secrets' };
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      if (r.ok) return { ok: true };
      let msg = 'Resend error ' + r.status;
      try { const j = await r.json(); msg += ': ' + (j.message || JSON.stringify(j)); } catch (_) {}
      return { ok: false, error: msg };
    },
  };
  let res;
  try {
    const body = await req.json().catch(() => ({}));
    const headers = { authorization: req.headers.get('Authorization') || '', 'x-cron-secret': req.headers.get('x-cron-secret') || '' };
    res = await VANotify.handle(body, headers, deps);
  } catch (e) {
    res = { status: 500, body: { error: String(e && e.message || e) } };
  }
  return new Response(JSON.stringify(res.body), { status: res.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
