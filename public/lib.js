// The front end's reasoning, with nothing of the browser in it.
//
// Everything here is a plain function of its arguments: no document, no map,
// no state, no fetch. That is what makes it testable in a second, and it is
// where the bugs were - a distance in the wrong units, a name cut mid-word, a
// pin kind this version had never heard of taking the whole map down.

const MILES_PER_KM = 0.621371;

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Which units to write distances in, guessed from a locale.
 *
 * The world is metric bar a handful of places. Guessing from the locale is
 * right far more often than defaulting either way, and it is only a default -
 * there is a switch in Settings.
 */
export function unitsForLocale(locale) {
  return /^en-us|^my|^en-lr/.test(String(locale || "").toLowerCase()) ? "mi" : "km";
}

/** A distance in kilometres, written the way the reader expects it. */
export function distance(km, units = "km") {
  if (!Number.isFinite(km)) return "";
  const mi = units === "mi";
  const n = Math.round(mi ? km * MILES_PER_KM : km);
  return `${n.toLocaleString("en-US")} ${mi ? "mi" : "km"}`;
}

/**
 * A place name short enough to sit in a row.
 *
 * Parenthetical asides and anything after a dash are the author's own notes -
 * "Værøy, Lofoten, Norway (with Bodø as the hinge)" - and what is wanted in a
 * list is the name. If it is still too long it falls back to the first comma
 * clause rather than cutting mid-word.
 */
export function shortName(name) {
  const plain = String(name || "").replace(/\s*\([^)]*\)/g, "").split(/\s+[—–]\s+/)[0].trim();
  return plain.length > 26 ? `${plain.split(",")[0].slice(0, 25)}…` : plain;
}

