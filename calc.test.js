const C = require('../calc.js');
const assert = require('assert');
const tz = 'America/New_York';
const school = { timezone: tz, grace_minutes: 5, required_hours: 1528, absence_limit_hours: 24,
  semester_start: '2026-11-30', semester_end: '2026-12-31', closed_dates: ['2026-12-04'],
  warn_headsup: 0.5, warn_serious: 0.75, warn_alert: 0.9 };
const cls = { days: [1,2,3,4,5], start_time: '08:00:00', end_time: '16:00:00', lunch_minutes: 30, lunch_mode: 'auto' };
const z = (d, t) => C.zoned(d, t, tz).toISOString();
// zoned / localDate round trip, including DST dates
assert.strictEqual(z('2026-12-07','08:00'), '2026-12-07T13:00:00.000Z');
assert.strictEqual(z('2026-07-07','08:00'), '2026-07-07T12:00:00.000Z');
assert.strictEqual(C.localDate(new Date('2026-12-08T03:00:00Z'), tz), '2026-12-07');
assert.strictEqual(C.dow('2026-12-07'), 1);
// full day, on time
let a = C.dayAbsence('2026-12-07', [{in_at: z('2026-12-07','07:58'), out_at: z('2026-12-07','16:02')}], cls, school, new Date());
assert.strictEqual(a.missing, 0);
// within grace
a = C.dayAbsence('2026-12-07', [{in_at: z('2026-12-07','08:04'), out_at: z('2026-12-07','16:00')}], cls, school, new Date());
assert.strictEqual(a.missing, 0);
// late 20
a = C.dayAbsence('2026-12-07', [{in_at: z('2026-12-07','08:20'), out_at: z('2026-12-07','16:00')}], cls, school, new Date());
assert.strictEqual(a.missing, 20); assert.strictEqual(a.label, 'Late 20 min');
// absent
a = C.dayAbsence('2026-12-07', [], cls, school, new Date());
assert.strictEqual(a.missing, 480); assert.strictEqual(a.label, 'Absent');
// clock-mode lunch: out 12-12:30 allowed
const clk = Object.assign({}, cls, { lunch_mode: 'clock' });
a = C.dayAbsence('2026-12-07', [{in_at: z('2026-12-07','08:00'), out_at: z('2026-12-07','12:00')},{in_at: z('2026-12-07','12:30'), out_at: z('2026-12-07','16:00')}], clk, school, new Date());
assert.strictEqual(a.missing, 0);
// worked with auto lunch: 8h day -> 7.5h
assert.strictEqual(C.dayWorked([{in_at: z('2026-12-07','08:00'), out_at: z('2026-12-07','16:00')}], cls, new Date()), 450);
assert.strictEqual(C.dayWorked([{in_at: z('2026-12-07','08:00'), out_at: z('2026-12-07','11:00')}], cls, new Date()), 180);
// summary: student started 11-30, week of Nov30-Dec4 (Dec 4 closed), now = Tue Dec 8 17:00
const now = C.zoned('2026-12-08','17:00', tz);
const punches = [];
['2026-11-30','2026-12-01','2026-12-02','2026-12-07'].forEach(d => punches.push({in_at: z(d,'08:00'), out_at: z(d,'16:00')}));
punches.push({in_at: z('2026-12-08','08:30'), out_at: z('2026-12-08','16:00')}); // late 30
// Dec 3 absent
const worked = 4*450 + (450-30);
const s = C.studentSummary({start_date:'2026-11-30', starting_hours: 100}, cls, school, punches, worked, now);
assert.strictEqual(s.absenceMinutes, 480 + 30);
assert.strictEqual(s.absenceDays[0].date, '2026-12-08');
assert.strictEqual(s.expectedMinutes, 6*450);
assert.strictEqual(s.behindMinutes, 6*450 - worked);
assert.ok(Math.abs(s.totalHours - (100 + worked/60)) < 1e-9);
assert.strictEqual(s.level, null);
// warning level
assert.strictEqual(C.warningLevel(18*60, 24*60, school), 'serious');
assert.strictEqual(C.warningLevel(22*60, 24*60, school), 'alert');
assert.strictEqual(C.warningLevel(12*60, 24*60, school), 'headsup');
// today before end not counted
const morning = C.zoned('2026-12-08','10:00', tz);
const s2 = C.studentSummary({start_date:'2026-11-30', starting_hours: 0}, cls, school, punches, worked, morning);
assert.strictEqual(s2.absenceMinutes, 480);
console.log('calc tests passed');
// ---- breaks and online days ----
{
  const sch = Object.assign({}, school, { closed_dates: [], breaks: [{ name: 'Thanksgiving', start: '2026-11-25', end: '2026-11-27' }], online_hours_cap: 10 });
  assert.strictEqual(C.isClosed('2026-11-26', sch), true);
  assert.strictEqual(C.isClosed('2026-11-24', sch), false);
  // Mon-Thu in person, Fri online 6 hrs
  const hy = Object.assign({}, cls, { days: [1,2,3,4], online_days: { '5': 6 } });
  assert.strictEqual(C.onlineHours('2026-12-04', hy, sch), 6);
  assert.strictEqual(C.onlineHours('2026-11-27', hy, sch), 0); // break
  assert.strictEqual(C.isClassDay('2026-12-04', hy, sch), false);
  // Student starts Mon Nov 30; now Tue Dec 15 17:00. Fridays: Dec 4, Dec 11. No punches at all.
  const nowX = C.zoned('2026-12-15','17:00', tz);
  const sx = C.studentSummary({ start_date: '2026-11-30', starting_hours: 0 }, hy, sch, [], 0, nowX, []);
  assert.strictEqual(sx.onlineMinutes, 10 * 60); // capped at 10 hrs (6 + 4)
  assert.strictEqual(sx.onlineDays[0].capped, true);
  // online days never count as absences: only Mon-Thu absences (Nov30-Dec3, Dec7-10, Dec14-15 = 10 days)
  assert.strictEqual(sx.absenceMinutes, 10 * 480);
  // removal: Dec 4 removed -> only Dec 11 credited (6 hrs), no extra absence
  const sr = C.studentSummary({ start_date: '2026-11-30', starting_hours: 0 }, hy, sch, [], 0, nowX, [{ day: '2026-12-04', restored_at: null }]);
  assert.strictEqual(sr.onlineMinutes, 6 * 60);
  assert.strictEqual(sr.absenceMinutes, 10 * 480);
  // restored removal counts again
  const sr2 = C.studentSummary({ start_date: '2026-11-30', starting_hours: 0 }, hy, sch, [], 0, nowX, [{ day: '2026-12-04', restored_at: '2026-12-05' }]);
  assert.strictEqual(sr2.onlineMinutes, 10 * 60);
  // no cap
  const sn = C.studentSummary({ start_date: '2026-11-30', starting_hours: 0 }, hy, Object.assign({}, sch, { online_hours_cap: null }), [], 0, nowX, []);
  assert.strictEqual(sn.onlineMinutes, 12 * 60);
  assert.ok(Math.abs(sn.totalHours - 12) < 1e-9);
  console.log('break and online tests passed');
}

