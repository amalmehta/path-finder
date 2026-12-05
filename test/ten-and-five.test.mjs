// What's new after an update, the kit plans ask for, packing for the
// weather, leave, a calendar file trimmed to what's ahead, golden hours, a
// plan read aloud, and which learnings are always in. Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { readNews, newsSince } = await import("../server/build.js");
const { kitFromPlans, weatherKit, leaveDays, recentEvents } = await import("../public/lib.js");
const { goldenHours } = await import("../server/daylight.js");
const { itinerarySpoken } = await import("../server/export.js");
const { learningsAlways, learningsInUse, LEARNINGS_IN_USE, RELEVANT_IN_USE } = await import("../server/prompts.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nten and five\n");

const SPEC = `CHANGED — the icon on paper (requested 2026-11-27, "too dark in the Dock"):

- The tile is warm off-white (\`scripts/make-icon.py\`), where it was near-black. Every size regenerated.

CHANGED — five added, five improved (requested 2026-11-30, "All of them" on a 0, 5, 5):

Read against main.

- From \`amal/next-fifteen\`: a monthly spending limit, checked before every call
  (\`POST /api/spend/limit\`), batches included. More words.
- Rooms on real nights.

NOT DONE:

- Live API runs are by hand.
`;

test("what's new: the spec's change entries, said for a reader, newest first after a day", () => {
  const news = readNews(SPEC);
  assert.deepEqual(news.map((e) => e.date), ["2026-11-27", "2026-11-30"]);
  assert.equal(news[0].lines[0], "The tile is warm off-white, where it was near-black.", "file names out, first sentence kept");
  assert.equal(news[1].lines[0], "From amal/next-fifteen: a monthly spending limit, checked before every call, batches included.", "a wrapped line joined, a route taken out, a branch kept");
  assert.equal(news[1].lines.length, 2, "NOT DONE is not news");
  assert.deepEqual(newsSince("2026-11-28", news).map((e) => e.title), ["five added, five improved"]);
  assert.deepEqual(newsSince(null, news).map((e) => e.date), ["2026-11-30", "2026-11-27"]);
});

test("the kit plans ask for: kinds of kit three plans or more name, less what the kit has", () => {
  const plans = [
    { packing: ["Two large flasks, one for soup", "A belay-weight insulated jacket"] },
    { packing: ["A wide-mouthed thermos", "Merino base layers"] },
    { packing: ["A flask of coffee for the sits", "A synthetic puffy"] },
    { packing: ["Merino socks"] },
  ];
  assert.deepEqual(kitFromPlans(plans), [{ item: "Flask", plans: 3 }]);
  assert.deepEqual(kitFromPlans(plans, [], 2).map((x) => x.item), ["Flask", "Insulated jacket", "Base layers"]);
  assert.deepEqual(kitFromPlans(plans, ["My old thermos"]), [], "a kit that has one doesn't need it again");
});

test("packing for the weather: rain, cold nights, cold days, heat; nothing without weather", () => {
  assert.deepEqual(weatherKit({ high: 9, low: 2, rainDays: 6 }), [
    "Waterproof shell and trousers: rain on about 6 days in 10",
    "Warm layers for nights near freezing: lows around 2°C",
  ]);
  assert.deepEqual(weatherKit({ high: 11, low: 6, rainDays: 2 }), ["A warm layer and hat: highs around 11°C"]);
  assert.match(weatherKit({ high: 31, low: 22, rainDays: 1 }, "mi")[0], /88°F/);
  assert.deepEqual(weatherKit(null), []);
});

test("leave read from their own words; nothing when there is no number", () => {
  assert.equal(leaveDays("15 days a year"), 15);
  assert.equal(leaveDays("about three weeks, in two blocks"), 21);
  assert.equal(leaveDays("25 working days plus bank holidays"), 25);
  assert.equal(leaveDays("as much as i need, but i dont wanna over-extend the tri"), null);
  assert.equal(leaveDays(""), null);
});

test("a calendar file trimmed to what is ahead, and what repeats", () => {
  const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"
    + "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20190101\r\nSUMMARY:Old\r\nEND:VEVENT\r\n"
    + "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270310\r\nDTEND;VALUE=DATE:20270320\r\nSUMMARY:Away\r\nEND:VEVENT\r\n"
    + "BEGIN:VEVENT\r\nDTSTART:20200105T090000Z\r\nRRULE:FREQ=WEEKLY\r\nSUMMARY:Standup\r\nEND:VEVENT\r\n"
    + "END:VCALENDAR\r\n";
  const out = recentEvents(ics, Date.parse("2026-12-02T00:00:00Z"));
  assert.match(out, /^BEGIN:VCALENDAR/);
  assert.match(out, /SUMMARY:Away/);
  assert.match(out, /SUMMARY:Standup/, "a repeating event is kept whatever its first date");
  assert.doesNotMatch(out, /SUMMARY:Old/);
  assert.match(out, /END:VCALENDAR\r\n$/);
});

test("golden hours: sunrise to six degrees up, and back down to sunset; none in polar night", () => {
  const g = goldenHours({ lat: 67.66, lng: 12.68, date: "2027-09-22", offsetMinutes: 120 });
  assert.equal(g.allDay, false);
  assert.ok(g.sunrise < g.morningEnds && g.eveningStarts < g.sunset, JSON.stringify(g));
  assert.equal(goldenHours({ lat: 67.66, lng: 12.68, date: "2027-12-21", offsetMinutes: 60 }), null);
  const low = goldenHours({ lat: 67.66, lng: 12.68, date: "2027-01-20", offsetMinutes: 60 });
  assert.equal(low?.allDay, true, "a low winter sun is golden all day");
});

test("a plan read aloud: name, what it is for, where you sleep, each day in sentences, no markup", () => {
  const text = itinerarySpoken({ title: "Nine Nights, One Cliff", itinerary: {
    headline: "A week on Værøy", premise: "Weather as the **point**",
    basecamps: [{ name: "Værøy", nights: 7 }],
    days: [{ day: 1, theme: "Arrive", morning: { title: "Ferry", detail: "From Bodø" }, backup: "Stay in" }],
  } });
  assert.match(text, /^Nine Nights, One Cliff\.\nA week on Værøy\./);
  assert.match(text, /Weather as the point\./);
  assert.match(text, /Where you sleep\. Værøy, 7 nights\./);
  assert.match(text, /Day 1\. Arrive\.\nMorning: Ferry\. From Bodø\.\nIf it falls apart: Stay in\./);
  assert.doesNotMatch(text, /\*\*/);
});

test("learnings always in: the kept ones, then the newest, leaving ten places for a trip's own", () => {
  const learnings = Array.from({ length: 40 }, (_, i) => ({ text: `L${i}` }));
  learnings[2].pinned = true;
  const always = learningsAlways({ learnings });
  assert.equal(always.length, LEARNINGS_IN_USE - RELEVANT_IN_USE);
  assert.ok(always.includes(learnings[2]) && always.includes(learnings[39]));
  assert.ok(always.every((l) => learningsInUse({ learnings }, "anything").includes(l)), "always means in every plan");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