/** "3 trips", "1 trip" - the count and the right word for it. */
export const plural = (n, one, many) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "2027-04" or "2027-04-09" as "Apr 2027". */
export function shortWhen(iso) {
  const d = new Date(`${String(iso).slice(0, 7)}-01T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * "2027-06-09" as "June 2027": the month a trip leaves in, as the web check
 * is asked about it. The server asks with this and the screen compares with
 * it, so the two can't come to spell the same month differently.
 */
export function departureMonth(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * Why a plan's web-checked facts are worth checking again, or "" if they aren't.
 *
 * A search for June says nothing about a ferry timetable or a festival closure
 * in October, so a check made for another month is out of date however recent
 * it is. Facts from before the month was recorded can't be compared, so only
 * their age counts against them.
 */
export function factsRecheck(facts, departure, today, passport = null) {
  if (!facts?.items?.length) {
    return facts ? "The search found nothing it could point to a page for." : "Nothing was looked up when this plan was written.";
  }
  if (passport && (facts.passport || null) !== passport) {
    return facts.passport ? `Checked for a ${facts.passport} passport; you've since said ${passport}.` : `Checked before you said which passport you travel on.`;
  }
  const leaving = departure ? departureMonth(departure) : "";
  if (leaving && facts.forWhen !== undefined && facts.forWhen !== leaving) {
    return facts.forWhen ? `Checked for ${facts.forWhen}; you now leave in ${leaving}.` : `Checked before you chose to leave in ${leaving}.`;
  }
  const age = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${facts.checkedOn}T00:00:00Z`)) / 86400000);
  return age > 30 ? `Checked ${age} days ago; prices and rules move.` : "";
}

/**
 * A weekend as people say it: "16–18 October".
 *
 * Read in UTC on purpose. These are plain calendar days off the server, and
 * reading them in a local zone behind Greenwich turns the 16th into the 15th.
 */
export function weekendDates({ friday, sunday }) {
  const at = (iso) => new Date(`${iso}T00:00:00Z`);
  const day = (d) => d.getUTCDate();
  const month = (d) => d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

  const from = at(friday);
  const to = at(sunday);
  // A weekend that straddles a month needs both named, or it reads as
  // "30-1 October" and the reader has to work out which 1st is meant.
  return month(from) === month(to)
    ? `${day(from)}–${day(to)} ${month(from)}`
    : `${day(from)} ${month(from)} – ${day(to)} ${month(to)}`;
}

/** Lines of a pasted block, trimmed, with the blanks dropped. */
export const lines = (v) => String(v || "").split("\n").map((x) => x.trim()).filter(Boolean);

/**
 * The drawing rules for a pin's kind, with somewhere to land for one this
 * version has never heard of.
 *
 * A store written by a newer build can hold kinds this one does not know, and
 * reaching straight into the table for one took the entire map down with it.
 */
export const kindOf = (kinds, pin) => kinds[pin?.kind] || kinds.want;

/**
 * The order a list of trips is worth reading in.
 *
 * It was newest-made first, with the day each was made as the only date on
 * the row - "the order I made them in", which answers nothing. Now: trips with
 * a date coming up, soonest first; then the ones waiting on you, mid-interview
 * or ready to build; then the plans with no date yet, newest first; and last,
 * the ones whose date has gone by.
 */
export function tripListOrder(trips = [], today = "", picked = []) {
  const rank = new Map(picked.map((id, i) => [id, i]));
  const group = (t) => {
    if (t.departure && t.departure >= today) return 0;
    if (t.status === "interviewing" || t.status === "ready") return 1;
    if (!t.departure) return 2;
    return 3;
  };
  return [...trips].sort((a, b) => {
    const ga = group(a), gb = group(b);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return a.departure.localeCompare(b.departure);
    if (ga === 3) return b.departure.localeCompare(a.departure);
    // Undated plans in the order "This or that" left them, where it has.
    if (ga === 2 && (rank.has(a.id) || rank.has(b.id))) return (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity);
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
}

/**
 * What the top of the Trips list asks about, from the trip summaries.
 *
 * - `howDidItGo`: dated trips whose last day has gone by and that nobody
 *   logged. The log is what later plans learn most from, and it was empty
 *   because nothing ever asked.
 * - `unfinished`: started more than `staleDays` ago and still mid-interview or
 *   waiting to be written. Two sat like that for a month, looking alive. A
 *   plan cut off by the app closing while it was written is here at once.
 * - `undated`: planned, with a plan, no date and a date the season allows -
 *   soonest window first. Eleven of thirteen plans had no date; a plan becomes
 *   a trip when it gets one. Only said once there are two to choose between.
 */
export function tripsToAsk(trips = [], today = "", { staleDays = 7 } = {}) {
  const live = trips.filter((t) => !t.archivedAt);
  const dayMs = 86400000;
  const lastDay = (t) => {
    const start = Date.parse(`${t.departure}T00:00:00Z`);
    if (!Number.isFinite(start)) return null;
    return new Date(start + (Math.max(1, Number(t.tripLength) || 1) - 1) * dayMs).toISOString().slice(0, 10);
  };
  const howDidItGo = live
    .filter((t) => t.status === "planned" && t.departure && !t.logged)
    .map((t) => ({ ...t, endsOn: lastDay(t) }))
    .filter((t) => t.endsOn && t.endsOn < today)
    .sort((a, b) => b.endsOn.localeCompare(a.endsOn));
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - staleDays * dayMs).toISOString();
  const unfinished = live
    .filter((t) => !t.building && (t.buildCutOff || ((t.status === "interviewing" || t.status === "ready") && String(t.createdAt || "") < cutoff)))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const undated = live
    .filter((t) => t.status === "planned" && !t.departure && t.suggestedDeparture?.date)
    .sort((a, b) => a.suggestedDeparture.date.localeCompare(b.suggestedDeparture.date));
  return { howDidItGo, unfinished, undated: undated.length >= 2 ? undated : [] };
}

/**
 * Time away in the calendar that has gone by and was never logged: "Did you go?"
 *
 * The calendar knew about Chamonix and a festival weekend, and trips taken
 * stayed empty, because the only things that asked were plans made here. A
 * block of two days or more counts once it has ended; not one a dated plan
 * covers (that plan asks for itself), not one already asked about, and not one
 * in a month a trip was logged for.
 *
 * @param {{ from: string, to: string, what?: string, days?: number }[]} away
 * @param {{ pastTrips?: { when?: string|null }[], trips?: { departure?: string|null, tripLength?: number|null, archivedAt?: string|null }[], asked?: string[], today: string }} opts
 */
export function awayToAsk(away = [], { pastTrips = [], trips = [], asked = [], today }) {
  const logged = new Set(pastTrips.map((p) => p.when).filter(Boolean));
  const seen = new Set(asked);
  const dayMs = 86400000;
  const covered = (b) => trips.some((t) => {
    if (!t.departure || t.archivedAt) return false;
    const end = new Date(Date.parse(`${t.departure}T00:00:00Z`) + (Math.max(1, Number(t.tripLength) || 1) - 1) * dayMs).toISOString().slice(0, 10);
    return t.departure <= b.to && end >= b.from;
  });
  return (away || [])
    .filter((b) => b?.from && b?.to && b.to < today)
    .filter((b) => (Number(b.days) || Math.round((Date.parse(b.to) - Date.parse(b.from)) / dayMs) + 1) >= 2)
    .filter((b) => !seen.has(`${b.from}|${b.what || ""}`) && !logged.has(b.from.slice(0, 7)) && !covered(b))
    .sort((a, b) => b.to.localeCompare(a.to));
}

/** A calendar entry's name as a place: "Chamonix trip" is Chamonix. */
export const awayPlace = (what = "") =>
  String(what).replace(/\s*[—–-]\s*weekend\s*\d+$/i, "").replace(/\b(trip|holiday|vacation|away|ooo|leave|break)\b/gi, "").replace(/\s{2,}/g, " ").trim();

/**
 * "This or that": plans put two at a time, the one kept goes on to meet the
 * next. Eleven finished plans sat undated with nothing booked, and the order
 * the model wrote for them was its own; this is yours, a click at a time.
 *
 * `duels` is what was picked so far, as { a, b, won }, replayed from `ids`
 * in order, so stopping halfway keeps what was said.
 */
function replayDuels(ids, duels) {
  const queue = [...ids];
  const wins = Object.fromEntries(ids.map((id) => [id, 0]));
  const out = [];
  for (const d of duels) {
    const [a, b] = [queue.shift(), queue.shift()];
    if (!a || !b) break;
    const won = d.won === b ? b : a;
    wins[won]++;
    queue.push(won);
    out.push(won === a ? b : a);
  }
  return { queue, wins, out };
}

/** The next two to choose between, or null once one is left. */
export function nextDuel(ids = [], duels = []) {
  const { queue } = replayDuels(ids, duels);
  return queue.length >= 2 ? [queue[0], queue[1]] : null;
}

/**
 * Everything in the order the picks put it: the one still standing first,
 * then by how many it won, a later loss above an earlier one.
 */
export function duelOrder(ids = [], duels = []) {
  const { queue, wins, out } = replayDuels(ids, duels);
  const lostAt = new Map(out.map((id, i) => [id, i]));
  const champion = queue.length === 1 ? queue[0] : null;
  const key = (id) => [id === champion ? 0 : 1, -wins[id], lostAt.has(id) ? 1 : 0, -(lostAt.get(id) ?? 0), ids.indexOf(id)];
  return [...ids].sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
}

// Where you have been, and where you still mean to go.
//
// Both were recorded - a "been" pin, a place ticked off with its month - and
// neither showed on the map: a place you had been was drawn exactly like one
// you wanted to go to, and there was nowhere to see the list of what is left.

/** Somewhere you have been: pinned as been, or anything ticked off. */
export const hasBeen = (p) => p?.kind === "been" || Boolean(p?.visited);

// What can be on the list: places you want, cards you saved, things you mean
// to be at, and trips you have planned. Not home, and not a basecamp.
const LISTABLE = new Set(["want", "saved", "event", "trip"]);

/** Still to go: on the list, and not been yet. */
export const onBucketList = (p) => LISTABLE.has(p?.kind) && !hasBeen(p);

/**
 * Whether a pin belongs in a view of the map: "all", "been" or "bucket".
 * Home is in every one - it is what the rest are measured from.
 */
export function inView(p, view) {
  if (view === "been") return p?.kind === "home" || hasBeen(p);
  if (view === "bucket") return p?.kind === "home" || onBucketList(p);
  return true;
}

/** How many places you have been, and how many are still to go. */
export function bucketTally(pins = []) {
  let been = 0;
  let toGo = 0;
  for (const p of pins) {
    if (p.kind === "home" || p.kind === "stay") continue;
    if (hasBeen(p)) been++;
    else if (onBucketList(p)) toGo++;
  }
  return { been, toGo };
}

/**
 * How far into the app somebody has got.
 *
 * A first run lands on an empty world map and seven tabs, which is a lot of
 * app and no suggestion of where to start. This is the reading of what has
 * been done, which the map turns into a short list of what has not.
 *
 * The four are in the order that actually works: taste first, because
 * everything downstream reads from it; then a home base, because distance and
 * weekends are measured from somewhere; then places; then a trip. The order is
 * a suggestion, not a gate - any of them can be done first.
 */
// The feed is { cards, daily } from the server. Read as an array its length
// was undefined, so pinning places from the feed never ticked this step.
const feedCards = (feed) => (Array.isArray(feed) ? feed : feed?.cards || []);

export function firstRunProgress(state = {}) {
  const trips = (state.trips || []).filter((t) => !t.archivedAt);
  const steps = [
    { id: "taste", done: Boolean(state.profile?.derived) },
    { id: "home", done: Boolean(state.home) },
    { id: "places", done: (state.handPins || 0) > 0 || feedCards(state.feed).length > 0 },
    { id: "trip", done: trips.length > 0 },
  ];
  const done = steps.filter((s) => s.done).length;
  return {
    steps,
    done,
    total: steps.length,
    // The next thing worth doing, or nothing left to suggest.
    next: steps.find((s) => !s.done)?.id || null,
    // Untouched. Not "has gaps" - somebody three trips in who never set a home
    // base has made their choice, and should not be shown a welcome.
    newcomer: done === 0,
  };
}

/**
 * Which parts of a good trip brief a description already covers. A plan comes
 * out generic mostly because the brief was: "ten days in Japan" can only be
 * answered with the trip everyone takes. The Describe screen shows this as it
 * is typed, so what is missing is visible before five minutes are spent.
 *
 * These are word lists, not understanding, so they are generous on purpose: a
 * part shows as covered on any plausible sign of it. It is a prompt to think,
 * not a gate, and nothing is refused for leaving a part out.
 * `partly` is for a place hedged ("somewhere quiet, maybe Japan").
 */
const MONTHS = "jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?";
const BRIEF_PARTS = [
  { key: "when", label: "when",
    test: new RegExp(`\\b(${MONTHS}|spring|summer|autumn|fall|winter|christmas|new year|easter|next (week|month|year)|this (week|month|year)|weekend|\\d{4}-\\d{2}|\\d{1,2}(st|nd|rd|th)?\\s+(${MONTHS}))\\b`, "i") },
  { key: "length", label: "how long",
    test: /\b(\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|twenty)[\s-]+(days?|nights?|weeks?)\b|\b(weekend|fortnight|long weekend|day trip|overnight)\b/i },
  { key: "where", label: "where",
    test: /\b(in|to|around|across|through|near|visit|visiting|maybe|perhaps|like|or)\s+(the\s+)?[A-Z][\p{L}'-]+|\b(coast|mountains?|alps|island|islands|city|countryside|desert|fjords?|lakes?)\b/u,
    partly: /\b(somewhere|anywhere|maybe|or|not sure|undecided)\b/i },
  { key: "days", label: "the days",
    test: /\b(walk\w*|hik\w*|eat\w*|food|cook\w*|ski\w*|swim\w*|surf\w*|climb\w*|read\w*|museums?|galler\w+|beach\w*|cycl\w*|bik\w*|run\w*|drive|driving|wine|coffee|bars?|music|gigs?|rest|nothing|slow|sleep\w*|photograph\w*|dive|diving|sail\w*|paddl\w*|camp\w*|onsen|spa|markets?|architecture)\b/i },
  { key: "why", label: "why now",
    test: /\b(because|since|so that|so i|need|celebrat\w*|birthday|anniversary|honeymoon|after|before|burn(t|ed) out|break|reset|finally|first time|always wanted|been meaning|for (my|our|a))\b/i },
  { key: "ruin", label: "what would ruin it",
    test: /\b(wasted?|ruin\w*|don'?t want|do not want|avoid|hate|no crowds|without|never|not (a|another|too|the)|nothing like|anything but|deal-?breaker)\b/i },
];

// A month or a weekday is capitalised too, and "in November" is not a place.
const NOT_PLACES = new RegExp(`\\b(${MONTHS}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|christmas|easter)\\b`, "gi");

export function briefCoverage(text) {
  const t = String(text || "");
  const placeless = t.replace(NOT_PLACES, "");
  return BRIEF_PARTS.map(({ key, label, test, partly }) => {
    // A line started from the part's own stem counts once something follows it.
    const stem = BRIEF_STEMS[key].trim().toLowerCase();
    const at = t.toLowerCase().lastIndexOf(stem);
    const filled = at >= 0 && t.slice(at + stem.length).replace(/[\s.]/g, "").length >= 3;
    const met = filled || test.test(key === "where" ? placeless : t);
    // "Somewhere like Kiso" names a place; only a hedge left after it is partly.
    return { key, label, met, partly: Boolean(met && partly?.test(t.replace(/somewhere like/gi, ""))) };
  });
}

/** What to start a line with when an uncovered part is clicked: the writer finishes the thought. */
export const BRIEF_STEMS = {
  when: "Going in ",
  length: "For ",
  where: "Somewhere like ",
  days: "The days are ",
  why: "Why now: ",
  ruin: "It's wasted if ",
};

/**
 * Three places from the feed to start a brief from: ones with a photograph,
 * not dismissed, pinned ones first, and otherwise a different three each day
 * so the screen is not the same picture every time it opens. The order within
 * a day is stable, so coming back to the screen doesn't reshuffle it.
 */
export function startingPoints(cards, { day = "", skip = new Set(), pinned = new Set(), count = 3, fit = null } = {}) {
  const hash = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  // With `fit`, the best fits first and the day's shuffle only between equals:
  // three at random of 66 was most of the feed's one chance to be seen.
  return (cards || [])
    .filter((c) => c?.photo?.id && c.name && !skip.has(c.slug) && (!fit || fit(c) > 0))
    .map((c) => ({ c, rank: [pinned.has(c.slug) ? 0 : 1, fit ? -fit(c) : 0, hash(`${c.slug}|${day}`)] }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2])
    .slice(0, count)
    .map(({ c }) => c);
}

/**
 * The brief with a place put in it: replaces a "Somewhere like ..." sentence
 * already there, or adds one, so picking a second card swaps the place rather
 * than stacking them.
 */
export function briefWithPlace(text, place) {
  const line = `Somewhere like ${place}.`;
  const t = String(text || "").replace(/\s+$/, "");
  if (/Somewhere like [^.!?\n]*[.!?]?/.test(t)) return t.replace(/Somewhere like [^.!?\n]*[.!?]?/, line);
  return t ? `${t}${/[.!?]$/.test(t) ? "" : "."} ${line} ` : `${line} `;
}

/**
 * Why an offered date is the one it is, beyond the season: moved off
 * something already in the way, clear in the calendar, or running into
 * something nothing near it avoids. "" when there is nothing to add.
 *
 * @param {any} offer the trip's suggestedDeparture
 */
export function offerWhy(offer) {
  if (!offer?.date) return "";
  const away = (list) => (list || []).join(" and ");
  if (offer.sharesWith?.length) return `The same weeks are offered to ${away(offer.sharesWith)}; once one has a date, the other moves.`;
  if (offer.runsInto?.length) return `Runs into ${away(offer.runsInto)}, and nothing in the three weeks after or a year on is clear.`;
  if (offer.movedFrom) {
    const weeks = Math.round(((Date.parse(offer.date) - Date.parse(offer.movedFrom)) / 86400000) / 7);
    const by = offer.nextYear ? (weeks % 52 ? "a year and a bit later" : "a year later")
      : weeks === 1 ? "a week later" : `${weeks} weeks later`;
    return `Moved ${by} to miss ${away(offer.around)}.`;
  }
  return offer.calendarChecked ? "Clear in your calendar." : "";
}

/** How many days before leaving the "still open" list shows. */
export const STILL_OPEN_DAYS = 10;

/**
 * What is still open on a trip leaving soon: bookings not marked booked,
 * what to bring not ticked, and what a check made unasked found new. Null
 * when the trip has no date, has left, is more than ten days off, or has
 * nothing open - a week out is when a missing booking still has a fix.
 *
 * @param {any} trip as the page has it (bookings, packed, itinerary, factsNews)
 * @param {string} today YYYY-MM-DD
 */
export function stillOpen(trip, today, kit = []) {
  if (!trip?.departure || !trip.itinerary) return null;
  const days = Math.round((Date.parse(`${trip.departure}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days < 0 || days > STILL_OPEN_DAYS) return null;
  const bookings = (trip.bookings || []).filter((b) => !b.bookedAt).map((b) => b.item);
  const list = packingFor(trip.itinerary, kit);
  const packing = [...list.own, ...list.kit].filter((p) => !trip.packed?.[p]).length;
  const news = (trip.factsNews?.claims || []).length;
  if (!bookings.length && !packing && !news) return null;
  return { days, bookings, packing, news };
}