// clocking in on an online day replaces the online credit
{
  const sch = Object.assign({}, school, { closed_dates: [], breaks: [], online_hours_cap: null });
  const hy = Object.assign({}, cls, { days: [1,2,3,4], online_days: { '5': 6 } });
  const nowX = C.zoned('2026-12-15','17:00', tz);
  const ps = [{ in_at: C.zoned('2026-12-04','09:00',tz).toISOString(), out_at: C.zoned('2026-12-04','12:00',tz).toISOString() }];
  const s = C.studentSummary({ start_date: '2026-11-30', starting_hours: 0 }, hy, sch, ps, 180, nowX, []);
  assert.strictEqual(s.onlineMinutes, 6 * 60); // only Dec 11 credited
  const dec4 = s.onlineDays.find(o => o.date === '2026-12-04');
  assert.strictEqual(dec4.clockedIn, true); assert.strictEqual(dec4.minutes, 0);
  assert.ok(Math.abs(s.totalHours - (3 + 6)) < 1e-9);
  console.log('online replace tests passed');
}

{
  const types = [{ id: 'a', name: 'Clipper Cuts', category: 'Haircut', required: 50 }, { id: 'b', name: 'Razor', category: 'Haircut', required: 10 }, { id: 'c', name: 'Relaxer', category: 'Chemical', required: 5 }, { id: 'd', name: 'Extra', category: 'Chemical', required: 0 }];
  const s = C.servicesSummary(types, { a: 60, b: 5, c: 1, d: 3 });
  assert.strictEqual(s.pct, Math.round((50 + 5 + 1) / 65 * 100));
  assert.strictEqual(s.categories.length, 2);
  assert.strictEqual(s.mostNeeded[0].name, 'Relaxer');
  assert.strictEqual(s.items.find(i => i.id === 'a').complete, true);
  console.log('services tests passed');
}
