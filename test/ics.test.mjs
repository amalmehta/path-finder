// A trip, written back to the calendar it was read from.
//
// The format is fussy in ways that only show up in somebody else's calendar
// app, so the awkward parts - folding at 75 octets, escaping, an all-day
// event ending the day after it covers, a time in the right zone, an id that
// is the same next time - are pinned here rather than discovered when an
// import silently drops half a trip or lays a second copy over the first.
import assert from "node:assert/strict";
import { tripToIcs, tripsToIcs, calendarDays, esc, fold, wallToUtc } from "../server/ics.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const TRIP = {
  id: "abc-123",
  title: "Wind and the southern isle",
  destination: "Suðuroy",
  itinerary: {
    headline: "Three days at the bottom of the Faroes.",
    basecamps: [{ name: "Tvøroyri", nights: 1 }, { name: "Vágur", nights: 2 }],
    days: [
      { day: 1, theme: "Arrive, walk out of town", backup: "Stay in and read if it blows.",
        morning: { title: "Vágar to Tórshavn on bus 300" },
        afternoon: { title: "One unstructured afternoon on foot" },
        evening: { title: "Sit still" },
        meal: { title: "Fish, at the harbour" } },
      { day: 2, theme: "The ridge", backup: "The museum instead.",
        morning: { title: "Up the ridge", detail: "Four hours, steep at the top." } },
    ],
  },
  schedule: {
    basis: "normals",
    years: 10,
    days: [
      { date: "2027-09-22", planDay: 2, why: "The only dry one.", start: "06:40", useBackup: false,
        slots: [{ slot: "morning", at: "06:40", note: "Low tide at seven; the crossing needs it." }],
        weather: { summary: "clear", low: 6.3, high: 11.6, rainChance: 30 },
        light: { firstLight: "05:48", lastLight: "20:03", polar: null } },
      { date: "2027-09-23", planDay: 1, why: "", start: "", useBackup: true, slots: [],
        weather: { summary: "heavy rain", low: 6.2, high: 11.4, rainChance: 90 },
        light: { firstLight: "05:51", lastLight: "19:59", polar: null } },
    ],
  },
};

const NOW = new Date("2026-10-21T12:00:00Z");
const ics = (trip = TRIP, opts = {}) => tripToIcs(trip, { now: NOW, timeZone: "Europe/London", ...opts });
const lines = (text) => text.split("\r\n");
// Put folded continuation lines back together, the way a reader does.
const unfold = (text) => text.replace(/\r\n /g, "");
const events = (text) => unfold(text).split("BEGIN:VEVENT").slice(1).map((b) => b.split("END:VEVENT")[0]);
const prop = (block, name) => (new RegExp(`^${name}[;:](.*)$`, "m").exec(block) || [])[1];
const uids = (text) => events(text).map((e) => prop(e, "UID"));

// --- undated trips ---------------------------------------------------------

test("a trip with no dates has no calendar to give", () => {
  assert.equal(tripToIcs({ id: "x", destination: "Nowhere" }), null);
  assert.equal(tripToIcs({ id: "x", schedule: { days: [] }, itinerary: TRIP.itinerary }), null, "an empty schedule and no departure");
  assert.equal(tripToIcs({ ...TRIP, schedule: null, departure: null }), null, "a plan with no departure");
  assert.equal(tripToIcs({ ...TRIP, schedule: null, departure: "2027-02-31" }), null, "nor an impossible one");
  assert.deepEqual(calendarDays({ ...TRIP, schedule: null }), []);
});

test("a schedule built against an older plan is not trusted for dates", () => {
  const stale = { ...TRIP, schedule: { ...TRIP.schedule, stale: true } };
  assert.equal(tripToIcs(stale), null, "and with no departure that leaves nothing");
  const out = ics({ ...stale, departure: "2027-03-30" });
  assert.match(out, /DTSTART;VALUE=DATE:20270330/, "the plan from the departure instead");
  assert.doesNotMatch(out, /20270922/);
});

// --- shape -----------------------------------------------------------------

test("it is a calendar: the trip, a day an event, and a timed one per time", () => {
  const out = ics();
  const ls = lines(out);
  assert.equal(ls[0], "BEGIN:VCALENDAR");
  assert.equal(ls.at(-2), "END:VCALENDAR");
  assert.equal(out.endsWith("\r\n"), true, "and ends with a line break, as the format wants");
  // 1 for the span, 2 days, 1 slot with a time.
  assert.equal(events(out).length, 4);
  assert.equal((out.match(/END:VEVENT/g) || []).length, 4);
});