// --- costs in one currency ----------------------------------------------------
//
// Side by side put each plan's cost in its own currency: 12,000-15,000 DKK
// beside 2,400 EUR beside 740 USD, which can't be compared by eye. The first
// sum a plan's estimate names is read out of its words and converted at the
// day's reference rate. The estimate is still the plan's own; only the
// currency moves.

const SYMBOLS = { "US$": "USD", "A$": "AUD", "AU$": "AUD", "C$": "CAD", "CA$": "CAD", "NZ$": "NZD", "€": "EUR", "£": "GBP", "¥": "JPY", "$": "USD" };
const num = (s) => {
  const t = String(s).replace(/,(?=\d{3}\b)/g, "").replace(/\.(?=\d{3}\b)/g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/**
 * The first sum in a cost estimate, as { lo, hi, cur }, or null when none
 * names its currency. "Roughly 12,000–15,000 DKK (1,600–2,000 EUR)" gives
 * { lo: 12000, hi: 15000, cur: "DKK" }; "~740 USD" gives lo and hi of 740.
 */
export function parseCost(text) {
  const s = String(text || "");
  const amount = "(\\d[\\d,.]*)\\s*(k)?";
  const range = `${amount}(?:\\s*(?:[–—-]|to)\\s*(?:[A-Z]{0,2}[$€£¥])?\\s*${amount})?`;
  const after = new RegExp(`${range}\\s*([A-Z]{3})\\b`);
  const before = new RegExp(`(US\\$|AU?\\$|CA?\\$|NZ\\$|[$€£¥]|\\b[A-Z]{3}\\s)\\s*${range}`);
  const a = after.exec(s);
  const b = before.exec(s);
  // Whichever comes first in the sentence is the sum it leads with.
  const pick = a && (!b || a.index <= b.index) ? { m: a, off: 1, cur: a[5] } : b ? { m: b, off: 2, cur: SYMBOLS[b[1].trim()] || b[1].trim() } : null;
  if (!pick || !/^[A-Z]{3}$/.test(pick.cur || "")) return null;
  const { m, off } = pick;
  const lo = num(m[off]) == null ? null : num(m[off]) * (m[off + 1] ? 1000 : 1);
  const hi = m[off + 2] ? num(m[off + 2]) * (m[off + 3] ? 1000 : 1) : lo;
  if (lo == null || hi == null || lo <= 0) return null;
  return { lo, hi: Math.max(lo, hi), cur: pick.cur };
}

/**
 * A cost in another currency, at rates given against one base
 * ({ base: "EUR", rates: { USD: 1.08, DKK: 7.46 } }). Null when either
 * currency has no rate. Rounded to look like the estimate it is.
 */
export function convertCost(cost, fx, to) {
  if (!cost || !fx?.rates) return null;
  if (cost.cur === to) return cost;
  const rate = (c) => (c === fx.base ? 1 : fx.rates[c]);
  const from = rate(cost.cur);
  const into = rate(to);
  if (!from || !into) return null;
  const round = (n) => { const step = n >= 1000 ? 50 : 10; return Math.round(n / step) * step; };
  return { lo: round((cost.lo / from) * into), hi: round((cost.hi / from) * into), cur: to };
}

/** "≈ 1,750–2,200 USD", or one number when the range is one. */
export function costText(cost) {
  if (!cost) return "";
  const n = (v) => v.toLocaleString("en-US");
  return `≈ ${cost.lo === cost.hi ? n(cost.lo) : `${n(cost.lo)}–${n(cost.hi)}`} ${cost.cur}`;
}

/** The currency of where they live, as well as a name can say it; EUR when it can't. */
export function homeCurrency(place) {
  const p = String(place || "");
  if (/\b(USA|United States|U\.S\.)\b|,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])$/.test(p)) return "USD";
  if (/\b(UK|United Kingdom|England|Scotland|Wales|London)\b/i.test(p)) return "GBP";
  if (/\bCanada\b/i.test(p)) return "CAD";
  if (/\bAustralia\b/i.test(p)) return "AUD";
  if (/\bJapan\b/i.test(p)) return "JPY";
  if (/\b(Switzerland|Zürich|Zurich|Geneva)\b/i.test(p)) return "CHF";
  return "EUR";
}

