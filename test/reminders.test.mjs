// What gets said about a booking coming due, and that it is only said once a stage.
import assert from "node:assert/strict";
import { stageFor, bookingsDue, noticeFor, toTell } from "../server/reminders.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const TODAY = "2026-11-01";
const line = (key, deadline, extra = {}) => ({ key, item: key, kind: "booking", deadline, bookedAt: null, ...extra });
const trip = (id, bookings, departure = "2027-03-10") => ({ id, title: id, departure, bookings });
const dueOn = (trips, today = TODAY) => bookingsDue(trips, today);

console.log("\nbooking reminders\n");

test("how close a deadline is", () => {
  assert.equal(stageFor(-1), "late");
  assert.equal(stageFor(0), "today");
  assert.equal(stageFor(1), "week");
  assert.equal(stageFor(7), "week");
  assert.equal(stageFor(8), "month");
  assert.equal(stageFor(30), "month");
  assert.equal(stageFor(31), null, "too far off to mention");
});

test("only open lines with a deadline close enough are due", () => {
  const [one] = dueOn([trip("t", [
    line("late", "2026-09-10"),
    line("soon", "2026-11-10"),
    line("far", "2027-01-10"),
    line("ticked", "2026-09-10", { bookedAt: "2026-09-01T00:00:00Z" }),
    line("undated", null),
  ])]);
  assert.deepEqual(one.items.map((b) => b.key), ["late", "soon"]);
  assert.equal(one.items[0].days, -52);
});

test("a trip with no date, or that has already left, has nothing due", () => {
  assert.deepEqual(dueOn([trip("none", [line("a", "2026-10-01")], null)]), []);
  assert.deepEqual(dueOn([trip("gone", [line("a", "2026-10-01")], "2026-10-15")]), []);
});

test("the trip with the most pressing line comes first", () => {
  const due = dueOn([trip("later", [line("a", "2026-11-20")]), trip("sooner", [line("b", "2026-11-02")])]);
  assert.deepEqual(due.map((t) => t.tripId), ["sooner", "later"]);
});

test("a notice names the most pressing line and counts the rest", () => {
  const [{ tripId, title, items }] = dueOn([trip("Torres", [line("Flights", "2026-11-10"), line("Campsites", "2026-09-10")])]);
  const notice = noticeFor(tripId, title, items);
  assert.equal(notice.title, "Torres");
  assert.equal(notice.body, "Campsites: was due 10 Sept, plus 1 more");
  assert.equal(notice.urgent, true);
});

test("a long line is cut at a word, and a line a month out makes no sound", () => {
  const long = `${"word ".repeat(30)}end`;
  const [{ tripId, title, items }] = dueOn([trip("t", [line(long, "2026-11-20")])]);
  const notice = noticeFor(tripId, title, items);
  assert.match(notice.body, /^(word ){15}word…: due by 20 Nov, in 19 days$/);
  assert.equal(notice.urgent, false);
});

test("a permit makes a sound however far off it still is", () => {
  const [{ tripId, title, items }] = dueOn([trip("t", [line("Ridge", "2026-11-20", { kind: "permit" })])]);
  assert.equal(noticeFor(tripId, title, items).urgent, true);
});

test("a line is told once at each stage, not every time anyone looks", () => {
  const trips = [trip("t", [line("a", "2026-11-20")])];
  const first = toTell(dueOn(trips), {}, ["t"]);
  assert.equal(first.notices.length, 1);

  const again = toTell(dueOn(trips), first.told, ["t"]);
  assert.deepEqual(again.notices, [], "same stage: nothing to say");

  const closer = toTell(dueOn(trips, "2026-11-15"), again.told, ["t"]);
  assert.equal(closer.notices.length, 1, "a week out is new");
  assert.equal(closer.told.t.a.stage, "week");

  const skipped = toTell(dueOn(trips, "2026-12-01"), closer.told, ["t"]);
  assert.equal(skipped.notices.length, 1, "going straight to late is new");
  assert.deepEqual(toTell(dueOn(trips, "2026-12-02"), skipped.told, ["t"]).notices, [], "and late is only said once");
});

test("only what is new goes in the notice", () => {
  const told = toTell(dueOn([trip("t", [line("a", "2026-11-20")])]), {}, ["t"]).told;
  const { notices } = toTell(dueOn([trip("t", [line("a", "2026-11-20"), line("b", "2026-11-25")])]), told, ["t"]);
  assert.match(notices[0].body, /^b: /);
  assert.doesNotMatch(notices[0].body, /more/);
});

test("moving the departure starts a line again", () => {
  const told = toTell(dueOn([trip("t", [line("a", "2026-10-01")])]), {}, ["t"]).told;
  assert.equal(told.t.a.stage, "late");
  const moved = toTell(dueOn([trip("t", [line("a", "2026-11-20")])]), told, ["t"]);
  assert.equal(moved.notices.length, 1, "a new deadline a month out, though it was late before");
});

test("a few trips at a time, and the rest are still unsaid at the next look", () => {
  const trips = ["a", "b", "c"].map((id) => trip(id, [line("x", "2026-11-20")]));
  const first = toTell(dueOn(trips), {}, ["a", "b", "c"], 2);
  assert.equal(first.notices.length, 2);
  const second = toTell(dueOn(trips), first.told, ["a", "b", "c"], 2);
  assert.deepEqual(second.notices.map((n) => n.tripId), ["c"]);
});

test("a deleted trip's record goes with it", () => {
  const told = { gone: { a: { deadline: "2026-11-20", stage: "month" } }, kept: { a: { deadline: "2026-11-20", stage: "month" } } };
  assert.deepEqual(Object.keys(toTell([], told, ["kept"]).told), ["kept"]);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
