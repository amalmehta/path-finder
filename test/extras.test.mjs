// Day notes that follow their day, the Dock's count, a stretch of weather in
// one line, and what batching saved. Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { dayNotes } = await import("../public/lib.js");
const { dockDue } = await import("../server/reminders.js");
const { summariseClimate } = await import("../server/weather.js");
const { batchedSaving, costOf } = await import("../server/spend.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nnotes, the Dock, weather, batches\n");

test("a day's note stays on its day while the day is what it was", () => {
  const days = [{ day: 1, theme: "Arrive" }, { day: 2, theme: "The cliffs" }];
  const { byDay, orphans } = dayNotes({ days: { 2: { text: "Bring the long lens.", theme: "The cliffs" } } }, days);
  assert.equal(byDay.get(2), "Bring the long lens.");
  assert.deepEqual(orphans, []);
});

test("after a rebuild moves the days, the note is kept aside, not put on another day", () => {
  const rebuilt = [{ day: 1, theme: "Arrive" }, { day: 2, theme: "Ferry to Røst" }];
  const { byDay, orphans } = dayNotes({ days: { 2: { text: "Bring the long lens.", theme: "The cliffs" }, 9: { text: "Gone", theme: "x" } } }, rebuilt);
  assert.equal(byDay.has(2), false, "not on the new day 2");
  assert.deepEqual(orphans.map((o) => o.day), [2, 9]);
  assert.equal(orphans[0].theme, "The cliffs");
});

test("an older note, a plain string, stays on its day number", () => {
  const { byDay } = dayNotes({ days: { 1: "Early night." } }, [{ day: 1, theme: "Anything" }]);
  assert.equal(byDay.get(1), "Early night.");
  assert.equal(dayNotes(null, []).orphans.length, 0);
});

test("the Dock counts only what is overdue or due within the week", () => {
  const due = [
    { tripId: "o", title: "O Circuit", items: [{ stage: "late" }, { stage: "week" }, { stage: "month" }] },
    { tripId: "f", title: "Faroes", items: [{ stage: "month" }] },
    { tripId: "t", title: "Tonga", items: [{ stage: "today" }] },
  ];
  const d = dockDue(due);
  assert.equal(d.count, 3);
  assert.deepEqual(d.trips.map((t) => [t.tripId, t.count, t.late]), [["o", 2, true], ["t", 1, false]]);
  assert.deepEqual(dockDue([]), { count: 0, trips: [] });
});

test("a stretch of days' weather in one line: highs, lows, rain days in ten, the usual sky", () => {
  const got = { kind: "normals", days: [
    { high: 12, low: 6, rainChance: 40, summary: "some cloud" },
    { high: 14, low: 7, rainChance: 60, summary: "light rain" },
    { high: 13, low: 5, rainChance: 50, summary: "some cloud" },
  ] };
  const c = summariseClimate(got, { at: "Værøy" });
  assert.deepEqual({ high: c.high, low: c.low, rainDays: c.rainDays, summary: c.summary, at: c.at }, { high: 13, low: 6, rainDays: 5, summary: "some cloud", at: "Værøy" });
  assert.equal(summariseClimate(null), null);
  assert.equal(summariseClimate({ days: [{ high: null }] }), null, "no record, no line");
});

test("what batching saved is what the batched calls would have cost on top", () => {
  const t = { in: 1_000_000, out: 100_000, cacheRead: 0, cacheWrite: 0 };
  const saved = batchedSaving({ "claude-sonnet-5-5+batch": t, "claude-opus-5-5": t });
  assert.equal(saved.usd, costOf("claude-sonnet-5-5+batch", t), "half of full price, which is what was paid");
  assert.equal(batchedSaving({ "claude-opus-5-5": t }), null, "nothing batched, nothing said");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
