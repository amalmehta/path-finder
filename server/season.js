// When a trip can actually happen next.
//
// A plan carries its season as a sentence - "Mid-March — trek 12 to 21 March",
// "Late August into the first days of September" - and its bookings carry lead
// times. Together those decide something the trip list cannot say on its own:
// the next time you could still make this trip, given you have to book it.
//
// The answer is often not the next occurrence of the season. Torres del Paine in
// March needs its campsites nine months out; if that date has passed, March this
// year is gone and the honest answer is March next year.

import { deadlineFor } from "./bookings.js";
import { todayDate, addDays, blocksOverlap } from "./days.js";

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

// Matched longest-first so "march" inside "marcher" can't win, and so the three
// letter forms don't shadow the full ones.
// "Sept" is how September is most often cut short, and it is not three letters.
const MONTH_RE = new RegExp(
  `\\b(sept|${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")})\\b\\.?`,
  "gi"
);

// Month names that are also ordinary words. "The pass road may close early"
// was read as May, and an August trip was told its next chance was May.
// These count when written as a month is - capitalised - or when a day number
// or early/mid/late sits right beside them.
const ALSO_WORDS = new Set(["may", "mar", "jun"]);
const DATED = /(\d{1,2}\s*$|\b(early|mid|late|end of|start of)[\s-]*$)/i;

/** Every month named in a season sentence, as 1-12, in calendar order. */
export function monthsIn(text) {
  return [...new Set(mentions(text).map((m) => m.month))].sort((a, b) => a - b);
}

/** Each naming of a month in a sentence, in the order written. */
function mentions(text) {
  const found = [];
  const str = String(text || "");
  for (const m of str.matchAll(MONTH_RE)) {
    const word = m[1].toLowerCase();
    if (ALSO_WORDS.has(word) && m[1][0] !== m[1][0].toUpperCase()) {
      const before = str.slice(Math.max(0, m.index - 12), m.index);
      const after = str.slice(m.index + m[0].length, m.index + m[0].length + 4);
      if (!DATED.test(before) && !/^\s*\d/.test(after)) continue;
    }
    const i = word === "sept" ? 8 : MONTHS.findIndex((name) => name === word || name.slice(0, 3) === word);
    if (i >= 0) found.push({ month: i + 1, index: m.index, end: m.index + m[0].length });
  }
  return found;
}

// Which day of the month a season sentence means. A date it gives wins, from any
// naming of that month: "Late September (roughly 20-29 September)" is the 20th.
// Otherwise the word in front of the month: "Mid-to-late" starts at mid.
/** @type {[RegExp, number][]} */
const PART_OF_MONTH = [[/\bmid/i, 12], [/\blast\b/i, 24], [/\b(late|end)\b/i, 20], [/\b(early|first|start|beginning)\b/i, 3]];

function dayIn(str, month, named) {
  for (const { index, end } of named.filter((m) => m.month === month)) {
    const before = /(\d{1,2})(?:\s*(?:\u2013|\u2014|-|to)\s*\d{1,2})?(?:st|nd|rd|th)?(?:\s+of)?\s+$/i.exec(str.slice(Math.max(0, index - 16), index));
    const after = /^\s*(\d{1,2})(?!\d)/.exec(str.slice(end, end + 4));
    const day = Number(before?.[1] || after?.[1]);
    if (day >= 1 && day <= 31) return day;
  }
  const lead = str.slice(0, named[0].index);
  return PART_OF_MONTH.find(([word]) => word.test(lead))?.[1] ?? 1;
}

/**
 * A date to offer for a plan with none: the next time its season comes round
 * that everything can still be booked for.
 *
 * Only the first month named, unlike nextFeasible's any-of: "Late August into
 * the first days of September" sets out in August, and a trip leaving on 1
 * September is not that trip. And on the day the plan means rather than the 1st,
 * because this one goes straight into the booking deadlines.
 * Returns { date, bookBy, missedThisYear }, or null when no month is named.
 *
 * @param {string} season the plan's season sentence
 * @param {{ n: number, unit: string }[]} leads how far ahead each booking has to be made
 * @param {string} today YYYY-MM-DD
 */
export function suggestDeparture(season, leads, today) {
  const str = String(season || "");
  const named = mentions(str);
  if (!named.length) return null;
  const { month } = named[0];
  const wanted = dayIn(str, month, named);
  const thisYear = Number(today.slice(0, 4));

  let comesRound = null;
  for (let y = thisYear; y <= thisYear + 3; y++) {
    const date = iso(new Date(Date.UTC(y, month - 1, Math.min(wanted, endOf(y, month).getUTCDate()))));
    if (date < today) continue;
    comesRound = comesRound || date;
    const bookBy = leads.map((lead) => deadlineFor(date, lead)).sort()[0] || null;
    if (!bookBy || bookBy >= today) return { date, bookBy, missedThisYear: date !== comesRound };
  }
  return null;
}

