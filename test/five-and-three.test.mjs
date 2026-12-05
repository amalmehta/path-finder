// Dates to choose between, "Did you go?" from the calendar, "This or that",
// and What's new as a reader sees it. Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { departureChoices } = await import("../server/season.js");
const { awayToAsk, awayPlace, nextDuel, duelOrder, tripListOrder } = await import("../public/lib.js");
const { forReader } = await import("../server/build.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nfive and three\n");

test("other dates: another month the season names, a fortnight on, a year on; clear of the calendar", () => {
  const today = "2026-12-04";
  const two = departureChoices("Late May into June", { date: "2027-05-20" }, { nights: 5, today });
  assert.deepEqual(two.map((c) => c.date), ["2027-06-20", "2028-05-20"], "June, which the season names; a fortnight on would leave May");
  const one = departureChoices("Early October", { date: "2027-10-03" }, { nights: 7, today });
  assert.deepEqual(one.map((c) => c.date), ["2027-10-17", "2028-10-03"]);
  assert.match(one[0].why, /two weeks later/);
  const busy = [{ from: "2027-10-15", to: "2027-10-25", what: "Wedding" }];
  assert.deepEqual(departureChoices("Early October", { date: "2027-10-03" }, { nights: 7, today, busy }).map((c) => c.date), ["2028-10-03"], "not into the calendar's time away");
  const soft = [{ from: "2027-10-15", to: "2027-10-25", soft: true }];
  assert.equal(departureChoices("Early October", { date: "2027-10-03" }, { nights: 7, today, busy: soft })[0].date, "2027-10-17", "another plan's offer doesn't block");
  assert.deepEqual(departureChoices("", { date: "2027-10-03" }, { today }), []);
});

test("did you go: ended blocks of two days or more, not logged, not asked, not a dated plan's", () => {
  const away = [
    { from: "2027-01-12", to: "2027-01-18", what: "Chamonix trip", days: 7 },
    { from: "2027-04-09", to: "2027-04-11", what: "Coachella — Weekend 1", days: 3 },
    { from: "2027-02-02", to: "2027-02-02", what: "Dentist", days: 1 },
  ];
  assert.deepEqual(awayToAsk(away, { today: "2026-12-04" }), [], "nothing has ended yet");
  const later = awayToAsk(away, { today: "2027-05-01" });
  assert.deepEqual(later.map((b) => b.what), ["Coachella — Weekend 1", "Chamonix trip"], "newest first, a day out isn't a trip");
  assert.deepEqual(awayToAsk(away, { today: "2027-05-01", pastTrips: [{ when: "2027-01" }] }).map((b) => b.what), ["Coachella — Weekend 1"], "a trip logged that month covers it");
  assert.deepEqual(awayToAsk(away, { today: "2027-05-01", asked: ["2027-04-09|Coachella — Weekend 1"] }).map((b) => b.what), ["Chamonix trip"]);
  assert.deepEqual(awayToAsk(away, { today: "2027-05-01", trips: [{ departure: "2027-04-08", tripLength: 5 }] }).map((b) => b.what), ["Chamonix trip"], "a dated plan asks for itself");
  assert.equal(awayPlace("Chamonix trip"), "Chamonix");
  assert.equal(awayPlace("Coachella — Weekend 1"), "Coachella");
});

test("this or that: the one kept meets the next; stopping keeps what was picked", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(nextDuel(ids, []), ["a", "b"]);
  const duels = [{ a: "a", b: "b", won: "b" }];
  assert.deepEqual(nextDuel(ids, duels), ["c", "d"]);
  duels.push({ a: "c", b: "d", won: "c" }, { a: "b", b: "c", won: "c" });
  assert.equal(nextDuel(ids, duels), null, "one left");
  assert.deepEqual(duelOrder(ids, duels), ["c", "b", "d", "a"], "the pick, then by wins, a later loss above an earlier one");
  assert.deepEqual(duelOrder(ids, duels.slice(0, 1)), ["b", "c", "d", "a"], "stopped after one: the winner first, the unbeaten next, the beaten last");
});

test("the list follows your picks for undated plans, dated ones still by date", () => {
  const trips = [
    { id: "x", status: "planned", createdAt: "3" },
    { id: "y", status: "planned", createdAt: "2" },
    { id: "z", status: "planned", createdAt: "1", departure: "2027-03-01" },
  ];
  assert.deepEqual(tripListOrder(trips, "2026-12-04").map((t) => t.id), ["z", "x", "y"]);
  assert.deepEqual(tripListOrder(trips, "2026-12-04", ["y", "x"]).map((t) => t.id), ["z", "y", "x"]);
});

test("what's new for a reader: by date, no build talk, marked when it needs the key, capped", () => {
  const entries = [
    { date: "2026-12-02", lines: ["Golden hours on each day.", "npm run install:mac reopens the app.", "Fixed: the warm-up from #53 stalled.", "Learnings in by match.", "leaves out the feed when current."] },
    { date: "2026-11-30", lines: ["From amal/next-fifteen, which stays unmerged: a monthly spending limit.", "Rooms searched for real nights."] },
  ];
  const { news, more } = forReader(entries, { most: 3 });
  assert.deepEqual(news.map((e) => e.date), ["2026-12-02", "2026-11-30"]);
  assert.deepEqual(news[0].lines.map((l) => l.text), ["Golden hours on each day.", "Learnings in by match."]);
  assert.deepEqual(news[0].lines.map((l) => l.needsKey), [false, true]);
  assert.deepEqual(news[1].lines.map((l) => l.text), ["A monthly spending limit."], "the branch said away, the change kept");
  assert.equal(more, 1);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
