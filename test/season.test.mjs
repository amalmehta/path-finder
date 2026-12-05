// Reading a season sentence, and working out when a trip could next actually run.
import assert from "node:assert/strict";
import { monthsIn, nextFeasible, daysUntil, suggestDeparture, fitDeparture } from "../server/season.js";
import { offerWhy } from "../public/lib.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};
const at = (d) => new Date(`${d}T00:00:00Z`);

console.log("\nseasons\n");

test("months come out of the sentences real plans actually carry", () => {
  assert.deepEqual(monthsIn("Late September (planned around roughly 20–29 September)"), [9]);
  assert.deepEqual(monthsIn("Mid-March — trek 12 to 21 March, the last clean window"), [3]);
  assert.deepEqual(monthsIn("Late August into the first days of September"), [8, 9]);
  assert.deepEqual(monthsIn("Late May into the first days of June"), [5, 6]);
  assert.deepEqual(monthsIn("Late September into the first days of October"), [9, 10]);
});

test("short forms and no month at all", () => {
  assert.deepEqual(monthsIn("Mid-Oct, after the traffic"), [10]);
  assert.deepEqual(monthsIn("Shoulder season, whenever that is"), []);
  assert.deepEqual(monthsIn(""), []);
  assert.deepEqual(monthsIn(null), []);
});

test("a month name inside a longer word is not a month", () => {
  assert.deepEqual(monthsIn("the marcher lords of mayfair"), []);
});

const months = (n) => ({ n, unit: "month" });
const offered = (season, leads = [], today = "2026-11-02") => suggestDeparture(season, leads, today);

test("the date offered is the day the plan means, from the sentences real plans carry", () => {
  assert.equal(offered("Late September (planned around roughly 20\u201329 September)").date, "2027-09-20");
  assert.equal(offered("Mid-March \u2014 trek 12 to 21 March, the last clean window").date, "2027-03-12");
  assert.equal(offered("Mid-to-late November \u2014 the greenest month").date, "2026-11-12");
  assert.equal(offered("Last weekend of October into the first weekend of November").date, "2027-10-24");
  assert.equal(offered("Late May into the first days of June").date, "2027-05-20");
  assert.equal(offered("October \u2014 the shoulder").date, "2027-10-01");
  assert.equal(offered("Early June").date, "2027-06-03");
  assert.equal(offered("June 14 onward").date, "2027-06-14");
});

test("a season running over two months sets out in the first one written", () => {
  assert.equal(offered("December into February").date, "2026-12-01");
  assert.equal(offered("Late August into the first days of September", [months(10)]).date, "2028-08-20",
    "too late for August 2027, and September 2027 is not a second chance at it");
});

test("the 31st of a month that hasn't got one is the last day it has", () => {
  assert.equal(offered("31 February, oddly").date, "2027-02-28");
});

test("a booking that can't be made in time moves it to the year after, and says so", () => {
  const torres = offered("Mid-March \u2014 trek 12 to 21 March", [months(6), months(1)]);
  assert.deepEqual(torres, { date: "2028-03-12", bookBy: "2027-09-12", missedThisYear: true });
});

test("the booking date is the earliest of them, and none is said when nothing has a lead", () => {
  assert.deepEqual(offered("Late September", [months(2), months(3)]), { date: "2027-09-20", bookBy: "2027-06-20", missedThisYear: false });
  assert.equal(offered("Late September").bookBy, null);
});

test("no month named, nothing to offer", () => {
  assert.equal(offered("Shoulder season, whenever that is"), null);
  assert.equal(offered(""), null);
  assert.equal(offered(null), null);
});

test("with no booking to do, the next occurrence is the answer", () => {
  const next = nextFeasible([3], 0, at("2026-10-02"));
  assert.equal(next.start, "2027-03-01");
  assert.equal(next.missedThisYear, false);
});

test("a window still ahead of us this year is taken", () => {
  const next = nextFeasible([11], 30, at("2026-10-02"));
  assert.equal(next.start, "2026-11-01");
});

test("a lead time longer than the wait pushes the trip a year out", () => {
  // Torres del Paine: March, campsites nine months ahead. On 2 October 2026 the
  // March 2027 window needed booking by July 2026, which has gone.
  const next = nextFeasible([3], 270, at("2026-10-02"));
  assert.equal(next.start, "2028-03-01", "March 2027 cannot be booked any more");
  assert.equal(next.missedThisYear, true, "and that is worth saying out loud");
  assert.equal(next.bookBy, "2027-06-05");
});

test("the earliest month that still works is chosen, not the first listed", () => {
  // On 5 July with a month's notice needed: August is three days too late to
  // book, September is not, so the trip is September rather than next August.
  const next = nextFeasible([8, 9], 30, at("2026-07-05"));
  assert.equal(next.start, "2026-09-01");
  assert.equal(next.missedThisYear, true);
});

test("a season spanning two months takes the earlier one when both are reachable", () => {
  const next = nextFeasible([8, 9], 30, at("2026-01-10"));
  assert.equal(next.start, "2026-08-01");
  assert.equal(next.missedThisYear, false);
});

