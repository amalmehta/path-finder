// What the calendar can tell a travel planner.
//
// Not "when are you free" in the meeting sense - a weekly club night does not
// stop you going to Iceland, and treating every busy hour as a wall leaves no
// window anywhere. The two things that actually decide a trip are:
//
//   away   - days already spoken for in whole-day blocks, which is what a trip
//            looks like in a calendar
//   windows - the runs of days between them, which is what is left
//
// Timed events are counted but not treated as walls, so the plan can see how
// heavy a month is without pretending a dentist appointment blocks a week.

import { DAY_MS as DAY, dayOf, today, addDays } from "./days.js";

/**
 * Two different jobs that look like one, and conflating them was a bug.
 *
 * A date in this app is a plain calendar day with no time zone - "2027-01-08"
 * is that Friday wherever you are - so arithmetic on those keys is anchored to
 * UTC and must stay there, or adding a day near a boundary moves you two.
 *
 * But "what day is it now" is a question about where the person is, and
 * answering it in UTC means that from five in the afternoon in California the
 * app believes it is tomorrow. Which it did: at half past six on a Friday
 * evening it decided the weekend had already started and offered the next one
 * instead, quietly dropping two days somebody still had.
 *
 * Both now live in days.js, with the rest of the arithmetic that was written
 * out again in every file that needed it. Re-exported here because this is
 * where callers have always reached for them.
 */
export const dayKey = dayOf;
export { today };

/** ICS unfolds continuation lines that begin with a space or tab. */
function unfold(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
}

/**
 * "20270112" or "20270112T190000Z" -> a day key.
 *
 * A UTC time is read on the person's own day: 19:00 on a Friday in California
 * is stamped 03:00 Saturday, and it is still Friday's dinner.
 */
function icsDay(value) {
  const z = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(value || "").trim());
  if (z) return today(Date.UTC(+z[1], +z[2] - 1, +z[3], +z[4], +z[5], +z[6]));
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(value || "").trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Pull the events out of an .ics feed.
 *
 * Recurrence is deliberately not expanded. A repeating event is a rhythm - a
 * standup, a class, a club night - and rhythms are exactly the things you skip
 * to go away. Expanding them would carpet the year in walls that nobody would
 * actually honour.
 */
export function parseIcs(text) {
  const out = [];
  for (const chunk of unfold(text).split("BEGIN:VEVENT").slice(1)) {
    const block = chunk.split("END:VEVENT")[0];
    const field = (name) => {
      const m = new RegExp(`^${name}[^:\\n]*:(.*)$`, "m").exec(block);
      return m ? m[1].trim() : null;
    };
    if (/^RRULE:/m.test(block)) continue; // a rhythm, not a wall
    if (/^STATUS:CANCELLED/m.test(block)) continue;

    const rawStart = field("DTSTART");
    if (!rawStart) continue;
    const start = icsDay(rawStart);
    if (!start) continue;

    // An all-day DTEND is exclusive: a 12th-to-19th trip ends on DTEND 20th.
    const allDay = /^DTSTART;[^:\n]*VALUE=DATE[:;]/m.test(block) || /^DTSTART:\d{8}$/m.test(block);
    const rawEnd = field("DTEND");
    let end = rawEnd ? icsDay(rawEnd) : start;
    if (allDay && rawEnd && end > start) end = addDays(end, -1);

    out.push({
      start, end: end < start ? start : end, allDay,
      summary: (field("SUMMARY") || "").slice(0, 160),
    });
  }
  return out;
}

/**
 * The days already spoken for in whole-day blocks, and what they are.
 *
 * Only whole-day events count. A timed event is somewhere you have to be for
 * an hour, which is a thing you move, not a thing that stops a trip.
 */
export function awayBlocks(events) {
  return events
    .filter((e) => e.allDay)
    .map((e) => ({ from: e.start, to: e.end, what: e.summary, days: Math.round((Date.parse(`${e.end}T00:00:00Z`) - Date.parse(`${e.start}T00:00:00Z`)) / DAY) + 1 }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** How many timed commitments fall on each day: the month's weight, not a wall. */
export function dayLoad(events) {
  const load = {};
  for (const e of events) {
    if (e.allDay) continue;
    load[e.start] = (load[e.start] || 0) + 1;
  }
  return load;
}

/**
 * The runs of free days between the away blocks, within a span.
 *
 * `minDays` keeps the answer useful: a two-day gap between two trips is not a
 * window, it is laundry.
 */
export function freeWindows({ events, from, to, minDays = 4 }) {
  const taken = new Set();
  for (const block of awayBlocks(events)) {
    for (let d = block.from; d <= block.to; d = addDays(d, 1)) taken.add(d);
  }

  const windows = [];
  let run = null;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (taken.has(d)) {
      if (run) { windows.push(run); run = null; }
      continue;
    }
    if (!run) run = { from: d, to: d, days: 1 };
    else { run.to = d; run.days += 1; }
  }
  if (run) windows.push(run);
  return windows.filter((w) => w.days >= minDays);
}

/**
 * Does a proposed "YYYY-MM-DD to YYYY-MM-DD" overlap anything already booked?
 *
 * Dates are a hard constraint and asking nicely for them in a prompt is not a
 * guarantee, so they are checked. Anything unreadable counts as a clash: a
 * date nobody can parse is not a date anybody should act on.
 */
export function clashesWithAway(dates, away) {
  if (!away?.length) return false;
  const m = /(\d{4}-\d{2}-\d{2}).*?(\d{4}-\d{2}-\d{2})/.exec(String(dates || ""));
  if (!m) return true;
  const [, from, to] = m;
  if (to < from) return true;
  return away.some((block) => from <= block.to && to >= block.from);
}

// --- the weekends themselves -------------------------------------------------


/**
 * The next few weekends, and whether each is already spoken for.
 *
 * A weekend is Friday evening to Sunday night, so the Friday is what it is
 * named by and the Saturday and Sunday are what you actually have. One day
 * taken out of the middle is enough to lose it: a wedding on the Saturday does
 * not leave a weekend, it leaves a Sunday.
 *
 * `thisWeekend` only counts if there is still a Friday to come. Offering
 * someone a weekend that started yesterday is worse than offering nothing.
 */
export function weekendsAhead({ from = today(), count = 8, away = [] } = {}) {
  const taken = new Set();
  for (const block of away) {
    for (let d = block.from; d <= block.to; d = addDays(d, 1)) taken.add(d);
  }

  const start = new Date(`${from}T00:00:00Z`);
  const day = start.getUTCDay(); // 0 Sunday … 5 Friday
  // The coming Friday, or today when today is one.
  const ahead = (5 - day + 7) % 7;

  const out = [];
  for (let i = 0; i < count; i++) {
    const fri = addDays(from, ahead + i * 7);
    const sat = addDays(fri, 1);
    const sun = addDays(fri, 2);
    const clashes = [fri, sat, sun].filter((d) => taken.has(d));
    out.push({
      friday: fri, saturday: sat, sunday: sun,
      free: clashes.length === 0,
      // Which days are gone, so the plan can say "you are away on the Saturday"
      // rather than silently skipping a weekend the person thought was free.
      busyOn: clashes,
    });
  }
  return out;
}