/** How long a plan sits untouched before setting it aside is offered. */
export const UNTOUCHED_DAYS = 60;

/**
 * Live plans nothing has happened to in two months - not opened, rebuilt,
 * dated or checked - oldest first. A dated trip, one being written, or one
 * with something booked is never offered: those are going ahead.
 *
 * @param {any[]} trips as the list has them (lastTouched, departure, booked…)
 * @param {string} today YYYY-MM-DD
 */
export function untouchedPlans(trips, today, days = UNTOUCHED_DAYS) {
  const cut = Date.parse(`${today}T00:00:00Z`) - days * 86400000;
  return (trips || [])
    .filter((t) => !t.archivedAt && !t.departure && !t.building && !(t.booked > 0))
    .filter((t) => t.lastTouched && Date.parse(t.lastTouched) < cut)
    .sort((a, b) => String(a.lastTouched).localeCompare(String(b.lastTouched)));
}

/**
 * Their day notes as they stand against the plan now. A note was kept by day
 * number alone, so a rebuild that moved the days put it under whatever day 3
 * had become. Each note now keeps the theme of the day it was written on;
 * one whose day no longer has that theme is not shown on the new day but
 * listed as from before the rebuild. Older notes, plain strings, have no
 * theme and stay where they are.
 *
 * @returns {{ byDay: Map<number, string>, orphans: { day: number, theme: string, text: string }[] }}
 */
