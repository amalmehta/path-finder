// Reading a booking line: how far ahead it has to happen, and what kind of
// thing it is.
//
// The lead time comes out of the phrase the planner already wrote: "six to nine months ahead", "two months ahead, as
// soon as the schedule loads".
//
// A range is a window, not a target. "Six to nine months ahead" means book
// somewhere between nine months out and six months out, so the deadline is the
// SMALLER number - the last moment still inside the window. Booking earlier
// costs nothing; booking later is what loses you the boat.
//
// Plenty of entries are not lead times at all ("In person, Day 2", "Day 1,
// Nuku'alofa"). Those return null and keep their text, because inventing a date
// for them would be worse than having none.

const WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  a: 1, an: 1,
};

const UNIT_DAYS = { day: 1, week: 7, month: 30, year: 365 };

const NUM = `(?:\\d{1,2}|${Object.keys(WORDS).join("|")})`;
const RANGE = new RegExp(
  `\\b(${NUM})\\s*(?:to|or|–|—|-)\\s*(${NUM})\\s*(day|week|month|year)s?\\b|\\b(${NUM})\\s*(day|week|month|year)s?\\b`,
  "i"
);

const value = (token) => {
  const t = String(token || "").toLowerCase();
  return /^\d+$/.test(t) ? Number(t) : WORDS[t] ?? null;
};

/**
 * The booking lead time in a phrase, as {n, unit}, or null when there isn't one.
 * A range yields its lower bound - the latest date still inside the window.
 */
export function parseLead(text) {
  const m = RANGE.exec(String(text || ""));
  if (!m) return null;

  // Either the ranged branch (groups 1-3) or the bare one (groups 4-5) matched.
  const [lo, hi, unit] = m[3] ? [value(m[1]), value(m[2]), m[3]] : [value(m[4]), null, m[5]];
  if (!lo || !UNIT_DAYS[unit.toLowerCase()]) return null;

  const n = hi ? Math.min(lo, hi) : lo;
  return { n, unit: unit.toLowerCase() };
}

/** Roughly how long a lead is, for sorting the earliest deadline first. */
export const leadDays = (lead) => (lead ? lead.n * UNIT_DAYS[lead.unit] : 0);

/**
 * The date something must be booked by, counting back from departure.
 * Calendar months, so "six months before 25 August" is 25 February rather than
 * whatever 180 days happens to land on. Returns YYYY-MM-DD, or null.
 */
export function deadlineFor(departure, lead) {
  if (!departure || !lead) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(departure).trim());
  if (!m) return null;

  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (Number.isNaN(date.getTime())) return null;

  if (lead.unit === "day") date.setUTCDate(date.getUTCDate() - lead.n);
  else if (lead.unit === "week") date.setUTCDate(date.getUTCDate() - lead.n * 7);
  else if (lead.unit === "year") date.setUTCFullYear(date.getUTCFullYear() - lead.n);
  else {
    // Counting months back off the 31st can overshoot into the wrong month;
    // clamp to the last day of the month we land in.
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - lead.n);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, last));
  }
  return date.toISOString().slice(0, 10);
}

/**
 * A stable key for a booking item, so ticks survive a reordered itinerary.
 *
 * Built from a-z and 0-9, which is every key already saved and has to stay
 * that way, or old ticks would stop matching. But an item with none of those
 * in it - "富士山 登山許可", "Άδεια εισόδου" - came out as "", which the tick
 * route refuses, so it could never be ticked; and every such item shared that
 * one key. Those keep their own letters instead.
 */
export const bookingKey = (item) => {
  const text = String(item || "").toLowerCase();
  const slug = (re) => text.replace(re, "-").replace(/(^-|-$)/g, "").slice(0, 60);
  return slug(/[^a-z0-9]+/g) || slug(/[^\p{L}\p{N}]+/gu);
};


// What kind of obligation a line is. New plans say so themselves; the ones
// written before the field existed are read from their own words, and only for
// `permit` - the one kind where missing the window ends the trip rather than
// costing you a better room. Everything unrecognised stays a plain booking,
// because a wrong badge is worse than no badge.
const PERMIT = /\b(permits?|permitting|licen[cs]es?|licensed|lotter(?:y|ies)|ballots?|quotas?|visas?|wilderness pass|park pass|entry pass|concession)\b/i;

/** @param {{ item?: string, kind?: string }} [booking] */
export function classifyBooking({ item, kind } = {}) {
  const given = String(kind || "").toLowerCase();
  if (["permit", "booking", "gear", "admin"].includes(given)) return given;
  // Only what the line is NAMED after, never its note. Notes discuss permits in
  // passing and sometimes deny them outright - "there is no permit for Manamana"
  // was being read as a permit on the strength of the word appearing at all.
  return PERMIT.test(String(item || "")) ? "permit" : "booking";
}
