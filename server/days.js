// Plain calendar days, done once.
//
// A date in this app is a string: "2027-03-15", the day somebody would write
// on a ticket. It is not a moment in time and it has no timezone, and almost
// every date bug here has come from letting one turn into the other - a
// weekend read at 18:30 in California landing on Saturday, a month boundary
// slipping, a trip starting the day before it starts.
//
// The arithmetic was written five or six times across as many files, with
// `addDays` alone defined three times. One copy, so the next bug is fixed
// once rather than in whichever file happened to be read.
//
// Everything here is anchored at UTC midnight on purpose. That is not a
// timezone choice; it is the absence of one, which is what a calendar day is.

import { currentZone } from "./context.js";

export const DAY_MS = 86400000;

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Is this a date this app will act on? */
export const isDate = (v) => DATE.test(String(v || ""));

/** The epoch milliseconds of UTC midnight on a day, or NaN. */
export const atDay = (date) => (isDate(date) ? Date.parse(`${date}T00:00:00Z`) : NaN);

/** The day a moment falls on, in UTC. */
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Today, where the person actually is.
 *
 * The one place a local timezone belongs. At 18:30 on a Friday in California
 * it is Friday, and a UTC reading would call it Saturday and skip the
 * weekend that is about to start.
 *
 * "Where the person is" was the server's own zone, which is the same thing on
 * a laptop and nothing like it hosted: the server runs in UTC, so the bug
 * this exists to prevent came straight back for everybody west of London.
 * The app now says its zone with every request, and that is what is used;
 * the server's own zone only when a request did not say.
 */
export const today = (now = Date.now(), timeZone = currentZone()) => {
  if (timeZone) {
    try { return new Date(now).toLocaleDateString("en-CA", { timeZone }); }
    catch { /* a zone this runtime does not know: the server's own, below */ }
  }
  return new Date(now).toLocaleDateString("en-CA");
};

/**
 * Today as a Date at midnight UTC on the person's own day.
 *
 * For the code that does its arithmetic on UTC parts - seasons, the course,
 * the year ahead - and was given `new Date()`, whose UTC day is tomorrow
 * from five in the afternoon in California.
 */
export const todayDate = (now = Date.now()) => new Date(`${today(now)}T00:00:00Z`);

/** N days on from a date. Negative goes back. */
export function addDays(date, n) {
  const at = atDay(date);
  return Number.isNaN(at) ? null : dayOf(at + Math.round(n) * DAY_MS);
}

/** Whole days from one date to another. Negative when b is earlier. */
export function daysBetween(a, b) {
  const x = atDay(a);
  const y = atDay(b);
  return Number.isNaN(x) || Number.isNaN(y) ? null : Math.round((y - x) / DAY_MS);
}

/** Every day from one to another, both ends included. */
export function daysFrom(start, count) {
  const n = Math.max(0, Math.min(400, Math.round(Number(count) || 0)));
  if (!isDate(start)) return [];
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

/** Every day between two dates, both ends included. */
export function daysThrough(from, to) {
  const span = daysBetween(from, to);
  return span === null || span < 0 ? [] : daysFrom(from, span + 1);
}

/** Does a day fall inside a from/to block, both ends counted? */
export const within = (date, from, to) => isDate(date) && date >= from && date <= to;

/** Do two from/to blocks touch at all? */
export const blocksOverlap = (a, b) => a.from <= b.to && b.from <= a.to;

/** The month a day is in, as YYYY-MM. */
export const monthOf = (date) => (isDate(date) ? date.slice(0, 7) : null);

/** How many days are in a month, leap years included. */
export function daysInMonth(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))) return 0;
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The run of months from one, as YYYY-MM. */
export function monthsFrom(start, count = 12) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(start || ""))) return [];
  const out = [];
  let [y, m] = start.split("-").map(Number);
  for (let i = 0; i < Math.max(0, count); i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** The weekday, 0 Sunday through 6 Saturday, read in UTC. */
export const weekdayOf = (date) => (isDate(date) ? new Date(atDay(date)).getUTCDay() : null);

/** Has this day already gone, where the person is? */
export const isPast = (date, now = Date.now()) => isDate(date) && date < today(now);
