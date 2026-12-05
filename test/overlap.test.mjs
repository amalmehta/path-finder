// Where one person's year and yours touch.
//
// The arithmetic behind both the notification's sentence and the picture
// beside it, so the two can never say different things.
import assert from "node:assert/strict";
import { monthsFrom, daysOfMonthIn, overlapMonths, bestMonth, describeMonth } from "../server/overlap.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("a run of months rolls over the year", () => {
  assert.deepEqual(monthsFrom("2026-11", 4), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(monthsFrom("2026-01", 1), ["2026-01"]);
  assert.equal(monthsFrom("2026-03", 12).length, 12);
  assert.equal(monthsFrom("2026-03", 12).at(-1), "2027-02");
});

test("how much of a month a span covers, both ends counted", () => {
  assert.equal(daysOfMonthIn("2026-06", "2026-06-01", "2026-06-30"), 30, "all of it");
  assert.equal(daysOfMonthIn("2026-06", "2026-06-10", "2026-06-12"), 3, "inclusive at both ends");
  assert.equal(daysOfMonthIn("2026-06", "2026-05-20", "2026-07-05"), 30, "a span that swallows it");
  assert.equal(daysOfMonthIn("2026-06", "2026-05-28", "2026-06-03"), 3, "overlapping the start");
  assert.equal(daysOfMonthIn("2026-06", "2026-06-28", "2026-07-04"), 3, "overlapping the end");
  assert.equal(daysOfMonthIn("2026-06", "2026-08-01", "2026-08-09"), 0, "a span somewhere else");
});

test("February knows which year it is in", () => {
  assert.equal(daysOfMonthIn("2027-02", "2027-02-01", "2027-03-31"), 28);
  assert.equal(daysOfMonthIn("2028-02", "2028-02-01", "2028-03-31"), 29, "a leap year");
});

test("nonsense spans count for nothing rather than throwing", () => {
  assert.equal(daysOfMonthIn("2026-13", "2026-01-01", "2026-12-31"), 0, "no thirteenth month");
  assert.equal(daysOfMonthIn("2026-06", "2026-06-20", "2026-06-10"), 0, "backwards");
  assert.equal(daysOfMonthIn("2026-06", "", ""), 0);
  assert.equal(daysOfMonthIn(undefined, undefined, undefined), 0);
});

// A year with two trips already in it and the gaps between them.
const CALENDAR = {
  away: [
    { from: "2026-12-20", to: "2026-12-28", what: "Christmas at my parents'", days: 9 },
    { from: "2027-03-02", to: "2027-03-06", what: "Conference", days: 5 },
  ],
  windows: [
    { from: "2026-11-01", to: "2026-12-19", days: 49 },
    { from: "2026-12-29", to: "2027-03-01", days: 63 },
    { from: "2027-03-07", to: "2027-10-31", days: 239 },
  ],
  busyByMonth: { "2026-11": 14, "2026-12": 3, "2027-01": 9 },
};

test("a month they named and you are free for is an overlap", () => {
  const months = overlapMonths({ from: "2026-11", count: 6, calendar: CALENDAR, theirs: ["2027-01"] });
  const jan = months.find((m) => m.month === "2027-01");

  assert.equal(jan.said, "yes");
  assert.equal(jan.overlap, true);
  assert.equal(jan.awayDays, 0);
  assert.equal(jan.freeDays, 31, "the whole month is inside one free run");
  assert.equal(jan.days, 31, "and it carries how long the month is, so a proportion can be drawn");
  assert.equal(jan.busy, 9, "and it carries how loaded it already is");
});

test("a month they ruled out is never an overlap, however free you are", () => {
  const months = overlapMonths({
    from: "2026-11", count: 6, calendar: CALENDAR,
    theirs: ["2027-01", "2027-02"], avoid: ["2027-02"],
  });
  const feb = months.find((m) => m.month === "2027-02");

  assert.equal(feb.said, "no", "saying no beats saying yes - people hedge");
  assert.equal(feb.overlap, false);
  assert.equal(feb.open, false, "and it is not quietly offered as an opening either");
});

test("every month knows how long it is", () => {
  const months = overlapMonths({ from: "2027-01", count: 4, calendar: null, theirs: [] });
  assert.deepEqual(months.map((m) => m.days), [31, 28, 31, 30]);
  assert.equal(overlapMonths({ from: "2028-02", count: 1 })[0].days, 29, "a leap year");
});

test("what is already booked is subtracted, not ignored", () => {
  const months = overlapMonths({ from: "2026-12", count: 1, calendar: CALENDAR, theirs: ["2026-12"] });
  const dec = months[0];

  assert.equal(dec.awayDays, 9, "the nine days at your parents'");
  assert.equal(dec.freeDays, 19, "and the longest clear run around them");
  assert.equal(dec.overlap, true, "still a month you could go in");
});

