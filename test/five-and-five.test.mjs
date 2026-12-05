// Trips taken read out of a Timeline export, learnings chosen for the trip,
// the feed's best fits, the Monday note, rooms on real nights, and the
// monthly limit. Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { readVisits, tripsFromVisits } = await import("../public/timeline.js");
const { learningsInUse, aboutTrip, LEARNINGS_IN_USE } = await import("../server/prompts.js");
const { cardFit } = await import("../public/lib.js");
const { weekNote } = await import("../server/reminders.js");
const { baseNights, staySearch, flightSearch } = await import("../server/booking.js");
const { addDays } = await import("../server/days.js");
const { overLimit, monthSpend } = await import("../server/spend.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nfive and five\n");

const home = { lat: 37.34, lng: -121.89 }; // San Jose

test("the phone's Timeline export: visits far from home joined into trips with a night in them", () => {
  const json = { semanticSegments: [
    { startTime: "2026-06-01T09:00:00.000-07:00", endTime: "2026-06-01T18:00:00.000-07:00", visit: { topCandidate: { placeLocation: { latLng: "37.3382°, -121.8863°" } } } },
    { startTime: "2026-06-03T10:00:00.000+01:00", endTime: "2026-06-04T09:00:00.000+01:00", visit: { topCandidate: { placeLocation: { latLng: "62.0107°, -6.7741°" } } } },
    { startTime: "2026-06-04T11:00:00.000+01:00", endTime: "2026-06-07T09:00:00.000+01:00", visit: { topCandidate: { placeLocation: { latLng: "61.5°, -6.8°" } } } },
    { timelinePath: [{ point: "1°, 1°" }] },
    { startTime: "2026-08-10T12:00:00.000-07:00", endTime: "2026-08-10T15:00:00.000-07:00", visit: { topCandidate: { placeLocation: { latLng: "38.58°, -121.49°" } } } },
  ] };
  const visits = readVisits(json);
  assert.equal(visits.length, 4, "visits only, paths left out");
  const trips = tripsFromVisits(visits, home);
  assert.equal(trips.length, 1, "the day trip to Sacramento is not a trip");
  const [t] = trips;
  assert.equal(t.start, "2026-06-03");
  assert.equal(t.end, "2026-06-07");
  assert.equal(t.days, 5);
  assert.equal(t.lat, 61.5, "placed where most of the time was spent");
  assert.ok(t.km > 7000);
});

test("Takeout's monthly files, with names, and the older bare list", () => {
  const takeout = { timelineObjects: [
    { placeVisit: { location: { latitudeE7: 678000000, longitudeE7: 129000000, name: "Værøy" }, duration: { startTimestamp: "2025-09-20T10:00:00Z", endTimestamp: "2025-09-24T08:00:00Z" } } },
    { activitySegment: {} },
  ] };
  const v = readVisits(takeout);
  assert.deepEqual(v.map((x) => x.name), ["Værøy"]);
  assert.equal(tripsFromVisits(v, home)[0].names[0], "Værøy");
  const bare = [{ startTime: "2025-01-01T00:00:00Z", endTime: "2025-01-03T00:00:00Z", visit: { topCandidate: { placeLocation: "geo:35.0,135.7" } } }];
  assert.equal(readVisits(bare).length, 1);
  assert.deepEqual(readVisits({ something: "else" }), []);
  assert.deepEqual(tripsFromVisits(v, null), [], "no home, no telling what was away");
});

