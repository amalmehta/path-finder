// Plain calendar days.
//
// A date here is what somebody writes on a ticket, not a moment in time.
// Nearly every date bug in this app came from letting one become the other,
// and the arithmetic had been written five or six times in as many files -
// so these are the cases that actually bit, pinned once.
import assert from "node:assert/strict";
import * as d from "../server/days.js";
import { withZone, validZone } from "../server/context.js";
import { nextFeasible } from "../server/season.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("what counts as a date, and what does not", () => {
  assert.equal(d.isDate("2027-03-15"), true);
  for (const bad of ["2027-13-01", "2027-00-10", "2027-03-32", "2027-3-15", "15/03/2027", "", null, undefined, "2027-03-15T10:00:00Z"]) {
    assert.equal(d.isDate(bad), false, String(bad));
  }
});

test("a day on from another, across months and years", () => {
  assert.equal(d.addDays("2027-03-15", 1), "2027-03-16");
  assert.equal(d.addDays("2027-03-31", 1), "2027-04-01");
  assert.equal(d.addDays("2027-12-31", 1), "2028-01-01");
  assert.equal(d.addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(d.addDays("2027-03-15", 0), "2027-03-15");
});

test("February knows which year it is in", () => {
  assert.equal(d.addDays("2027-02-28", 1), "2027-03-01", "not a leap year");
  assert.equal(d.addDays("2028-02-28", 1), "2028-02-29", "but this one is");
  assert.equal(d.daysInMonth("2027-02"), 28);
  assert.equal(d.daysInMonth("2028-02"), 29);
  assert.equal(d.daysInMonth("2027-04"), 30);
});

test("the distance between two days, in either direction", () => {
  assert.equal(d.daysBetween("2027-03-01", "2027-03-15"), 14);
  assert.equal(d.daysBetween("2027-03-15", "2027-03-01"), -14);
  assert.equal(d.daysBetween("2027-03-15", "2027-03-15"), 0);
  assert.equal(d.daysBetween("2027-02-28", "2027-03-01"), 1);
  assert.equal(d.daysBetween("2028-02-28", "2028-03-01"), 2, "the leap day counts");
});

test("a run of days, and a run between two", () => {
  assert.deepEqual(d.daysFrom("2027-12-30", 4), ["2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02"]);
  assert.deepEqual(d.daysThrough("2027-03-01", "2027-03-03"), ["2027-03-01", "2027-03-02", "2027-03-03"]);
  assert.deepEqual(d.daysThrough("2027-03-03", "2027-03-03"), ["2027-03-03"], "one day is a run of one");
  assert.deepEqual(d.daysThrough("2027-03-05", "2027-03-01"), [], "backwards is no run at all");
});

test("today is read where the person is, not in UTC", () => {
  // The bug this exists for: at 18:30 on a Friday in California it is Friday.
  // Read in UTC it is Saturday, and the weekend about to start gets skipped.
  const friday630pmPacific = Date.parse("2027-01-02T02:30:00Z"); // 18:30 Jan 1, Pacific
  const held = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    assert.equal(d.today(friday630pmPacific), "2027-01-01", "still the 1st where they are");
    assert.equal(d.dayOf(friday630pmPacific), "2027-01-02", "though UTC has moved on");
  } finally {
    process.env.TZ = held;
  }
});

test("hosted, today is the person's day, not the server's", () => {
  // The server runs in UTC. The same 18:30 Friday in California, asked from
  // there, must still be Friday.
  const friday630pmPacific = Date.parse("2027-01-02T02:30:00Z");
  const held = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    assert.equal(d.today(friday630pmPacific), "2027-01-02", "the server's own day, asked from nowhere");
    withZone("America/Los_Angeles", () => {
      assert.equal(d.today(friday630pmPacific), "2027-01-01", "the person's day, asked from California");
      assert.equal(d.todayDate(friday630pmPacific).toISOString().slice(0, 10), "2027-01-01", "and as a date");
    });
    withZone("Pacific/Kiritimati", () => assert.equal(d.today(friday630pmPacific), "2027-01-02"));
  } finally {
    process.env.TZ = held;
  }
});