test("every line ends CRLF, which is not optional in this format", () => {
  assert.equal(/[^\r]\n/.test(ics()), false, "no bare newline anywhere");
});

test("one all-day event covers the whole trip, ending the day after", () => {
  const [span] = events(ics());
  assert.equal(prop(span, "UID"), "abc-123-trip@path-finder");
  assert.equal(prop(span, "DTSTART"), "VALUE=DATE:20270922");
  assert.equal(prop(span, "DTEND"), "VALUE=DATE:20270924");
  assert.equal(prop(span, "SUMMARY"), "Wind and the southern isle");
  assert.equal(prop(span, "LOCATION"), "Suðuroy");
  assert.match(prop(span, "DESCRIPTION"), /Staying in: Tvøroyri\\, Vágur/, "with where they sleep");
});

test("the span runs first day to last even when the schedule is out of order", () => {
  const shuffled = { ...TRIP, schedule: { ...TRIP.schedule, days: [...TRIP.schedule.days].reverse() } };
  const [span] = events(ics(shuffled));
  assert.equal(prop(span, "DTSTART"), "VALUE=DATE:20270922");
  assert.equal(prop(span, "DTEND"), "VALUE=DATE:20270924");
});

test("each day is an all-day event on its own date", () => {
  const days = events(ics()).filter((e) => /VALUE=DATE/.test(e) && !/-trip@/.test(prop(e, "UID")));
  assert.deepEqual(days.map((e) => prop(e, "DTSTART")), ["VALUE=DATE:20270922", "VALUE=DATE:20270923"]);
  assert.deepEqual(days.map((e) => prop(e, "DTEND")), ["VALUE=DATE:20270923", "VALUE=DATE:20270924"]);
});

test("a month boundary rolls over properly", () => {
  const trip = { ...TRIP, schedule: { ...TRIP.schedule, days: [{ ...TRIP.schedule.days[1], date: "2027-09-30" }] } };
  assert.match(unfold(ics(trip)), /DTEND;VALUE=DATE:20271001/);
});

test("each day is named for the trip and what that day is, where it is", () => {
  const out = unfold(ics());
  assert.match(out, /SUMMARY:Wind and the southern isle — The ridge/);
  assert.match(out, /SUMMARY:Wind and the southern isle — Arrive\\, walk out of town/, "and the comma is escaped");
  assert.match(out, /LOCATION:Vágur\\, Suðuroy/, "day 2 sleeps at the second base");
  assert.match(out, /LOCATION:Tvøroyri\\, Suðuroy/, "day 1 at the first");
});

test("the reasoning travels with it", () => {
  const out = unfold(ics());
  assert.match(out, /Start around 06:40/);
  assert.match(out, /The only dry one/);
  assert.match(out, /Low tide at seven/);
  assert.match(out, /Morning: Up the ridge/);
  assert.match(out, /Four hours\\, steep at the top/, "the timed event carries the plan's own detail");
});

test("the weather says which kind of weather it is", () => {
  assert.match(unfold(ics()), /usual for the date over 10 years/);
  const forecast = { ...TRIP, schedule: { ...TRIP.schedule, basis: "forecast" } };
  assert.match(unfold(ics(forecast)), /Weather \(forecast\)/);
});

test("a day using its backup says so", () => {
  assert.match(unfold(ics()), /Backup plan: Stay in and read if it blows\./);
});

test("their own note goes in every description", () => {
  const out = ics(TRIP, { note: "Ask Jógvan about the boat; bring cash." });
  for (const e of events(out)) assert.match(prop(e, "DESCRIPTION"), /Your note: Ask Jógvan about the boat\\; bring cash\./);
  assert.doesNotMatch(unfold(ics()), /Your note/, "and nothing when there is none");
});

// --- escaping and folding --------------------------------------------------