export function dayNotes(myNotes, days) {
  const byDay = new Map();
  const orphans = [];
  const themes = new Map((days || []).map((d) => [Number(d.day), d.theme]));
  for (const [k, v] of Object.entries(myNotes?.days || {})) {
    const day = Number(k);
    const note = typeof v === "string" ? { text: v } : v;
    if (!note?.text) continue;
    if (themes.has(day) && (!note.theme || note.theme === themes.get(day))) byDay.set(day, note.text);
    else orphans.push({ day, theme: note.theme || "", text: note.text });
  }
  return { byDay, orphans: orphans.sort((a, b) => a.day - b.day) };
}

/**
 * What to bring on a plan: the plan's own list, then their usual kit - what
 * they always take - less anything the plan already names. Ticks are kept by
 * the item's words, so a kit item ticked on one plan is not ticked on another.
 */
export function packingFor(itinerary, kit) {
  const own = itinerary?.packing || [];
  const said = new Set(own.map((p) => String(p).trim().toLowerCase()));
  return { own, kit: (kit || []).filter((k) => k && !said.has(String(k).trim().toLowerCase())) };
}

/**
 * A rough idea of getting there from home, from the distance to the first
 * base: a drive under 400 km, otherwise flying at about 800 km an hour, half
 * an hour either end, and a change - two hours - past 2,500 km, two past
 * 9,000. A guess, said as one: real routes are on the booking links.
 */
