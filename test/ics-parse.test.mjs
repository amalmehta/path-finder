// The exported calendar, read back by somebody else's parser.
//
// ics.test.mjs pins the file line by line, which only proves it says what we
// meant. This hands a multi-day trip to ical.js - the parser Thunderbird uses
// - and checks that what comes out is the trip: every event, at the right
// moment, with nothing floating and nothing missing that the spec requires.
import assert from "node:assert/strict";
import ICAL from "ical.js";
import { tripToIcs } from "../server/ics.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

// Three days in Kyoto, scheduled out of plan order, with a time on most of
// them and a place name and note that need escaping.
const TRIP = {
  id: "kyoto-7",
  title: "Temples, early",
  destination: "Kyoto",
  itinerary: {
    headline: "Get to everything before the coaches do.",
    basecamps: [{ name: "Higashiyama", nights: 2 }, { name: "Arashiyama", nights: 1 }],
    days: [
      { day: 1, theme: "East side", morning: { title: "Kiyomizu-dera at opening", detail: "Gate opens 06:00; go up Sannenzaka, not the main road." },
        evening: { title: "Gion, walking" }, meal: { title: "Kaiseki; booked" } },
      { day: 2, theme: "Fushimi Inari", morning: { title: "The whole mountain", detail: "Two and a half hours to the top and back." } },
      { day: 3, theme: "Bamboo, then out", morning: { title: "Arashiyama grove" }, afternoon: { title: "Train to Osaka, Kansai" } },
    ],
  },
  schedule: {
    basis: "forecast",
    timezone: "Asia/Tokyo",
    days: [
      { date: "2027-04-05", planDay: 1, start: "06:00", why: "Clear and cool.",
        slots: [{ slot: "morning", at: "06:00" }, { slot: "evening", at: "18:30", note: "Lanterns come on about now." }],
        weather: { summary: "clear", low: 8, high: 17 }, light: { firstLight: "05:16", lastLight: "18:39", polar: null } },
      { date: "2027-04-06", planDay: 3, start: "07:30", why: "", slots: [{ slot: "morning", at: "07:30" }, { slot: "afternoon", at: "14:00" }] },
      { date: "2027-04-07", planDay: 2, start: "05:45", why: "Rain after noon.", slots: [{ slot: "morning", at: "05:45" }] },
    ],
  },
};

const NOW = new Date("2026-10-21T12:00:00Z");
// The person is in London; the schedule's times are Kyoto's, and win.
const text = tripToIcs(TRIP, { now: NOW, timeZone: "Europe/London", note: "Rail pass in the blue folder." });
const cal = new ICAL.Component(ICAL.parse(text));
const vevents = cal.getAllSubcomponents("vevent");
const byUid = Object.fromEntries(vevents.map((v) => [v.getFirstPropertyValue("uid"), new ICAL.Event(v)]));
const utc = (ev) => ev.startDate.toJSDate().toISOString();

test("it parses as one calendar with the properties the spec requires", () => {
  assert.equal(cal.name, "vcalendar");
  assert.equal(cal.getFirstPropertyValue("version"), "2.0");
  assert.ok(cal.getFirstPropertyValue("prodid"));
  for (const v of vevents) {
    assert.ok(v.getFirstPropertyValue("uid"), "every event has a UID");
    assert.ok(v.getFirstPropertyValue("dtstamp"), "and a DTSTAMP");
    assert.ok(v.getFirstPropertyValue("summary"), "and a summary");
  }
});

test("it holds the trip, each day, and each timed activity", () => {
  // 1 span + 3 days + 5 timed slots.
  assert.equal(vevents.length, 9);
  assert.deepEqual(Object.keys(byUid).sort(), [
    "kyoto-7-2027-04-05-evening@path-finder",
    "kyoto-7-2027-04-05-morning@path-finder",
    "kyoto-7-2027-04-05@path-finder",
    "kyoto-7-2027-04-06-afternoon@path-finder",
    "kyoto-7-2027-04-06-morning@path-finder",
    "kyoto-7-2027-04-06@path-finder",
    "kyoto-7-2027-04-07-morning@path-finder",
    "kyoto-7-2027-04-07@path-finder",
    "kyoto-7-trip@path-finder",
  ]);
});

test("the trip and its days are all-day events on the right dates", () => {
  const span = byUid["kyoto-7-trip@path-finder"];
  assert.equal(span.startDate.isDate, true);
  assert.equal(span.startDate.toString(), "2027-04-05");
  assert.equal(span.endDate.toString(), "2027-04-08", "DTEND is exclusive");
  assert.equal(byUid["kyoto-7-2027-04-06@path-finder"].summary, "Temples, early — Bamboo, then out");
});

test("no timed event floats: each is an absolute moment in the place's own zone", () => {
  const timed = vevents.filter((v) => !v.getFirstPropertyValue("dtstart").isDate);
  assert.equal(timed.length, 5);
  for (const v of timed) {
    const start = v.getFirstPropertyValue("dtstart");
    assert.ok(start.zone === ICAL.Timezone.utcTimezone || v.getFirstProperty("dtstart").getParameter("tzid"),
      `${v.getFirstPropertyValue("uid")} is UTC or carries a TZID`);
  }
  // Kyoto is UTC+9 all year.
  assert.equal(utc(byUid["kyoto-7-2027-04-05-morning@path-finder"]), "2027-04-04T21:00:00.000Z");
  assert.equal(utc(byUid["kyoto-7-2027-04-05-evening@path-finder"]), "2027-04-05T09:30:00.000Z");
  assert.equal(utc(byUid["kyoto-7-2027-04-07-morning@path-finder"]), "2027-04-06T20:45:00.000Z");
  const ev = byUid["kyoto-7-2027-04-06-afternoon@path-finder"];
  assert.equal(ev.endDate.toJSDate() - ev.startDate.toJSDate(), 60 * 60 * 1000, "an hour long");
});

test("activities carry their name, location and notes, unescaped on the way back", () => {
  const morning = byUid["kyoto-7-2027-04-05-morning@path-finder"];
  assert.equal(morning.summary, "Kiyomizu-dera at opening");
  assert.equal(morning.location, "Higashiyama, Kyoto");
  assert.match(morning.description, /Gate opens 06:00; go up Sannenzaka, not the main road\./);
  assert.match(morning.description, /Your note: Rail pass in the blue folder\./);
  assert.match(byUid["kyoto-7-2027-04-05-evening@path-finder"].description, /Lanterns come on about now\./);
  assert.equal(byUid["kyoto-7-2027-04-06-afternoon@path-finder"].summary, "Train to Osaka, Kansai");
  // Plan day 3 sleeps at the second base, though it is scheduled second.
  assert.equal(byUid["kyoto-7-2027-04-06-morning@path-finder"].location, "Arashiyama, Kyoto");
});

test("exporting again later gives the same UIDs, so a re-import updates", () => {
  const again = new ICAL.Component(ICAL.parse(tripToIcs(TRIP, { now: new Date("2027-03-01T00:00:00Z"), timeZone: "America/New_York" })));
  const ids = again.getAllSubcomponents("vevent").map((v) => v.getFirstPropertyValue("uid"));
  assert.deepEqual(ids, vevents.map((v) => v.getFirstPropertyValue("uid")));
  assert.equal(utc(new ICAL.Event(again.getAllSubcomponents("vevent")[2])), utc(new ICAL.Event(vevents[2])), "and the same moments");
});

console.log(failures ? `\n${failures} failing\n` : "\nics-parse: all good\n");
process.exit(failures ? 1 : 0);