test("the four characters a text value cannot carry raw are escaped", () => {
  assert.equal(esc("a\\b"), "a\\\\b", "backslash");
  assert.equal(esc("a;b"), "a\\;b", "semicolon");
  assert.equal(esc("a,b"), "a\\,b", "comma");
  assert.equal(esc("a\nb"), "a\\nb", "newline");
  assert.equal(esc("a\r\nb"), "a\\nb", "CRLF is one break, not two");
  assert.equal(esc("a\rb"), "a\\nb", "a lone CR too, or it ends the line early");
  assert.equal(esc("\\;"), "\\\\\\;", "backslash first, so the ones added aren't doubled");
  assert.equal(esc("a\u0000b\u0007c\td"), "abc\td", "control characters go; a tab may stay");
  assert.equal(esc(null), "");
});

test("escaping holds in the file itself", () => {
  const nasty = { ...TRIP, title: "Bodø; Lofoten, \\ and\nback" };
  const summary = unfold(ics(nasty)).split("\r\n").find((l) => l.startsWith("SUMMARY:"));
  assert.equal(summary, "SUMMARY:Bodø\\; Lofoten\\, \\\\ and\\nback");
});

test("newlines inside a description are escaped, not left to break the file", () => {
  const desc = unfold(ics()).split("\r\n").filter((l) => l.startsWith("DESCRIPTION:"));
  assert.ok(desc.length >= 3);
  for (const d of desc) assert.equal(d.includes("\n"), false);
  assert.match(desc[1], /\\n/, "with escaped breaks in it");
});

test("long lines are folded at 75 octets, counted as bytes", () => {
  // A name with accents is shorter in characters than in bytes, and folding
  // by character count produces a file some calendars refuse.
  const long = { ...TRIP, title: "Tórshavn and the Streymoy ridge above Kollafjørður, in the rain" };
  const out = ics(long);
  for (const line of lines(out)) {
    assert.ok(Buffer.from(line, "utf8").length <= 75, `${Buffer.from(line, "utf8").length} octets: ${line.slice(0, 50)}`);
  }
  assert.match(unfold(out), /Tórshavn and the Streymoy ridge above Kollafjørður/, "and it still reads back whole");
});

test("a fold continues with exactly one space, and short lines are left alone", () => {
  assert.equal(fold("SUMMARY:short"), "SUMMARY:short");
  const folded = fold(`DESCRIPTION:${"x".repeat(200)}`);
  const parts = folded.split("\r\n");
  assert.equal(Buffer.byteLength(parts[0]), 75);
  for (const p of parts.slice(1)) assert.match(p, /^ x/);
  assert.equal(folded.replace(/\r\n /g, ""), `DESCRIPTION:${"x".repeat(200)}`);
});

test("folding never splits a character in half", () => {
  const out = ics({ ...TRIP, title: "ø".repeat(90) });
  assert.equal(out.includes("�"), false, "no replacement characters");
  assert.match(unfold(out), new RegExp("ø".repeat(90)));
});

// --- time zones ------------------------------------------------------------

test("a time is the person's wall clock, written in UTC", () => {
  const timed = (zone) => events(ics(TRIP, { timeZone: zone })).find((e) => /-morning@/.test(prop(e, "UID")));
  // 22 September 2027: London is on BST, Los Angeles on PDT, Kolkata never moves.
  assert.equal(prop(timed("Europe/London"), "DTSTART"), "20270922T054000Z");
  assert.equal(prop(timed("America/Los_Angeles"), "DTSTART"), "20270922T134000Z");
  assert.equal(prop(timed("Asia/Kolkata"), "DTSTART"), "20270922T011000Z");
  assert.equal(prop(timed("Europe/London"), "DURATION"), "PT1H");
  assert.match(ics(TRIP, { timeZone: "America/Los_Angeles" }), /X-WR-TIMEZONE:America\/Los_Angeles/);
});

test("the zone's daylight saving on that date is used, not today's", () => {
  // Same 09:00 in New York either side of the spring change.
  assert.equal(new Date(wallToUtc("2027-03-13", "09:00", "America/New_York")).toISOString(), "2027-03-13T14:00:00.000Z");
  assert.equal(new Date(wallToUtc("2027-03-15", "09:00", "America/New_York")).toISOString(), "2027-03-15T13:00:00.000Z");
  // Late evening behind UTC lands on the next UTC day, and must.
  assert.equal(new Date(wallToUtc("2027-09-22", "21:30", "America/Los_Angeles")).toISOString(), "2027-09-23T04:30:00.000Z");
});

