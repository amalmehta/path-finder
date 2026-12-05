// Giving something back to the calendar it reads.
//
// The app has read somebody's calendar since the day it learned about dates,
// and never once written to it. Now that a trip has real dates on it - a day
// per date, a start time chosen against the light, a note about the weather -
// the obvious thing to do with it is put it in the calendar they already
// keep, rather than leave it in a browser tab to be copied out by hand.
//
// A file rather than an integration. No account to connect, no permission to
// grant, nothing of theirs sent anywhere: a .ics downloads and opens in
// whatever they already use.
//
// What goes in it:
//
//   the trip   - one all-day event over the whole span, so a month view shows
//                the trip as the block it is
//   each day   - an all-day event on its date, with that day's plan
//   each time  - a timed event for anything the schedule put a clock time on
//
// Every one of them has an id worked out from the trip and the date, never
// from the moment it was made, so downloading it again and opening it updates
// what is already in the calendar instead of laying a second copy over it.

import { addDays, isDate } from "./days.js";

const CRLF = "\r\n";
const PARTS = ["morning", "afternoon", "evening", "meal"];
const PART_LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", meal: "Eating" };

/**
 * Fold at 75 octets, which the spec requires and some calendars enforce.
 *
 * Counted in bytes rather than characters, because a line that looks short
 * enough in JavaScript can be over the limit once a place name with accents
 * in it is encoded - and Tórshavn is exactly the kind of word this carries.
 */
export function fold(line) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;

  const out = [];
  let at = 0;
  let limit = 75;
  while (at < bytes.length) {
    // Never split a multi-byte character across the fold.
    let take = Math.min(limit, bytes.length - at);
    while (take > 1 && (bytes[at + take] & 0xc0) === 0x80) take--;
    out.push(bytes.subarray(at, at + take).toString("utf8"));
    at += take;
    limit = 74; // continuation lines carry a leading space
  }
  return out.join(`${CRLF} `);
}

/**
 * Escape a TEXT value (RFC 5545 3.3.11).
 *
 * Backslash first, or the backslashes the others add get doubled. Every kind
 * of line break becomes a literal \n - a lone CR included, which would
 * otherwise end the line early in some readers. Other control characters are
 * not allowed in a value at all, so they go rather than corrupt the file.
 */