/**
 * The offered date, moved off whatever is already in the way.
 *
 * The offer came from the season and the booking lead alone, so it would
 * suggest a week the calendar already had you somewhere else, and four plans
 * with "late September" in them were all offered the same week. `busy` is
 * what is in the way: the calendar's time away, the trips that already have
 * dates, and the offers already made to other trips. The date is tried as it
 * is, then a week, two and three weeks later, then the same again a year on;
 * the first that runs into nothing and can still be booked is taken. If none
 * does, the original stands and says what it runs into.
 *
 * Another plan's offer is `soft`: worth stepping a week or three round, never
 * worth a year. Two offers that can't be parted in their season keep their
 * dates and say they share them - whichever is taken first, the other moves.
 *
 * @param {{ date: string, bookBy: string|null, missedThisYear: boolean } | null} offer
 * @param {{ nights?: number, busy?: { from: string, to: string, what?: string, title?: string, soft?: boolean }[], leads?: { n: number, unit: string }[], today: string }} opts
 */
export function fitDeparture(offer, { nights = 1, busy = [], leads = [], today }) {
  if (!offer?.date) return null;
  const span = (d) => ({ from: d, to: addDays(d, Math.max(0, nights - 1)) });
  const inWay = (d) => busy.filter((b) => b?.from && b?.to && blocksOverlap(span(d), b));
  const bookBy = (d) => leads.map((lead) => deadlineFor(d, lead)).sort()[0] || null;
  const named = (list) => [...new Set(list.map((b) => b.what || "something in your calendar"))].slice(0, 2);

  const first = inWay(offer.date);
  if (!first.length) return { ...offer, until: span(offer.date).to };
  const hard = first.filter((b) => !b.soft);
  const moved = (d, by, years) => ({ date: d, until: span(d).to, bookBy: by, missedThisYear: offer.missedThisYear,
    movedFrom: offer.date, around: named(hard.length ? hard : first), nextYear: years > 0 });
  // A week or three later in the same season, clear of everything.
  for (const weeks of [1, 2, 3]) {
    const d = addDays(offer.date, weeks * 7);
    const by = bookBy(d);
    if (by && by < today) continue;
    if (!inWay(d).length) return moved(d, by, 0);
  }
  // Only other offers in the way: keep the season's date and say who shares it.
  if (!hard.length) {
    return { ...offer, until: span(offer.date).to, sharesWith: [...new Set(first.map((b) => b.title || b.what))].slice(0, 2) };
  }
  // Something real in the way all season: the same again a year on, clear of
  // the real things. Offers to other plans don't reach that far.
  for (const weeks of [0, 1, 2, 3]) {
    const d = addDays(yearOn(offer.date, 1), weeks * 7);
    const by = bookBy(d);
    if (by && by < today) continue;
    if (!inWay(d).some((b) => !b.soft)) return moved(d, by, 1);
  }
  return { ...offer, until: span(offer.date).to, runsInto: named(hard) };
}

/**
 * Other dates a plan could go on, beside the one offered.
 *
 * One date was offered per plan, and a plan with no date stayed undated when
 * that one week didn't suit: ten of eleven finished plans had none. These are the
 * other ways the season allows - another month it names, a fortnight later in
 * the same one, the same week a year on - each clear of the calendar's time
 * away and of trips already dated, and each still bookable. Other plans'
 * offers don't count against them: those are suggestions too.
 *
 * @param {string} season the plan's season sentence
 * @param {{ date: string } | null} offered the date already offered, left out
 * @param {{ nights?: number, busy?: { from: string, to: string, what?: string, soft?: boolean }[], leads?: { n: number, unit: string }[], today: string, most?: number }} opts
 * @returns {{ date: string, until: string, bookBy: string|null, why: string }[]}
 */