test("all-day events are plain dates whatever the zone", () => {
  // A day is the day wherever you are; shifting it by an offset is the bug
  // the rest of the app has spent so long getting rid of.
  const all = (zone) => events(ics(TRIP, { timeZone: zone })).filter((e) => /VALUE=DATE/.test(e)).map((e) => prop(e, "DTSTART"));
  assert.deepEqual(all("Pacific/Kiritimati"), all("Pacific/Pago_Pago"));
});

test("a slot with no clock time, or a bad one, gets no timed event", () => {
  const trip = JSON.parse(JSON.stringify(TRIP));
  trip.schedule.days[0].slots = [{ slot: "morning", at: "" }, { slot: "evening", at: "25:00" }];
  assert.equal(events(ics(trip)).filter((e) => !/VALUE=DATE/.test(e)).length, 0);
});

// --- ids -------------------------------------------------------------------

test("every event has a stable id, so re-importing updates rather than duplicates", () => {
  const first = ics(TRIP, { now: new Date("2026-01-01T00:00:00Z") });
  const later = ics(TRIP, { now: new Date("2027-06-01T08:00:00Z"), timeZone: "Asia/Tokyo" });
  assert.deepEqual(uids(first), uids(later), "made months apart, in another zone, the ids are the same");
  assert.equal(new Set(uids(first)).size, uids(first).length, "and they differ from each other");
  assert.deepEqual(uids(first), [
    "abc-123-trip@path-finder",
    "abc-123-2027-09-22@path-finder",
    "abc-123-2027-09-22-morning@path-finder",
    "abc-123-2027-09-23@path-finder",
  ]);
});

test("ids are the trip's and the date's, so the plan and the schedule for a date share one", () => {
  // Imported from the plan first, then again once scheduled: the same day
  // updates rather than appearing twice.
  const planned = ics({ ...TRIP, schedule: null, departure: "2027-09-22" });
  const scheduled = ics();
  assert.ok(uids(planned).includes("abc-123-2027-09-22@path-finder"));
  assert.ok(uids(scheduled).includes("abc-123-2027-09-22@path-finder"));
  assert.equal(uids(planned)[0], uids(scheduled)[0], "and the span keeps its id when its dates move");
});

test("a trip with a date and no schedule still goes into the calendar, a day an event", () => {
  const out = ics({ ...TRIP, schedule: null, departure: "2027-03-30" });
  assert.equal(events(out).length, 1 + TRIP.itinerary.days.length, "the span and one per planned day");
  assert.match(out, /DTSTART;VALUE=DATE:20270330/);
  assert.match(out, /DTSTART;VALUE=DATE:20270331/, "the next day after it");
  assert.match(unfold(out), /Morning: Vágar to Tórshavn on bus 300/);
  assert.match(unfold(out), /If it falls apart: Stay in and read/);
});

test("every dated trip in one file, with each booking on the day it is due", () => {
  const other = { ...TRIP, id: "trip-2", title: "Second trip" };
  const text = tripsToIcs([
    { trip: TRIP, bookings: [{ key: "ferry", item: "Ferry car space", kind: "booking", deadline: "2027-07-01", whenToBook: "2 months", bookedAt: null },
      { key: "done", item: "Already done", kind: "booking", deadline: "2027-06-01", bookedAt: "2027-01-01" }] },
    { trip: other, bookings: [{ key: "permit", item: "Ridge permit", kind: "permit", deadline: "2027-08-01", bookedAt: null }] },
    { trip: { id: "undated", destination: "Nowhere" } },
  ], { now: NOW, timeZone: "Europe/London" });
  assert.equal((text.match(/BEGIN:VCALENDAR/g) || []).length, 1, "one calendar");
  assert.match(text, /X-WR-CALNAME:Path Finder trips/);
  assert.match(text, new RegExp(`UID:${TRIP.id}-trip@path-finder`), "the same IDs the single-trip file uses");
  assert.match(text, /UID:trip-2-trip@path-finder/);
  assert.match(text, /SUMMARY:Book by today: Ferry car space/);
  assert.match(text, /DTSTART;VALUE=DATE:20270701/);
  assert.match(text, /SUMMARY:Permit by today: Ridge permit/);
  assert.doesNotMatch(text, /Already done/, "nothing already booked");
  assert.ok(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "folded to the line limit");
});

test("no dated trip, no file", () => {
  assert.equal(tripsToIcs([{ trip: { id: "x", destination: "Nowhere" } }]), null);
});

console.log(failures ? `\n${failures} failing\n` : "\nics: all good\n");
process.exit(failures ? 1 : 0);
