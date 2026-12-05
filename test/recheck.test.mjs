// Which trips have their facts checked again unasked, and what counts as new.
import assert from "node:assert/strict";
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { dueForRecheck, newClaims } = await import("../server/recheck.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const today = "2027-02-01";
const trip = (id, departure, facts, extra = {}) => ({
  id, destination: `Place ${id}`, departure, itinerary: { days: [] },
  facts: facts && { checkedOn: facts, forWhen: "March 2027", items: [{ claim: "x" }] }, ...extra,
});

test("leaving in one to eight weeks, with facts a fortnight old: due, soonest first", () => {
  const due = dueForRecheck([trip("b", "2027-03-20", "2027-01-01"), trip("a", "2027-03-01", "2027-01-10")], today);
  assert.deepEqual(due.map((t) => t.id), ["a", "b"]);
});

test("too soon, too far, freshly checked, or checked unasked this week: not due", () => {
  const due = dueForRecheck([
    trip("soon", "2027-02-05", "2026-12-01"),
    trip("far", "2027-06-01", "2026-12-01"),
    trip("fresh", "2027-03-01", "2027-01-25"),
    trip("again", "2027-03-01", "2026-12-01", { factsAutoAt: "2027-01-29T08:00:00Z" }),
    trip("offline", "2027-03-01", "2026-12-01", { itinerary: { offline: true } }),
  ], today);
  assert.deepEqual(due.map((t) => t.id), []);
});

test("facts checked for another month or passport are due however recent", () => {
  const t = trip("m", "2027-03-01", "2027-01-30");
  t.facts.forWhen = "June 2027";
  assert.deepEqual(dueForRecheck([t], today).map((x) => x.id), ["m"]);
  const p = trip("p", "2027-03-01", "2027-01-30");
  p.facts.forWhen = "March 2027";
  assert.deepEqual(dueForRecheck([p], today, "Indian").map((x) => x.id), ["p"], "checked before a passport was named");
});

test("new is new words, whatever the case or spacing", () => {
  assert.deepEqual(newClaims({ items: [{ claim: "Ferries run daily." }] },
    { items: [{ claim: "ferries run daily. " }, { claim: "The pass closes 30 April." }] }), ["The pass closes 30 April."]);
  assert.deepEqual(newClaims(null, { items: [{ claim: "a" }] }), ["a"]);
});

console.log(failures ? `\n${failures} failing\n` : "\nrecheck: all good\n");
process.exit(failures ? 1 : 0);