export const esc = (v) =>
  String(v ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

const stamp = (d = new Date()) => `${d.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;

/** A date-only value, for an all-day event. */
const dateValue = (date) => date.replace(/-/g, "");

/**
 * The offset of a time zone from UTC at a moment, in milliseconds.
 * Read back through Intl, so daylight saving is whatever that zone does.
 */
function offsetAt(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * A wall-clock time on a day, in the person's zone, as a UTC moment.
 *
 * Written out in UTC rather than with a TZID, because a TZID has to come with
 * a VTIMEZONE block spelling out that zone's rules, and UTC needs nothing:
 * every calendar shows it back in whatever zone it is set to. Without a zone
 * it is the server's own, which is only right on a laptop.
 *
 * Twice round, because the offset at the guess can be the wrong side of a
 * daylight-saving change from the offset at the answer. A time the clocks
 * skip over (02:30 the night they go forward) reads back as neither, and is
 * moved on to the later guess rather than back an hour.
 */
export function wallToUtc(date, clock, timeZone) {
  const [h, m] = clock.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, m);
  if (!timeZone) return new Date(y, mo - 1, d, h, m).getTime();
  const first = wall - offsetAt(wall, timeZone);
  const at = wall - offsetAt(first, timeZone);
  return at + offsetAt(at, timeZone) === wall ? at : Math.max(first, at);
}

const utcValue = (ms) => stamp(new Date(ms));

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// A date that is shaped right and also exists: "2027-02-31" passes the shape
// and would roll over to March.
const realDate = (date) => isDate(date) && addDays(date, 0) === date;

/**
 * The trip as dated days: [{ date, plan, sched }].
 *
 * The schedule when there is a current one, since it moved days onto the
 * weather and they no longer run in order. Otherwise the plan, laid day after
 * day from the departure. A schedule built against an older plan is left
 * out, as it is from the export: a wrong date in a calendar is worse than
 * none, because nothing next to it says it might be wrong.
 */
export function calendarDays(trip) {
  const plans = trip?.itinerary?.days || [];
  const s = trip?.schedule;
  if (s?.days?.length && !s.stale) {
    return s.days
      .filter((day) => realDate(day.date))
      .map((day) => ({ date: day.date, plan: plans.find((p) => p.day === day.planDay) || null, sched: day }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  if (!realDate(trip?.departure) || !plans.length) return [];
  return plans.map((plan, i) => ({ date: addDays(trip.departure, i), plan, sched: null }));
}

/** Which base a numbered day sleeps at, by counting nights through them. */
function baseFor(trip, dayNumber) {
  let night = 0;
  for (const base of trip.itinerary?.basecamps || []) {
    night += Math.max(1, Number(base.nights) || 1);
    if (dayNumber <= night) return base.name || null;
  }
  return null;
}

const tripTitle = (trip) => trip.title || trip.itinerary?.title || trip.destination || "Trip";

/**
 * The whole trip as an .ics, or null when it has no dates to put anywhere.
 *
 * `timeZone` is where the person is - the same zone that decides what day
 * "today" is - and only matters for the timed events, and only when the
 * schedule does not know the place's own zone: its clock times are read off
 * the local light, so 09:00 in Tokyo is 09:00 in Tokyo. All-day events are
 * plain dates and mean the same day everywhere.
 *
 * `note` is anything they wrote on the trip themselves, which goes in every
 * description since it is theirs and the calendar is where they will look.
 */
export function tripToIcs(trip, { now = new Date(), timeZone = null, note = "" } = {}) {
  const days = calendarDays(trip);
  if (!days.length) return null;

  const title = tripTitle(trip);
  const where = trip.destination || trip.itinerary?.destination || "";
  const bases = (trip.itinerary?.basecamps || []).map((b) => b.name).filter(Boolean);
  const mine = String(note || "").trim();
  const s = trip.schedule && !trip.schedule.stale ? trip.schedule : null;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Path Finder//Trip//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(title)}`,
  ];
  if (timeZone) lines.push(`X-WR-TIMEZONE:${esc(timeZone)}`);

  const event = (uid, props) => lines.push(
    "BEGIN:VEVENT",
    `UID:${uid}@path-finder`,
    `DTSTAMP:${stamp(now)}`,
    ...props,
    // Free, not busy: this is a plan to look at, and blocking somebody's
    // free/busy for a suggested start time is not the app's to do.
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  );
  const description = (body) => {
    const all = [...body];
    if (mine) all.push("", `Your note: ${mine}`);
    return `DESCRIPTION:${esc(all.join("\n"))}`;
  };

  // The trip, end to end.
  const first = days[0].date;
  const last = days.at(-1).date;
  const head = [title !== where && where ? `${title} — ${where}` : title];
  if (trip.itinerary?.headline) head.push(trip.itinerary.headline);
  if (bases.length) head.push(`Staying in: ${bases.join(", ")}`);
  event(`${trip.id}-trip`, [
    `DTSTART;VALUE=DATE:${dateValue(first)}`,
    // An all-day event ends on the day after the one it covers.
    `DTEND;VALUE=DATE:${dateValue(addDays(last, 1))}`,
    `SUMMARY:${esc(title)}`,
    ...(where ? [`LOCATION:${esc(where)}`] : []),
    description(head),
  ]);

  for (const { date, plan, sched } of days) {
    const dayNo = plan?.day ?? null;
    const theme = plan?.theme || (dayNo ? `Day ${dayNo}` : "On the trip");
    const base = dayNo ? baseFor(trip, dayNo) : null;
    const place = [base, where].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ");

    const body = [title];
    if (base) body.push(`Staying in ${base}`);
    if (sched?.start) body.push(`Start around ${sched.start}.`);
    if (sched?.why) body.push(sched.why);
    for (const part of PARTS) {
      const written = plan?.[part];
      if (written?.title) body.push(`${PART_LABEL[part]}: ${written.title}`);
    }
    if (plan?.backup) body.push(sched?.useBackup ? `Backup plan: ${plan.backup}` : `If it falls apart: ${plan.backup}`);

    const w = sched?.weather;
    if (w && w.high !== null && w.high !== undefined) {
      const basis = s?.basis === "forecast" ? "forecast" : `usual for the date over ${s?.years} years`;
      body.push(`Weather (${basis}): ${w.summary}, ${w.low}–${w.high}°C.`);
    }
    const l = sched?.light;
    if (l) body.push(l.polar ? `Light: ${l.polar}.` : `Light: ${l.firstLight}–${l.lastLight}.`);

    // Same id as every earlier version of this file gave the same date.
    event(`${trip.id}-${date}`, [
      `DTSTART;VALUE=DATE:${dateValue(date)}`,
      `DTEND;VALUE=DATE:${dateValue(addDays(date, 1))}`,
      `SUMMARY:${esc(`${title} — ${theme}`)}`,
      ...(place ? [`LOCATION:${esc(place)}`] : []),
      description(body),
    ]);

    // Anything the schedule gave a time, at that time.
    for (const slot of sched?.slots || []) {
      if (!CLOCK.test(slot.at || "")) continue;
      const written = plan?.[slot.slot];
      const what = written?.title || PART_LABEL[slot.slot] || slot.slot;
      const start = wallToUtc(date, slot.at, s?.timezone || timeZone);
      const detail = [title, `${theme}, ${PART_LABEL[slot.slot] || slot.slot}`];
      if (written?.detail) detail.push(written.detail);
      if (slot.note) detail.push(slot.note);
      event(`${trip.id}-${date}-${slot.slot}`, [
        `DTSTART:${utcValue(start)}`,
        // The schedule says when to start, not when to stop; an hour holds
        // the place without pretending to know.
        "DURATION:PT1H",
        `SUMMARY:${esc(what)}`,
        ...(place ? [`LOCATION:${esc(place)}`] : []),
        description(detail),
      ]);
    }
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}

