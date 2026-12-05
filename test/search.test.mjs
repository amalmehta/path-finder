// Searching inside the plans themselves.
import assert from "node:assert/strict";
import { searchPlans } from "../server/search.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const trip = (id, it, extra = {}) => ({ id, itinerary: it, ...extra });
const faroe = trip("f", {
  premise: "A week you cannot be reached in.",
  basecamps: [{ name: "Tvøroyri", whyHere: "The ferry lands here." }],
  days: [
    { day: 1, theme: "Arrive", morning: { title: "Ferry from Tórshavn", detail: "Smyril sails at 07:30." }, afternoon: { title: "Rest", detail: "" } },
    { day: 2, theme: "The cliff", evening: { title: "Beinisvørð at dusk", detail: "The highest sea cliff on the island." } },
  ],
  bookNow: [{ item: "Ferry car space", note: "Fills in summer." }],
  packing: ["Wool, not cotton"],
});

test("a word written in a day is found, with where it is and the words round it", () => {
  const found = searchPlans([faroe], "sea cliff");
  assert.equal(found.length, 1);
  assert.equal(found[0].where, "Day 2, evening");
  assert.match(found[0].snippet, /highest sea cliff on the island/);
});

test("every part of a plan is read: bases, bookings, packing", () => {
  assert.deepEqual(searchPlans([faroe], "ferry").map((f) => f.where), ["Where you sleep", "Day 1, morning", "Book ahead"]);
  assert.equal(searchPlans([faroe], "wool")[0].where, "Packing");
});

test("any case, one letter is too few, a plan with nothing written is skipped", () => {
  assert.equal(searchPlans([faroe], "TVØROYRI").length, 1);
  assert.deepEqual(searchPlans([faroe], "a"), []);
  assert.deepEqual(searchPlans([trip("x", null)], "ferry"), []);
});

test("one long plan can't fill the list", () => {
  const long = trip("l", { days: Array.from({ length: 20 }, (_, i) => ({ day: i + 1, theme: "walk" })) });
  assert.equal(searchPlans([long, faroe], "walk").length, 6);
  assert.equal(searchPlans([long], "walk", { perTrip: 50, limit: 5 }).length, 5);
});

test("a set-aside plan is still found, and says so", () => {
  assert.equal(searchPlans([{ ...faroe, archivedAt: "2026-11-01" }], "wool")[0].archived, true);
});

console.log(failures ? `\n${failures} failing\n` : "\nsearch: all good\n");
process.exit(failures ? 1 : 0);
