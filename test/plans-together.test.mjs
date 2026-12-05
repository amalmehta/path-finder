// The pieces that look across plans or at a plan from home: the usual kit
// on every list, a rough journey, a year's plans added up, the free tidy,
// and a pin's own words. Run with: npm test
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { packingFor, travelGuess, yearTotal, stillOpen } = await import("../public/lib.js");
const { wantsAutoTidy } = await import("../server/learnings.js");
const { pinWords } = await import("../server/nearby.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nplans together\n");

test("the usual kit joins every list, less what the plan already says", () => {
  const { own, kit } = packingFor({ packing: ["Boots", "Passport"] }, ["passport", "Earplugs"]);
  assert.deepEqual(own, ["Boots", "Passport"]);
  assert.deepEqual(kit, ["Earplugs"], "the plan's own Passport stands for the kit's");
  const trip = { departure: "2027-03-10", itinerary: { packing: ["Boots"] }, packed: { Boots: true }, bookings: [] };
  assert.deepEqual(stillOpen(trip, "2027-03-05", ["Earplugs"]), { days: 5, bookings: [], packing: 1, news: 0 }, "and is still to pack");
});

test("a rough journey: a drive close by, flying further, with changes the further it is", () => {
  assert.deepEqual(travelGuess(232), { hours: 3, changes: 0, drive: true });
  assert.deepEqual(travelGuess(2404), { hours: 4, changes: 0, drive: false });
  assert.deepEqual(travelGuess(6836), { hours: 12, changes: 1, drive: false });
  assert.deepEqual(travelGuess(11000), { hours: 19, changes: 2, drive: false });
  assert.equal(travelGuess(null), null);
});

test("a year's plans added up in one currency; past, far off, and unreadable ones apart", () => {
  const fx = { base: "EUR", rates: { USD: 1.1, DKK: 7.5 } };
  const plans = [
    { on: "2027-03-10", cost: { lo: 7500, hi: 15000, cur: "DKK" } },
    { on: "2027-05-20", cost: { lo: 740, hi: 740, cur: "USD" } },
    { on: "2028-06-01", cost: { lo: 1, hi: 1, cur: "USD" } },
    { on: "2026-01-01", cost: { lo: 1, hi: 1, cur: "USD" } },
    { on: "2027-02-01", cost: null },
    { on: null, cost: { lo: 1, hi: 1, cur: "USD" } },
  ];
  const sum = yearTotal(plans, { fx, to: "USD", today: "2026-11-29", when: (p) => p.on, cost: (p) => p.cost });
  assert.equal(sum.counted, 2);
  assert.equal(sum.unknown, 1);
  assert.equal(sum.lo, 1100 + 740);
  assert.equal(sum.hi, 2200 + 740);
  assert.equal(yearTotal([], { fx, to: "USD", today: "2026-11-29", when: () => null, cost: () => null }), null);
});

test("the free tidy runs without a key, and doesn't stand in for the model's once a key works", () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => ({ text: `L${i}` }));
  assert.equal(wantsAutoTidy({ learnings: lines(86) }, { offline: true }), true);
  const afterFree = { learnings: lines(86), lastTidy: { offline: true, before: 86, after: 86 } };
  assert.equal(wantsAutoTidy(afterFree, { offline: true }), false, "not again for free until ten more");
  assert.equal(wantsAutoTidy(afterFree), true, "but the model's tidy still wants doing");
  assert.equal(wantsAutoTidy({ learnings: lines(86), lastTidy: { before: 86, after: 70 } }), true, "70 + 10 reached");
  assert.equal(wantsAutoTidy({ learnings: lines(30) }, { offline: true }), false, "not under 40");
});

test("a pin turned from a vague line says so, rather than passing the line off as a note", () => {
  assert.equal(pinWords({ yourNote: "You wrote: Norway" }), 'from your line "Norway"');
  assert.equal(pinWords({ yourNote: "Go in May" }), "Go in May");
  assert.equal(pinWords({ experience: "Kayak the fjord", yourNote: "You wrote: x" }), "Kayak the fjord");
  assert.equal(pinWords({}), "");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