test("'may' the word is not May the month, and Sept is September", () => {
  assert.deepEqual(monthsIn("Late August; the pass road may close early"), [8]);
  assert.deepEqual(monthsIn("Late Sept into October"), [9, 10]);
  assert.deepEqual(monthsIn("late may, before the crowds"), [5], "written small but dated, it is still the month");
  assert.deepEqual(monthsIn("from 12 may"), [5]);
});

test("a month already under way still counts until it is over", () => {
  // 20 August, a late-August trip, nothing to book: this August, from today.
  const next = nextFeasible([8, 9], 0, at("2026-08-20"));
  assert.equal(next.start, "2026-08-20");
  assert.equal(next.missedThisYear, false);
  // And with no month after it this year, not next March.
  assert.equal(nextFeasible([3], 0, at("2026-03-05")).start, "2026-03-05");
});

test("no month named means no date can be claimed", () => {
  assert.equal(nextFeasible([], 30, at("2026-10-02")), null);
  assert.equal(nextFeasible(null, 30), null);
});

test("days until a date, negative once gone", () => {
  assert.equal(daysUntil("2026-10-12", at("2026-10-02")), 10);
  assert.equal(daysUntil("2026-09-22", at("2026-10-02")), -10);
  assert.equal(daysUntil(null), null);
  assert.equal(daysUntil("not a date"), null);
});

test("an offered date that is clear stays as it is, and says so", () => {
  const offer = { date: "2027-09-20", bookBy: null, missedThisYear: true };
  const out = fitDeparture(offer, { nights: 10, busy: [{ from: "2027-04-09", to: "2027-04-11", what: "Coachella" }], today: "2026-11-27" });
  assert.equal(out.date, "2027-09-20");
  assert.equal(out.until, "2027-09-29", "ten days, both ends counted");
  assert.equal(offerWhy({ ...out, calendarChecked: true }), "Clear in your calendar.");
  assert.equal(offerWhy(out), "", "nothing claimed about a calendar it didn't have");
});

test("an offered date in the way of something moves a week at a time, and says what it missed", () => {
  const offer = { date: "2027-04-08", bookBy: null, missedThisYear: false };
  const out = fitDeparture(offer, { nights: 4, busy: [{ from: "2027-04-09", to: "2027-04-11", what: "Coachella" }], today: "2026-11-27" });
  assert.equal(out.date, "2027-04-15", "the first week clear of it");
  assert.equal(out.movedFrom, "2027-04-08");
  assert.equal(offerWhy(out), "Moved a week later to miss Coachella.");
});

test("four plans for the same week are not all offered it", () => {
  const busy = [];
  const dates = [];
  for (let i = 0; i < 4; i++) {
    const out = fitDeparture({ date: "2027-09-20", bookBy: null, missedThisYear: false }, { nights: 7, busy, today: "2026-11-27" });
    dates.push(out.date);
    busy.push({ from: out.date, to: out.until, what: `plan ${i}` });
  }
  assert.deepEqual(dates, ["2027-09-20", "2027-09-27", "2027-10-04", "2027-10-11"]);
});

test("another plan's offer is stepped round within the season, never a year", () => {
  const offer = { date: "2027-09-20", bookBy: null, missedThisYear: false };
  const busy = [0, 1, 2, 3].map((w) => ({ from: `2027-09-${20 + w * 7 > 30 ? 30 : 20 + w * 7}`, to: "2027-10-20", what: "the week offered to Suðuroy", title: "Suðuroy", soft: true }));
  const out = fitDeparture(offer, { nights: 7, busy, today: "2026-11-27" });
  assert.equal(out.date, "2027-09-20", "kept in its season");
  assert.equal(out.nextYear, undefined);
  assert.equal(offerWhy(out), "The same weeks are offered to Suðuroy; once one has a date, the other moves.");
});

test("a move that would miss a booking deadline is not taken, and a year on is tried", () => {
  // Booking six months ahead: a week later still needs booking by mid-April,
  // which has gone by; only the following year can still be booked.
  const offer = { date: "2027-10-15", bookBy: "2027-04-15", missedThisYear: false };
  const leads = [{ n: 6, unit: "month" }];
  const busy = [{ from: "2027-10-10", to: "2027-11-30", what: "a long job" }];
  const out = fitDeparture(offer, { nights: 5, busy, leads, today: "2027-04-14" });
  assert.equal(out.nextYear, true);
  assert.equal(out.date, "2028-10-15");
  assert.ok(out.bookBy >= "2027-04-14", "and can still be booked");
});

test("when nothing near is clear, the date stands and says what it runs into", () => {
  const offer = { date: "2027-06-01", bookBy: null, missedThisYear: false };
  const busy = [{ from: "2027-05-01", to: "2028-12-31", what: "a sabbatical abroad" }];
  const out = fitDeparture(offer, { nights: 5, busy, today: "2026-11-27" });
  assert.equal(out.date, "2027-06-01");
  assert.match(offerWhy(out), /^Runs into a sabbatical abroad/);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
