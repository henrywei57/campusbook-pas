// Client-side checks for a request. These only give fast feedback.
// The server (supabase/01_schema.sql) repeats every check and is the authority.
import { RULES } from './config.js';
import { minutesOf, schoolInstant, schoolParts, requestableDates } from './time.js';
import { spaceById } from './spaces.js';

/**
 * @param {{spaceId, date, start, end, purpose, attendees}} f
 * @returns {Record<string,string>} field -> message (empty object = valid)
 */
export function checkRequest(f, now = new Date()) {
  const errors = {};
  const space = spaceById(f.spaceId);
  if (!space || !space.requestable) errors.space = 'This space cannot be requested in the prototype.';

  if (!f.date) errors.date = 'Choose a date.';
  else if (!requestableDates(now).includes(f.date))
    errors.date = `Choose a weekday within the next ${RULES.maxDaysAhead} days.`;

  if (!f.start) errors.start = 'Choose a start time.';
  if (!f.end) errors.end = 'Choose an end time.';

  if (f.start && f.end) {
    const a = minutesOf(f.start);
    const b = minutesOf(f.end);
    const len = b - a;
    if (b <= a) errors.end = 'The end time must be after the start time.';
    else if (a < minutesOf(RULES.dayStart) || b > minutesOf(RULES.dayEnd))
      errors.end = `Requests must fit between ${RULES.dayStart} and ${RULES.dayEnd}.`;
    else if (len < RULES.minMinutes) errors.end = `The shortest request is ${RULES.minMinutes} minutes.`;
    else if (len > RULES.maxMinutes) errors.end = `The longest request is ${RULES.maxMinutes / 60} hours.`;
    else if (a % RULES.stepMinutes || b % RULES.stepMinutes)
      errors.end = `Times must be on ${RULES.stepMinutes}-minute steps.`;

    if (f.date && !errors.date && schoolInstant(f.date, f.start) < now)
      errors.start = 'That start time has already passed.';
  }

  const purpose = (f.purpose || '').trim();
  if (purpose.length < RULES.purposeMin) errors.purpose = 'Say briefly what the space is for.';
  else if (purpose.length > RULES.purposeMax)
    errors.purpose = `Keep it under ${RULES.purposeMax} characters.`;

  const n = Number(f.attendees);
  if (!Number.isInteger(n) || n < 1 || n > RULES.attendeesMax)
    errors.attendees = `Enter a number from 1 to ${RULES.attendeesMax}.`;

  return errors;
}

export const overlaps = (aStart, aEnd, bStart, bEnd) =>
  new Date(aStart) < new Date(bEnd) && new Date(bStart) < new Date(aEnd);

export { schoolParts };