test("a month with nowhere near enough clear days is not an overlap", () => {
  const packed = {
    away: [{ from: "2027-05-01", to: "2027-05-29", what: "Away all month", days: 29 }],
    windows: [{ from: "2027-05-30", to: "2027-06-02", days: 4 }],
    busyByMonth: {},
  };
  const months = overlapMonths({ from: "2027-05", count: 1, calendar: packed, theirs: ["2027-05"], minDays: 4 });

  assert.equal(months[0].said, "yes", "they are up for it");
  assert.equal(months[0].freeDays, 2, "and you have two days");
  assert.equal(months[0].overlap, false, "which is not a trip");
});

test("a month neither of you ruled out is an opening, when nothing else works", () => {
  // Their month is one you are away for all of, so there is no overlap and
  // the openings are what is left to say.
  const months = overlapMonths({
    from: "2026-11", count: 6,
    calendar: { ...CALENDAR, windows: [{ from: "2026-11-01", to: "2026-12-19", days: 49 }] },
    theirs: ["2027-03"],
  });

  assert.equal(months.some((m) => m.overlap), false, "nothing they named works");
  const nov = months.find((m) => m.month === "2026-11");
  assert.equal(nov.said, "unsaid");
  assert.equal(nov.open, true, "so a month you are free in is worth raising");
});

test("but an opening is dropped the moment there is a real overlap", () => {
  // This is the one that made the picture useless. With a clear calendar,
  // "they didn't rule it out and you're free" is true of every month, so a
  // chart would tint eleven of twelve and say nothing. A month you both have
  // is the answer; the rest are just months.
  const months = overlapMonths({ from: "2026-11", count: 6, calendar: CALENDAR, theirs: ["2027-01"] });

  assert.equal(months.filter((m) => m.overlap).length, 1, "one month they named and you have");
  assert.equal(months.some((m) => m.open), false, "and nothing else is dressed up as a maybe");

  const feb = months.find((m) => m.month === "2027-02");
  assert.equal(feb.said, "unsaid");
  assert.equal(feb.overlap, false);
  assert.equal(feb.open, false);
});

test("somebody who said nothing about when has no openings either", () => {
  // Every month would otherwise read as "they didn't rule it out", which is
  // true of a person who has not been asked and means nothing.
  const months = overlapMonths({ from: "2026-11", count: 6, calendar: CALENDAR, theirs: [] });
  assert.equal(months.some((m) => m.open), false);
  assert.equal(months.some((m) => m.overlap), false);
});

test("with no calendar, their side is still read and yours is not claimed", () => {
  const months = overlapMonths({ from: "2026-11", count: 3, calendar: null, theirs: ["2026-12"] });
  const dec = months.find((m) => m.month === "2026-12");

  assert.equal(dec.overlap, true, "nothing contradicts them");
  assert.equal(dec.freeDays, 0, "and no clear days are claimed");
  assert.equal(dec.awayDays, 0);
});

test("the month to suggest is one you both have, roomiest and soonest", () => {
  const months = overlapMonths({
    from: "2026-11", count: 8, calendar: CALENDAR,
    theirs: ["2026-12", "2027-01", "2027-04"],
  });
  const best = bestMonth(months);

  assert.equal(best.month, "2027-01", "January over December, which has nine days gone");
  assert.equal(best.why, "they said it works");
});

test("with no shared month it falls back to an opening, and says which it is", () => {
  const months = overlapMonths({ from: "2026-11", count: 8, calendar: CALENDAR, theirs: ["2027-09"] });
  const best = bestMonth(months);

  assert.ok(best, "there is still something to say");
  assert.equal(best.said, "unsaid");
  assert.match(best.why, /didn't name it/, "and it does not pretend they chose it");
});

test("when there is genuinely nothing, it says nothing", () => {
  assert.equal(bestMonth(overlapMonths({ from: "2026-11", count: 6, calendar: CALENDAR, theirs: [] })), null);
  assert.equal(bestMonth([]), null);
});

test("a month is described by what is checkable about it", () => {
  assert.equal(describeMonth({ freeDays: 31, awayDays: 0 }), "31 clear days");
  assert.equal(describeMonth({ freeDays: 19, awayDays: 9 }), "19 clear days around what's already booked");
  assert.equal(describeMonth({ freeDays: 0, awayDays: 30 }), "nothing clear");
  assert.equal(describeMonth(null), "");
});

console.log(failures ? `\n${failures} failing\n` : "\noverlap: all good\n");
process.exit(failures ? 1 : 0);
