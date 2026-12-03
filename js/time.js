// Time helpers. All school times are shown in RULES.timeZone (Asia/Taipei),
// whatever time zone the device is set to.
import { RULES } from './config.js';

const TZ = RULES.timeZone;

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

/** Local (school) date/time parts of an instant. */
export function schoolParts(d = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    weekday: weekdays[p.weekday],
  };
}

/** Instant for a school-local date ("2026-11-20") and time ("09:30"). */
export function schoolInstant(date, time) {
  return new Date(`${date}T${time}:00${RULES.utcOffset}`);
}

export function minutesOf(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function timeOf(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function addDays(date, n) {
  const d = new Date(`${date}T12:00:00${RULES.utcOffset}`);
  d.setUTCDate(d.getUTCDate() + n);
  return schoolParts(d).date;
}

/** Dates a request may be made for: today .. today + maxDaysAhead, weekdays only. */
export function requestableDates(now = new Date()) {
  const today = schoolParts(now).date;
  const out = [];
  for (let i = 0; i <= RULES.maxDaysAhead; i++) {
    const date = addDays(today, i);
    const wd = new Date(`${date}T12:00:00${RULES.utcOffset}`).getUTCDay();
    if (RULES.weekdaysOnly && (wd === 0 || wd === 6)) continue;
    out.push(date);
  }
  return out;
}

/** "08:00", "08:15", ... "17:00" */
export function timeSlots() {
  const out = [];
  for (let m = minutesOf(RULES.dayStart); m <= minutesOf(RULES.dayEnd); m += RULES.stepMinutes) {
    out.push(timeOf(m));
  }
  return out;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const timeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const fmtDate = (d) => dateFmt.format(new Date(d));
export const fmtTime = (d) => timeFmt.format(new Date(d));
export const fmtRange = (a, b) => `${fmtDate(a)}, ${fmtTime(a)}–${fmtTime(b)}`;

export function fmtDateLabel(date) {
  const today = schoolParts().date;
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return fmtDate(`${date}T12:00:00${RULES.utcOffset}`);
}

export function fmtAgo(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `at ${fmtTime(ts)}, ${fmtDate(ts)}`;
}