/**
 * Every dated trip in one calendar file, with the bookings still to make on
 * the day each has to be made by.
 *
 * One file per trip meant a download per trip, and the deadlines that decide
 * whether a trip happens were in none of them. The events keep the same IDs
 * the single-trip file uses, so importing this after one of those, or again
 * after a change, updates rather than doubles.
 *
 * @param {{ trip: any, note?: string, bookings?: any[] }[]} entries
 * @param {{ now?: Date, timeZone?: string|null }} [opts]
 */
export function tripsToIcs(entries, { now = new Date(), timeZone = null } = {}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Path Finder//Trips//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Path Finder trips",
  ];
  if (timeZone) lines.push(`X-WR-TIMEZONE:${esc(timeZone)}`);
  let any = false;
  for (const { trip, note = "", bookings = [] } of entries) {
    const one = tripToIcs(trip, { now, timeZone, note });
    if (!one) continue;
    any = true;
    // Its events, as they are: everything between the calendar's own lines.
    const body = one.split(CRLF);
    const from = body.indexOf("BEGIN:VEVENT");
    const to = body.lastIndexOf("END:VEVENT");
    if (from >= 0 && to >= from) lines.push(...body.slice(from, to + 1));
    const title = tripTitle(trip);
    for (const b of bookings.filter((x) => x.deadline && !x.bookedAt)) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:${trip.id}-book-${b.key}@path-finder`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART;VALUE=DATE:${dateValue(b.deadline)}`,
        `DTEND;VALUE=DATE:${dateValue(addDays(b.deadline, 1))}`,
        fold(`SUMMARY:${esc(`${b.kind === "permit" ? "Permit" : "Book"} by today: ${b.item}`)}`),
        fold(`DESCRIPTION:${esc([title, b.whenToBook ? `Needed ${b.whenToBook}.` : "", b.note || ""].filter(Boolean).join("\n"))}`),
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
    }
  }
  if (!any) return null;
  lines.push("END:VCALENDAR");
  return lines.map((l) => (l.includes(CRLF) ? l : fold(l))).join(CRLF) + CRLF;
}
