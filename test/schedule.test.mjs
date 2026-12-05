// A plan laid onto dates and clocks, at the edges.
//
// Overlaps, things that run past midnight, a person in one zone planning a
// trip in another, days with nothing in them, a trip one day long, and input
// that is simply wrong. Each is a way a schedule can come out looking fine
// and be a day or an hour off, which nobody notices until they are there.
import assert from "node:assert/strict";
import { placeDays } from "../server/schedule.js";
import { parseIcs, awayBlocks, dayLoad, freeWindows } from "../server/calendar.js";
import { tripToIcs, calendarDays, wallToUtc } from "../server/ics.js";
import { datesOf } from "../server/weather.js";
import { daysThrough, daysBetween } from "../server/days.js";
import { withZone } from "../server/context.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const PLAN = [
  { day: 1, theme: "Arrive", backup: "Read" },
  { day: 2, theme: "Ridge", backup: "" },
  { day: 3, theme: "Boat" },
];
const DATES = ["2027-06-07", "2027-06-08", "2027-06-09"];
const planDayOn = (byDate) => [...byDate].map(([d, v]) => [d, v?.planDay ?? null]);

const ics = (...events) => [
  "BEGIN:VCALENDAR",
  ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]),
  "END:VCALENDAR",
].join("\r\n");

const vevents = (text) => text.split("BEGIN:VEVENT").slice(1).map((b) => b.split("END:VEVENT")[0]);
const field = (block, name) => new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, "m").exec(block)?.[1]?.trim() ?? null;

// --- overlapping ---------------------------------------------------------

test("two rows on one date: the first keeps it, the other day still lands", () => {
  const byDate = placeDays({
    dates: DATES, planDays: PLAN,
    rows: [
      { date: "2027-06-07", planDay: 2, why: "first" },
      { date: "2027-06-07", planDay: 3, why: "second" },
    ],
  });
  assert.equal(byDate.get("2027-06-07").planDay, 2);
  assert.equal(byDate.get("2027-06-07").why, "first");
  assert.deepEqual(planDayOn(byDate), [["2027-06-07", 2], ["2027-06-08", 1], ["2027-06-09", 3]]);
});

test("two slots of the same name on one day are one slot, not two clashing events", () => {
  const byDate = placeDays({
    dates: DATES, planDays: PLAN,
    rows: [{ date: "2027-06-07", planDay: 1, slots: [
      { slot: "morning", at: "07:00" }, { slot: "morning", at: "09:30" }, { slot: "evening", at: "19:00" },
    ] }],
  });
  const slots = byDate.get("2027-06-07").slots;
  assert.deepEqual(slots.map((s) => s.slot), ["morning", "evening"]);
  assert.equal(slots[0].at, "07:00", "the first answer is kept");
});

test("overlapping away blocks leave no window inside either", () => {
  const events = parseIcs(ics(
    ["DTSTART;VALUE=DATE:20270110", "DTEND;VALUE=DATE:20270115", "SUMMARY:A"],
    ["DTSTART;VALUE=DATE:20270113", "DTEND;VALUE=DATE:20270120", "SUMMARY:B"],
  ));
  const blocks = awayBlocks(events);
  assert.deepEqual(blocks.map((b) => [b.from, b.to, b.days]), [["2027-01-10", "2027-01-14", 5], ["2027-01-13", "2027-01-19", 7]]);
  const windows = freeWindows({ events, from: "2027-01-01", to: "2027-01-31", minDays: 1 });
  assert.deepEqual(windows.map((w) => [w.from, w.to]), [["2027-01-01", "2027-01-09"], ["2027-01-20", "2027-01-31"]]);
});

test("two timed events at the same hour both count toward the day", () => {
  const events = parseIcs(ics(
    ["DTSTART:20270112T100000", "DTEND:20270112T110000", "SUMMARY:One"],
    ["DTSTART:20270112T103000", "DTEND:20270112T113000", "SUMMARY:Two"],
  ));
  assert.deepEqual(dayLoad(events), { "2027-01-12": 2 });
});

// --- crossing midnight -----------------------------------------------------

test("a timed event that runs past midnight starts and ends on its own days", () => {
  const [e] = parseIcs(ics(["DTSTART:20270108T220000", "DTEND:20270109T020000", "SUMMARY:Late"]));
  assert.equal(e.start, "2027-01-08");
  assert.equal(e.end, "2027-01-09");
  assert.equal(e.allDay, false);
  assert.deepEqual(dayLoad([e]), { "2027-01-08": 1 }, "counted on the evening it began");
});

test("a UTC-stamped evening event is on the person's day, not tomorrow's", () => {
  // 19:00 Friday in California is 03:00 Saturday in UTC.
  const events = withZone("America/Los_Angeles", () =>
    parseIcs(ics(["DTSTART:20270109T030000Z", "DTEND:20270109T050000Z", "SUMMARY:Dinner"])));
  assert.equal(events[0].start, "2027-01-08");
  assert.equal(events[0].end, "2027-01-08");
});