export function departureChoices(season, offered, { nights = 1, busy = [], leads = [], today, most = 2 }) {
  const str = String(season || "");
  const named = mentions(str);
  if (!named.length) return [];
  const span = (d) => ({ from: d, to: addDays(d, Math.max(0, nights - 1)) });
  const hard = busy.filter((b) => b?.from && b?.to && !b.soft);
  const clear = (d) => !hard.some((b) => blocksOverlap(span(d), b));
  const bookBy = (d) => leads.map((lead) => deadlineFor(d, lead)).sort()[0] || null;
  const bookable = (d) => { const by = bookBy(d); return !by || by >= today; };
  const taken = new Set(offered?.date ? [offered.date] : []);
  const out = [];
  const offer = (date, why) => {
    if (!date || date < today || taken.has(date) || !clear(date) || !bookable(date)) return false;
    // Two choices a few days apart are one choice.
    if ([...taken].some((d) => Math.abs(Date.parse(d) - Date.parse(date)) < 10 * 86400000)) return false;
    taken.add(date);
    out.push({ date, until: span(date).to, bookBy: bookBy(date), why });
    return true;
  };
  const start = offered?.date || suggestDeparture(str, leads, today)?.date || null;
  const months = [...new Set(named.map((m) => m.month))];
  const year0 = Number((start || today).slice(0, 4));
  // Another month the season names, the next time it comes round after the offer.
  for (const month of months.slice(1)) {
    for (let y = year0; y <= year0 + 1; y++) {
      const d = iso(new Date(Date.UTC(y, month - 1, Math.min(dayIn(str, month, named), endOf(y, month).getUTCDate()))));
      if (start && d <= start) continue;
      if (offer(d, `${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1)}, which the season also names`)) break;
    }
  }
  if (start) {
    // A fortnight later, while that is still the same month.
    const later = addDays(start, 14);
    if (later.slice(0, 7) === start.slice(0, 7)) offer(later, "two weeks later, still in season");
    // The same week a year on, for a season this year can't fit.
    for (const weeks of [0, 1, 2]) if (offer(addDays(yearOn(start, 1), weeks * 7), "the same time a year on")) break;
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, most);
}

/** The same day `n` years on; 29 February becomes the 28th. */
function yearOn(date, n) {
  if (!n) return date;
  const [y, m, d] = date.split("-").map(Number);
  const last = endOf(y + n, m).getUTCDate();
  return iso(new Date(Date.UTC(y + n, m - 1, Math.min(d, last))));
}

const startOf = (year, month) => new Date(Date.UTC(year, month - 1, 1));
const endOf = (year, month) => new Date(Date.UTC(year, month, 0));
const iso = (d) => d.toISOString().slice(0, 10);
const toUtc = (v) => (v instanceof Date ? v.getTime() : Date.parse(`${v}T00:00:00Z`));

/**
 * The next time this trip could run, given it needs `leadDays` of notice.
 *
 * Returns { start, month, year, missedThisYear } or null when no month is named.
 * `missedThisYear` is the useful part: it means the season comes round before
 * you could possibly be ready for it, so the answer is the year after.
 *
 * `notBefore` is for sequencing. On its own this answers "when could I next do
 * this", which is all the trip list needs; a course needs "when could I next do
 * this, given I get back from somewhere else on the 14th". Booking lead is
 * still measured from today either way - you can only book from now, however
 * far down the course the trip sits.
 */
export function nextFeasible(months, leadDays = 0, today = todayDate(), notBefore = null) {
  if (!months?.length) return null;
  const now = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const lead = Math.max(0, Number(leadDays) || 0);
  const floor = notBefore ? new Date(Math.max(now.getTime(), toUtc(notBefore))) : now;
  if (Number.isNaN(floor.getTime())) return null;

  let soonestIgnoringLead = null;
  // Three years is enough: a window either fits inside one of them or the lead
  // time is longer than any trip's, which nothing here produces.
  for (let y = floor.getUTCFullYear(); y <= floor.getUTCFullYear() + 3; y++) {
    for (const month of months) {
      // A month already under way still counts until it is over: on 20 August
      // a late-August trip is this August, from today, not next month.
      if (endOf(y, month) < floor) continue;
      const start = new Date(Math.max(startOf(y, month).getTime(), floor.getTime()));
      if (!soonestIgnoringLead) soonestIgnoringLead = start;
      const bookBy = new Date(start.getTime() - lead * 86400000);
      if (bookBy >= now) {
        return {
          start: iso(start),
          month,
          year: y,
          bookBy: iso(bookBy),
          // The season comes round sooner than this, but not soon enough to book.
          missedThisYear: soonestIgnoringLead.getTime() !== start.getTime(),
        };
      }
    }
  }
  return null;
}

/** Days from today until a date, negative once it has passed. */
export const daysUntil = (dateIso, today = todayDate()) => {
  if (!dateIso) return null;
  const then = Date.parse(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((then - now) / 86400000);
};

export const MONTH_NAMES = MONTHS.map((m) => m[0].toUpperCase() + m.slice(1));