export function travelGuess(km) {
  if (!Number.isFinite(km) || km <= 0) return null;
  if (km < 400) return { hours: Math.max(1, Math.round(km / 80)), changes: 0, drive: true };
  const changes = km > 9000 ? 2 : km > 2500 ? 1 : 0;
  return { hours: Math.round(km / 800 + 1 + changes * 2), changes, drive: false };
}

/**
 * What the plans going in the next year add up to, in one currency: those
 * with a date, or a date offered, within 365 days. Plans whose estimate can't
 * be read or converted are counted apart, not guessed.
 */
export function yearTotal(plans, { fx, to, today, when, cost }) {
  const end = Date.parse(`${today}T00:00:00Z`) + 365 * 86400000;
  let lo = 0, hi = 0, counted = 0, unknown = 0;
  for (const t of plans) {
    const on = when(t);
    if (!on || Date.parse(`${on}T00:00:00Z`) > end || on < today) continue;
    const c = convertCost(cost(t), fx, to);
    if (!c) { unknown++; continue; }
    lo += c.lo; hi += c.hi; counted++;
  }
  return counted ? { lo, hi, cur: to, counted, unknown } : null;
}

const MONTH_NAMES_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * How well a feed card fits now, for choosing the few to put where plans are
 * made: a card that fits them squarely (core) over a sleeper over a stretch,
 * one whose best months fall two to nine months out - time to book, not so
 * far it is notional - and one whose feel matches the plans they have made.
 * Kept ones first. Zero for one already planned, dismissed or put off.
 */