test("two stays a week apart are two trips; newest first", () => {
  const v = [
    { lat: 64, lng: -21, start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z", name: "" },
    { lat: 64, lng: -21, start: "2026-01-12T00:00:00Z", end: "2026-01-14T00:00:00Z", name: "" },
  ];
  assert.deepEqual(tripsFromVisits(v, home).map((t) => t.start), ["2026-01-12", "2026-01-01"]);
});

test("learnings for a trip: some newest, and older ones that share its words", () => {
  const learnings = Array.from({ length: 60 }, (_, i) => ({ text: `Line ${i} about cities and museums`, at: `2026-09-${String((i % 28) + 1).padStart(2, "0")}` }));
  learnings[3] = { text: "Wants one clifftop seen at every hour, sea fog included", source: "Suðuroy" };
  learnings[7] = { text: "Ferries are part of the trip, not the gap between", source: "Lofoten" };
  const about = aboutTrip({ destination: "Værøy, Lofoten", card: { vibeTags: ["sea cliffs", "fog"] }, qa: [{ answer: "A week of ferries and clifftop walks" }] });
  const use = learningsInUse({ learnings }, about);
  assert.equal(use.length, LEARNINGS_IN_USE);
  assert.ok(use.includes(learnings[3]) && use.includes(learnings[7]), "the older apt lines come in");
  assert.ok(use.includes(learnings[59]), "the newest still do");
  assert.deepEqual(learningsInUse({ learnings }).slice(-1), [learnings[59]], "with nothing to match, the newest as before");
  assert.ok(!learningsInUse({ learnings }).includes(learnings[3]));
});

test("a feed card's fit: core, in season soon, like the plans; none for one dismissed or planned", () => {
  const card = { slug: "a", pitchAngle: "core", bestMonths: ["March"], vibeTags: ["sea cliffs", "fog"] };
  const base = { today: "2026-12-01", planWords: new Set(["cliffs"]) };
  assert.equal(cardFit(card, base), 1 + 2 + 2 + 1);
  assert.equal(cardFit({ ...card, pitchAngle: "stretch", bestMonths: ["December"] }, base), 1 + 0 + 0 + 1, "this month is too soon to book");
  assert.equal(cardFit(card, { ...base, skip: new Set(["a"]) }), 0);
  assert.equal(cardFit(card, { ...base, planned: new Set(["a"]) }), 0);
  assert.ok(cardFit(card, { ...base, saved: new Set(["a"]) }) > cardFit(card, base), "a kept one first");
});

test("the Monday note: leaving soon, to book this week, a date to choose, plans gone quiet", () => {
  const note = weekNote({
    due: [
      { tripId: "o", title: "O Circuit", items: [{ item: "Campsites", stage: "late", kind: "permit" }, { item: "Flights", stage: "month" }] },
      { tripId: "f", title: "Faroes", items: [{ item: "Choose a date", stage: "month", kind: "date" }] },
    ],
    untouched: 3,
    leaving: [],
  });
  assert.match(note.body, /To book this week: Campsites\./);
  assert.match(note.body, /Faroes needs a date chosen within the month\./);
  assert.match(note.body, /3 plans haven't been looked at in two months\./);
  assert.equal(note.tripId, "o", "a click opens what most needs doing");
  assert.equal(weekNote({ due: [], untouched: 0, leaving: [] }), null, "nothing to say, nothing said");
  assert.match(weekNote({ due: [], untouched: 0, leaving: [{ title: "Værøy", days: 1 }] }).body, /Værøy leaves in 1 day\./);
});

test("rooms on each base's own nights, and flights on the days, from the date or the offered one", () => {
  const nights = baseNights([{ name: "Bodø", nights: 1 }, { name: "Værøy", nights: 7 }, { name: "Bodø", nights: 1 }], "2027-09-20", addDays);
  assert.deepEqual(nights.map((n) => [n.checkin, n.checkout]), [["2027-09-20", "2027-09-21"], ["2027-09-21", "2027-09-28"], ["2027-09-28", "2027-09-29"]]);
  assert.match(staySearch({ place: "Værøy", checkin: "2027-09-21", checkout: "2027-09-28" }), /checkin=2027-09-21&checkout=2027-09-28$/);
  assert.doesNotMatch(staySearch({ place: "Værøy" }), /checkin/, "no dates, none made up");
  assert.doesNotMatch(staySearch({ place: "Værøy", checkin: "2027-09-28", checkout: "2027-09-21" }), /checkin/, "nor backwards ones");
  assert.match(decodeURIComponent(flightSearch({ from: "San Jose", to: "Bodø", out: "2027-09-20", back: "2027-09-29" })), /on 2027-09-20 returning 2027-09-29/);
  assert.match(decodeURIComponent(flightSearch({ from: "San Jose", to: "Bodø", month: "2027-09" })), /in September 2027/);
  assert.deepEqual(baseNights([{ name: "x", nights: 2 }], null, addDays), []);
});

test("a month's limit: nothing said under it, the reason and the day it lifts once reached", () => {
  const spend = { calls: 3, tokens: { in: 1e6, out: 0, cacheRead: 0, cacheWrite: 0 },
    byDay: { "2026-11-02": { in: 1e6, out: 0, cacheRead: 0, cacheWrite: 0 }, "2026-10-30": { in: 1e6, out: 0, cacheRead: 0, cacheWrite: 0 } },
    dayModels: { "2026-11-02": { "claude-opus-5-5": { in: 1e6, out: 0, cacheRead: 0, cacheWrite: 0 } }, "2026-10-30": { "claude-opus-5-5": { in: 1e6, out: 0, cacheRead: 0, cacheWrite: 0 } } },
    byModel: { "claude-opus-5-5": { in: 2e6, out: 0, cacheRead: 0, cacheWrite: 0 } } };
  assert.equal(monthSpend(spend, "2026-11"), 4, "only this month's days");
  assert.equal(overLimit(spend, 10, "2026-11-30"), null);
  assert.equal(overLimit(spend, null, "2026-11-30"), null, "no limit, no stop");
  const over = overLimit(spend, 3, "2026-11-30");
  assert.ok(over && /1 December/.test(over.says), "says when it lifts");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