test("only a real time zone is taken from a request", () => {
  assert.equal(validZone("America/Los_Angeles"), "America/Los_Angeles");
  assert.equal(validZone("UTC"), "UTC");
  for (const bad of ["", null, undefined, "Mars/Olympus_Mons", "x".repeat(100), "'; drop table"]) {
    assert.equal(validZone(bad), null, String(bad));
  }
});

test("the season arithmetic starts from the person's day too", () => {
  // 31 March, 18:30 in California: still March there, already April in UTC.
  // A March trip with nothing to book is this March, from today - not next year.
  const at = Date.parse("2027-04-01T01:30:00Z");
  const realNow = Date.now;
  Date.now = () => at;
  try {
    withZone("America/Los_Angeles", () => {
      const next = nextFeasible([3], 0);
      assert.equal(next.start, "2027-03-31");
      assert.equal(next.year, 2027);
    });
  } finally {
    Date.now = realNow;
  }
});

test("a day inside a block, both ends counted", () => {
  assert.equal(d.within("2027-03-05", "2027-03-01", "2027-03-10"), true);
  assert.equal(d.within("2027-03-01", "2027-03-01", "2027-03-10"), true, "the first day is in it");
  assert.equal(d.within("2027-03-10", "2027-03-01", "2027-03-10"), true, "and so is the last");
  assert.equal(d.within("2027-02-28", "2027-03-01", "2027-03-10"), false);
});

test("two blocks touching, including by one day", () => {
  const a = { from: "2027-03-01", to: "2027-03-10" };
  assert.equal(d.blocksOverlap(a, { from: "2027-03-10", to: "2027-03-20" }), true, "sharing one day is touching");
  assert.equal(d.blocksOverlap(a, { from: "2027-03-11", to: "2027-03-20" }), false, "the next day is not");
  assert.equal(d.blocksOverlap(a, { from: "2027-02-01", to: "2027-03-01" }), true);
  assert.equal(d.blocksOverlap(a, { from: "2027-02-01", to: "2027-02-28" }), false);
  assert.equal(d.blocksOverlap(a, { from: "2027-03-03", to: "2027-03-05" }), true, "one inside the other");
});

test("months roll over the year", () => {
  assert.deepEqual(d.monthsFrom("2026-11", 4), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(d.monthsFrom("2026-03", 12).at(-1), "2027-02");
  assert.equal(d.monthOf("2027-03-15"), "2027-03");
});

test("the weekday, read in UTC so it cannot drift", () => {
  assert.equal(d.weekdayOf("2027-01-01"), 5, "a Friday");
  assert.equal(d.weekdayOf("2027-01-02"), 6);
  assert.equal(d.weekdayOf("2027-01-03"), 0, "Sunday is zero");
});

test("a date already gone", () => {
  const now = Date.parse("2027-06-15T12:00:00Z");
  assert.equal(d.isPast("2027-06-14", now), true);
  assert.equal(d.isPast("2027-06-15", now), false, "today has not gone");
  assert.equal(d.isPast("2027-06-16", now), false);
});

test("nonsense gives nothing back, never a wrong day", () => {
  assert.equal(d.addDays("nope", 1), null);
  assert.equal(d.addDays(undefined, 1), null);
  assert.equal(d.daysBetween("x", "2027-03-01"), null);
  assert.equal(d.daysBetween("2027-03-01", "x"), null);
  assert.deepEqual(d.daysFrom("x", 5), []);
  assert.deepEqual(d.monthsFrom("2027-13", 3), []);
  assert.equal(d.daysInMonth("2027-13"), 0);
  assert.equal(d.weekdayOf("nope"), null);
  assert.equal(d.monthOf("nope"), null);
  assert.equal(d.isPast("nope"), false);
});

test("a run is bounded, so a bad count cannot hang anything", () => {
  assert.equal(d.daysFrom("2027-01-01", 1e6).length, 400, "capped");
  assert.deepEqual(d.daysFrom("2027-01-01", -5), []);
  assert.deepEqual(d.daysFrom("2027-01-01", NaN), []);
});

console.log(failures ? `\n${failures} failing\n` : "\ndays: all good\n");
process.exit(failures ? 1 : 0);
