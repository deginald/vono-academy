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