test("a late slot becomes the right UTC moment, on the next UTC day", () => {
  assert.equal(iso(wallToUtc("2027-06-07", "23:30", "America/New_York")), "2027-06-08T03:30");
  assert.equal(iso(wallToUtc("2027-06-07", "00:30", "Pacific/Auckland")), "2027-06-06T12:30");
});

test("a slot near midnight is exported an hour long, into the next day", () => {
  const trip = {
    id: "t", title: "T", departure: "2027-06-07",
    itinerary: { days: [{ day: 1, theme: "Night", evening: { title: "Aurora" } }] },
    schedule: { timezone: "UTC", days: [{ date: "2027-06-07", planDay: 1, slots: [{ slot: "evening", at: "23:30" }] }] },
  };
  const timed = vevents(tripToIcs(trip, { now: new Date(0) })).find((b) => /DURATION/.test(b));
  assert.equal(field(timed, "DTSTART"), "20270607T233000Z");
  assert.equal(field(timed, "DURATION"), "PT1H");
});

// --- time zones -------------------------------------------------------------

test("the same clock time either side of a daylight-saving change", () => {
  assert.equal(iso(wallToUtc("2027-03-13", "09:00", "America/New_York")), "2027-03-13T14:00");
  assert.equal(iso(wallToUtc("2027-03-14", "09:00", "America/New_York")), "2027-03-14T13:00");
  assert.equal(iso(wallToUtc("2027-11-07", "09:00", "America/New_York")), "2027-11-07T14:00");
});

test("a clock time that does not exist moves forward, never back", () => {
  // 02:30 is skipped on 14 March in New York; it reads as 03:30 EDT.
  assert.equal(iso(wallToUtc("2027-03-14", "02:30", "America/New_York")), "2027-03-14T07:30");
});

test("a trip somewhere else keeps its times in that place's clock", () => {
  // Somebody in Los Angeles going to Tokyo: a 09:00 start is 09:00 in Tokyo.
  const trip = {
    id: "t", title: "T", departure: "2027-06-07",
    itinerary: { days: [{ day: 1, theme: "Temple", morning: { title: "Early" } }] },
    schedule: { timezone: "Asia/Tokyo", days: [{ date: "2027-06-07", planDay: 1, slots: [{ slot: "morning", at: "09:00" }] }] },
  };
  const out = tripToIcs(trip, { now: new Date(0), timeZone: "America/Los_Angeles" });
  const timed = vevents(out).find((b) => /DURATION/.test(b));
  assert.equal(field(timed, "DTSTART"), "20270607T000000Z");
});

test("with no zone for the place, the person's zone is used", () => {
  const trip = {
    id: "t", title: "T", departure: "2027-06-07",
    itinerary: { days: [{ day: 1, theme: "Walk" }] },
    schedule: { timezone: null, days: [{ date: "2027-06-07", planDay: 1, slots: [{ slot: "morning", at: "09:00" }] }] },
  };
  const timed = vevents(tripToIcs(trip, { now: new Date(0), timeZone: "Europe/London" })).find((b) => /DURATION/.test(b));
  assert.equal(field(timed, "DTSTART"), "20270607T080000Z");
});

test("all-day dates do not move with the zone", () => {
  const trip = { id: "t", title: "T", departure: "2027-06-07", itinerary: { days: [{ day: 1 }, { day: 2 }] } };
  for (const timeZone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", null]) {
    const starts = vevents(tripToIcs(trip, { now: new Date(0), timeZone })).map((b) => field(b, "DTSTART"));
    assert.deepEqual(starts, ["20270607", "20270607", "20270608"], String(timeZone));
  }
});

// --- empty days -------------------------------------------------------------

test("nothing placed by the model: every day still lands, in plan order", () => {
  for (const rows of [[], null, undefined]) {
    const byDate = placeDays({ dates: DATES, planDays: PLAN, rows });
    assert.deepEqual(planDayOn(byDate), [["2027-06-07", 1], ["2027-06-08", 2], ["2027-06-09", 3]]);
    assert.deepEqual(byDate.get("2027-06-07").slots, []);
  }
});

test("a day with nothing in it is still a day in the calendar, with no timed events", () => {
  const trip = {
    id: "t", title: "T", departure: "2027-06-07",
    itinerary: { days: [{ day: 1, theme: "Arrive" }, { day: 2 }] },
    schedule: { days: [
      { date: "2027-06-07", planDay: 1, slots: [] },
      { date: "2027-06-08", planDay: 2, slots: [{ slot: "morning", at: "" }] },
    ] },
  };
  const events = vevents(tripToIcs(trip, { now: new Date(0) }));
  assert.equal(events.length, 3, "the trip and two days");
  assert.ok(!events.some((b) => /DURATION/.test(b)), "a slot with no clock time is not a timed event");
  assert.equal(field(events[2], "SUMMARY"), "T — Day 2");
});

test("an empty schedule falls back to the plan, and an empty plan gives nothing", () => {
  const trip = { id: "t", departure: "2027-06-07", itinerary: { days: [{ day: 1 }] }, schedule: { days: [] } };
  assert.deepEqual(calendarDays(trip).map((d) => d.date), ["2027-06-07"]);
  assert.deepEqual(calendarDays({ departure: "2027-06-07", itinerary: { days: [] } }), []);
  assert.equal(tripToIcs({ id: "t", departure: "2027-06-07", itinerary: { days: [] } }), null);
});