export function cardFit(card, { today, saved = new Set(), skip = new Set(), planned = new Set(), planWords = new Set() }) {
  if (!card?.slug || skip.has(card.slug) || planned.has(card.slug)) return 0;
  const month = Number(String(today).slice(5, 7)) - 1;
  const soon = new Set([2, 3, 4, 5, 6, 7, 8, 9].map((n) => MONTH_NAMES_FULL[(month + n) % 12]));
  let score = 1;
  score += card.pitchAngle === "core" ? 2 : card.pitchAngle === "sleeper" ? 1 : 0;
  if ((card.bestMonths || []).some((m) => soon.has(m))) score += 2;
  const tags = (card.vibeTags || []).flatMap((t) => String(t).toLowerCase().split(/\s+/));
  score += Math.min(3, tags.filter((t) => planWords.has(t)).length);
  if (saved.has(card.slug)) score += 4;
  return score;
}

/**
 * Kit, by kind, as a plan's packing list names it in its own words: "a
 * belay-weight insulated jacket", "a synthetic puffy" and "insulation" are
 * one thing to keep in a usual kit. Each kind is what goes in the kit, and
 * the words that find it.
 * @type {[string, RegExp][]}
 */
export const KIT_KINDS = [
  ["Waterproof shell", /\b(shell|waterproof|rain ?jacket|hardshell|gore-?tex)\b/i],
  ["Insulated jacket", /\b(insulat\w*|puffy|down jacket|belay[- ]weight|synthetic (jacket|fill))\b/i],
  ["Base layers", /\b(merino|base ?layers?|thermals?)\b/i],
  ["Hat and gloves", /\b(gloves?|mitts?|beanie|warm hat|liner gloves)\b/i],
  ["Boots and gaiters", /\b(boots?|gaiters?)\b/i],
  ["Microspikes", /\bmicro-?spikes?\b/i],
  ["Headtorch", /\b(head ?torch|headlamp)\b/i],
  ["Flask", /\b(flasks?|thermos)\b/i],
  ["Binoculars", /\b(binoculars?|8x42|10x42|bins)\b/i],
  ["Dry bags", /\b(dry ?bags?|roll-?top)\b/i],
  ["Power bank", /\b(power ?bank|battery pack|spare batter\w*)\b/i],
  ["Plug adapter", /\b(adapter|adaptor|type [a-z] plug)\b/i],
  ["Sit mat", /\b(sit ?mat|foam pad|sit pad)\b/i],
  ["Offline maps and a paper map", /\b(offline (map|gps)|paper map|os map|map and compass)\b/i],
  ["Tide tables", /\btide ?tables?\b/i],
  ["Personal locator beacon", /\b(plb|locator beacon|satellite messenger|inreach)\b/i],
  ["Tripod", /\btripod\b/i],
  ["Spare camera batteries and cards", /\b(camera batter\w*|memory cards?|sd cards?)\b/i],
  ["Sunglasses", /\b(sunglasses|glacier glasses)\b/i],
  ["Sun cream", /\b(sun ?cream|sunscreen|spf)\b/i],
  ["Earplugs and eye mask", /\b(earplugs?|eye ?mask)\b/i],
  ["Midge or bug net", /\b(midge|bug|mosquito) (net|head ?net|repellent)\b/i],
  ["Cash", /\b(cash|kroner|krónur|local currency)\b/i],
  ["Hydrophone", /\bhydrophone\b/i],
  ["Swimsuit", /\b(swimsuit|swim ?wear|trunks)\b/i],
];

