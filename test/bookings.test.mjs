// The lead-time reader, checked against the phrasings real plans actually use.
import assert from "node:assert/strict";
import { parseLead, deadlineFor, bookingKey, leadDays, classifyBooking } from "../server/bookings.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nlead times\n");

test("a range yields its lower bound - the last date still inside the window", () => {
  // Book between nine and six months out; miss six months and you've missed it.
  assert.deepEqual(parseLead("Six to nine months ahead for late August"), { n: 6, unit: "month" });
  assert.deepEqual(parseLead("Four to six months ahead"), { n: 4, unit: "month" });
  assert.deepEqual(parseLead("Two to three months ahead, as soon as the schedule loads"), { n: 2, unit: "month" });
  assert.deepEqual(parseLead("6-8 weeks out"), { n: 6, unit: "week" });
});

test("a single figure is taken as written", () => {
  assert.deepEqual(parseLead("Two months ahead, direct with a Neiafu operator"), { n: 2, unit: "month" });
  assert.deepEqual(parseLead("Six months plus"), { n: 6, unit: "month" });
  assert.deepEqual(parseLead("3 weeks before"), { n: 3, unit: "week" });
  assert.deepEqual(parseLead("a week ahead"), { n: 1, unit: "week" });
});

test("anything that isn't a lead time stays undated rather than being guessed", () => {
  for (const phrase of ["In person, Day 2", "Day 1, Nuku'alofa", "On arrival", "", null, "as soon as possible"])
    assert.equal(parseLead(phrase), null, `"${phrase}" is not a lead time`);
});

test("a bare day number is not mistaken for a lead time", () => {
  // "Day 2" has a number but no unit following it.
  assert.equal(parseLead("Day 2"), null);
});

test("deadlines count back in calendar months, not 30-day blocks", () => {
  assert.equal(deadlineFor("2027-08-25", { n: 6, unit: "month" }), "2027-02-25");
  assert.equal(deadlineFor("2027-08-25", { n: 2, unit: "month" }), "2027-06-25");
  assert.equal(deadlineFor("2027-01-10", { n: 3, unit: "month" }), "2026-10-10");
  assert.equal(deadlineFor("2027-08-25", { n: 2, unit: "week" }), "2027-08-11");
  assert.equal(deadlineFor("2027-08-25", { n: 1, unit: "year" }), "2026-08-25");
});

test("counting back from a long month onto a short one clamps instead of overshooting", () => {
  // One month before 31 March is February, not 3 March.
  assert.equal(deadlineFor("2027-03-31", { n: 1, unit: "month" }), "2027-02-28");
  assert.equal(deadlineFor("2028-03-31", { n: 1, unit: "month" }), "2028-02-29"); // leap year
});

test("no departure, or an unreadable one, means no deadline", () => {
  assert.equal(deadlineFor(null, { n: 6, unit: "month" }), null);
  assert.equal(deadlineFor("late August", { n: 6, unit: "month" }), null);
  assert.equal(deadlineFor("2027-08-25", null), null);
});

test("leads sort by real length across units", () => {
  assert.ok(leadDays({ n: 6, unit: "month" }) > leadDays({ n: 6, unit: "week" }));
  assert.equal(leadDays(null), 0);
});

test("booking keys survive rewording of everything but the item itself", () => {
  assert.equal(bookingKey("Lulutai Airlines TBU–VAV return"), "lulutai-airlines-tbu-vav-return");
  assert.equal(bookingKey("Cash in Tongan paʻanga"), "cash-in-tongan-pa-anga");
  assert.notEqual(bookingKey("Flights"), bookingKey("Lodging"));
});

test("an item in another script gets a key of its own, not an empty one", () => {
  const fuji = bookingKey("富士山 登山許可");
  const greek = bookingKey("Άδεια εισόδου");
  assert.ok(fuji && greek, "both can be ticked");
  assert.notEqual(fuji, greek, "and ticking one doesn't tick the other");
  assert.equal(fuji, "富士山-登山許可");
  assert.equal(bookingKey("Tórshavn ferry"), "t-rshavn-ferry", "a key already saved stays the same");
  assert.equal(bookingKey("—"), "", "nothing to key on is still nothing");
});

test("the planner's own kind is taken over any guess", () => {
  assert.equal(classifyBooking({ item: "Lodging in Neiafu", kind: "permit" }), "permit");
  assert.equal(classifyBooking({ item: "Trail permit", kind: "booking" }), "booking");
  assert.equal(classifyBooking({ item: "Car", kind: "nonsense" }), "booking", "an unknown kind falls back");
});

test("older plans without a kind are read from what the line is named after", () => {
  assert.equal(classifyBooking({ item: "Marcos y Cordero (PR LP 1) permit" }), "permit");
  assert.equal(classifyBooking({ item: "Four whale-swim days with one licensed operator" }), "permit");
  assert.equal(classifyBooking({ item: "Lodging in Neiafu with a drying veranda" }), "booking");
});

test("a note is never read for this, because notes talk about permits they deny", () => {
  // Both of these were wrongly badged when the note counted - the second says
  // outright that no permit exists.
  assert.equal(classifyBooking({ item: "The Punalu'u studio", note: "rentals are subject to permit rules" }), "booking");
  assert.equal(classifyBooking({ item: "Nothing else", note: "There is no permit for Manamana" }), "booking");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
