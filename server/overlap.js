// Where one person's year and yours actually touch.
//
// The honest version of "when could we go". You have a calendar, so your side
// is real: the blocks you are away, the runs of free days between them, how
// loaded each month is. Their side is not - it is a sentence in a group chat,
// "after March sometime, not August", read into a list of months. So this
// keeps the two apart and never pretends the second is as solid as the first.
//
// Everything here is a plain function of its arguments, which is what lets the
// same numbers produce the sentence on the notification and the bands in the
// picture, instead of the two drifting apart.

import { monthsFrom, daysInMonth, atDay, DAY_MS } from "./days.js";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// Re-exported because the tests and the route both reach for it here, and it
// reads better next to the thing it is used for.
export { monthsFrom };

/** How many days of a month a from/to span covers. Both ends inclusive. */
export function daysOfMonthIn(month, from, to) {
  if (!MONTH.test(month) || !from || !to || to < from) return 0;
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const start = from > first ? from : first;
  const end = to < last ? to : last;
  if (end < start) return 0;
  return Math.round((atDay(end) - atDay(start)) / DAY_MS) + 1;
}

/**
 * One person's year against yours, month by month.
 *
 * `theirs` and `avoid` are what they said, already read into months. Yours is
 * the calendar. The overlap is a month they are up for, you are not away for
 * all of, and that has a run of free days long enough to go somewhere in.
 */
export function overlapMonths({ from, count = 12, calendar = null, theirs = [], avoid = [], minDays = 4 }) {
  const wants = new Set((theirs || []).filter((m) => MONTH.test(m)));
  const nots = new Set((avoid || []).filter((m) => MONTH.test(m)));
  const away = calendar?.away || [];
  const windows = calendar?.windows || [];
  const busy = calendar?.busyByMonth || {};

  const months = monthsFrom(from, count).map((month) => {
    const total = daysInMonth(month);
    const awayDays = away.reduce((n, b) => n + daysOfMonthIn(month, b.from, b.to), 0);

    // The longest run of free days that reaches into this month: a window is
    // what you can actually travel in, and four days spread across four weeks
    // is not one.
    let longest = 0;
    for (const w of windows) {
      const days = daysOfMonthIn(month, w.from, w.to);
      if (days > longest) longest = days;
    }

    const said = nots.has(month) ? "no" : wants.has(month) ? "yes" : "unsaid";
    // No calendar at all means no claim about your side, so a month they want
    // is still an overlap - just one nothing has been checked against.
    const yoursOk = calendar ? longest >= minDays : true;

    return {
      month,
      days: total, // so the picture can draw a proportion without recomputing it
      said,
      awayDays,
      freeDays: Math.min(longest, total),
      busy: busy[month] || 0,
      overlap: said === "yes" && yoursOk,
      open: said === "unsaid" && yoursOk && wants.size > 0,
    };
  });

  // An opening only means something when nothing they said works.
  //
  // Otherwise it is "a month you are free in", which for anybody with a clear
  // calendar is every month, and a picture that tints eleven months out of
  // twelve has told you nothing. If there is a month you both have, that is
  // the answer and the rest are just months.
  if (months.some((m) => m.overlap)) for (const m of months) m.open = false;

  return months;
}

/**
 * The month to actually suggest, and why that one.
 *
 * A month you both have is better than a month only you have, and among
 * equals the sooner one wins - a plan that needs agreeing is easier to agree
 * about when it is close enough to picture.
 */
export function bestMonth(months) {
  const overlapping = months.filter((m) => m.overlap);
  if (overlapping.length) {
    return { ...pickRoomiest(overlapping), why: "they said it works" };
  }
  const open = months.filter((m) => m.open);
  if (open.length) {
    return { ...pickRoomiest(open), why: "they didn't name it, but you're free and they didn't rule it out" };
  }
  return null;
}

/** Most room to travel in, and the earliest of those. */
function pickRoomiest(months) {
  let best = months[0];
  for (const m of months) if (m.freeDays > best.freeDays) best = m;
  // Anything within a couple of days of the roomiest is as good; take the first.
  const good = months.filter((m) => m.freeDays >= best.freeDays - 2);
  return good[0];
}

/**
 * What a run of free days in a month actually is, for the sentence.
 *
 * "you have eleven clear days" says more than a month name, and it is the
 * part that is checkable.
 */
export function describeMonth(m) {
  if (!m) return "";
  if (m.freeDays <= 0) return "nothing clear";
  if (m.awayDays > 0) return `${m.freeDays} clear days around what's already booked`;
  return `${m.freeDays} clear days`;
}