/**
 * What a usual kit could start from: the kinds of kit at least `min` plans
 * ask for, most-asked first, less what the kit already has.
 * [{ item, plans }]
 */
export function kitFromPlans(itineraries, kit = [], min = 3) {
  const have = (kit || []).join(" \n ");
  const out = [];
  for (const [item, rx] of KIT_KINDS) {
    if (rx.test(have) || have.toLowerCase().includes(item.toLowerCase())) continue;
    const plans = (itineraries || []).filter((it) => (it?.packing || []).some((p) => rx.test(p))).length;
    if (plans >= min) out.push({ item, plans });
  }
  return out.sort((a, b) => b.plans - a.plans).slice(0, 10);
}

/**
 * What the weather says to bring, from a plan's usual weather on its days:
 * rain on half the days or more, nights near freezing, cold days, hot ones.
 * Plain items, tickable with the rest. [] with no weather known.
 */
export function weatherKit(c, units = "km") {
  if (!c || !Number.isFinite(c.high)) return [];
  const t = (v) => (units === "mi" ? `${Math.round(v * 9 / 5 + 32)}°F` : `${Math.round(v)}°C`);
  const out = [];
  if (c.rainDays >= 5) out.push(`Waterproof shell and trousers: rain on about ${c.rainDays} days in 10`);
  if (Number.isFinite(c.low) && c.low <= 3) out.push(`Warm layers for nights near freezing: lows around ${t(c.low)}`);
  else if (c.high <= 12) out.push(`A warm layer and hat: highs around ${t(c.high)}`);
  if (c.high >= 27) out.push(`Sun hat and sun cream: highs around ${t(c.high)}`);
  return out;
}

/**
 * How many days off they said they can take, read from their own words in
 * Settings ("15 days a year", "three weeks"), or null when it doesn't say a
 * number of days. Weeks count as seven.
 */
export function leaveDays(text) {
  const t = String(text || "").toLowerCase();
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };
  const m = /(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty)\s*(?:working\s+|paid\s+)?(days?|weeks?)/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) || words[m[1]];
  return Math.round(m[2].startsWith("week") ? n * 7 : n) || null;
}

/** An .ics with only events from a month ago on, and repeating ones, kept. */
export function recentEvents(ics, now = Date.now()) {
  const from = new Date(now - 30 * 86400000).toISOString().slice(0, 10).replace(/-/g, "");
  const head = ics.split(/BEGIN:VEVENT/i)[0];
  const events = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT\r?\n?/gi) || [];
  const keep = events.filter((e) => /\nRRULE[:;]/i.test(e) || (/\nDTEND[^:]*:(\d{8})/i.exec(e)?.[1] || /\nDTSTART[^:]*:(\d{8})/i.exec(e)?.[1] || "99999999") >= from);
  return `${head.replace(/END:VCALENDAR\s*$/i, "")}${keep.join("")}END:VCALENDAR\r\n`;
}