test("an empty calendar is one long window and no load", () => {
  assert.deepEqual(freeWindows({ events: [], from: "2027-01-01", to: "2027-01-10" }), [{ from: "2027-01-01", to: "2027-01-10", days: 10 }]);
  assert.deepEqual(dayLoad([]), {});
  assert.deepEqual(parseIcs(""), []);
});

// --- a single day -----------------------------------------------------------

test("a one-day trip covers exactly one date", () => {
  assert.deepEqual(datesOf("2027-06-07", 1), ["2027-06-07"]);
  assert.deepEqual(datesOf("2027-06-07", 0), ["2027-06-07"], "never shorter than a day");
  const byDate = placeDays({ dates: ["2027-06-07"], planDays: [PLAN[0]], rows: [{ date: "2027-06-07", planDay: 1, start: "06:40" }] });
  assert.deepEqual(planDayOn(byDate), [["2027-06-07", 1]]);
  assert.equal(byDate.get("2027-06-07").start, "06:40");
});

test("a one-day trip is an all-day event that ends the next day", () => {
  const trip = { id: "t", title: "T", departure: "2027-12-31", itinerary: { days: [{ day: 1 }] } };
  const [whole, day] = vevents(tripToIcs(trip, { now: new Date(0) }));
  assert.equal(field(whole, "DTSTART"), "20271231");
  assert.equal(field(whole, "DTEND"), "20280101", "across the year");
  assert.equal(field(day, "DTSTART"), "20271231");
});

test("a one-day away block is one day long", () => {
  const blocks = awayBlocks(parseIcs(ics(["DTSTART;VALUE=DATE:20270112", "DTEND;VALUE=DATE:20270113", "SUMMARY:Wedding"])));
  assert.deepEqual(blocks.map((b) => [b.from, b.to, b.days]), [["2027-01-12", "2027-01-12", 1]]);
});

// --- invalid input ----------------------------------------------------------

test("an event that ends before it starts is held to its start", () => {
  const [timed, allDay] = parseIcs(ics(
    ["DTSTART:20270112T100000", "DTEND:20270111T090000", "SUMMARY:Backwards"],
    ["DTSTART;VALUE=DATE:20270115", "DTEND;VALUE=DATE:20270110", "SUMMARY:Also backwards"],
  ));
  assert.equal(timed.end, "2027-01-12");
  assert.equal(allDay.end, "2027-01-15");
});

test("a span that ends before it starts has no days in it", () => {
  assert.deepEqual(daysThrough("2027-01-10", "2027-01-01"), []);
  assert.equal(daysBetween("2027-01-10", "2027-01-01"), -9);
  assert.deepEqual(freeWindows({ events: [], from: "2027-01-10", to: "2027-01-01", minDays: 1 }), []);
});

test("rows the model invented, or got wrong, are discarded", () => {
  const byDate = placeDays({
    dates: DATES, planDays: PLAN,
    rows: [
      { date: "1999-01-01", planDay: 1 },
      { date: "2027-06-07", planDay: 9 },
      { date: "2027-06-07", planDay: "not a day" },
      { date: "2027-06-08", planDay: "2", start: "25:00", useBackup: true,
        slots: [{ slot: "brunch", at: "10:00" }, { slot: "morning", at: "7am" }] },
    ],
  });
  assert.deepEqual(planDayOn(byDate), [["2027-06-07", 1], ["2027-06-08", 2], ["2027-06-09", 3]]);
  const two = byDate.get("2027-06-08");
  assert.equal(two.start, "", "an impossible clock is dropped");
  assert.equal(two.useBackup, false, "no backup to use");
  assert.deepEqual(two.slots, [{ slot: "morning", at: "", note: "" }]);
});

test("dates that are not dates give no days", () => {
  assert.deepEqual(datesOf("2027-13-01", 3), []);
  assert.deepEqual(datesOf("", 3), []);
  assert.deepEqual(calendarDays({ departure: "2027-02-31", itinerary: { days: [{ day: 1 }] } }), []);
  assert.deepEqual(
    calendarDays({ itinerary: { days: [{ day: 1 }] }, schedule: { days: [{ date: "2027-02-31", planDay: 1 }, { date: "nope", planDay: 1 }] } }),
    [],
  );
});

test("a malformed clock time on a slot is not exported", () => {
  const trip = {
    id: "t", title: "T", departure: "2027-06-07",
    itinerary: { days: [{ day: 1 }] },
    schedule: { days: [{ date: "2027-06-07", planDay: 1, slots: [{ slot: "morning", at: "24:00" }, { slot: "evening", at: "9:00" }] }] },
  };
  assert.ok(!/DURATION/.test(tripToIcs(trip, { now: new Date(0) })));
});

console.log(failures ? `\n${failures} failing` : "\nall passing");
if (failures) process.exit(1);
