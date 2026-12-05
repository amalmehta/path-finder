// The eval's quality checks, on plans written by hand, so they are known to
// catch what they claim to before a run that costs money relies on them.
import assert from "node:assert/strict";
import { blocksOf, genericBlocks, qualityChecks, judgeSample } from "../scripts/eval-checks.mjs";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`); }
};

const block = (title, detail = "") => ({ title, detail });
const plan = (days, more = {}) => ({
  destination: "Faroe Islands",
  itinerary: { destination: "Faroe Islands", days, basecamps: [{ name: "Vágur" }], review: { verdict: "Holds." }, brief: { mustGetRight: "No car." }, ...more },
});

test("blocks are read from every slot, title and detail together", () => {
  const b = blocksOf({ days: [{ day: 1, morning: block("Ferry", "to Suðuroy"), evening: "plain text", meal: null }] });
  assert.deepEqual(b.map((x) => `${x.slot}:${x.text}`), ["morning:Ferry. to Suðuroy", "evening:plain text"]);
});

test("stock phrases are counted per block", () => {
  const hits = genericBlocks({ days: [
    { day: 1, morning: block("Explore the old town at your leisure"), afternoon: block("Ferry to Sandoy at 14:10") },
    { day: 2, evening: block("Dinner", "Enjoy local cuisine in a vibrant square") },
  ] });
  assert.equal(hits.length, 2, "one hit per block, however many phrases");
  assert.deepEqual(hits.map((h) => h.day), [1, 2]);
});

test("a brief's hard limit is caught on the day that breaks it", () => {
  const c = { forbid: [/\b(rent|hire)(ing)? (a |the )?car\b/i] };
  const ok = qualityChecks(c, plan([{ day: 1, morning: block("Bus 300 to Tórshavn") }]));
  assert.equal(ok["keeps the brief's hard limits"], true);
  const bad = qualityChecks(c, plan([{ day: 1, morning: block("Pick up keys"), afternoon: block("Hire a car at the airport") }]));
  assert.match(String(bad["keeps the brief's hard limits"]), /day 1 afternoon: Hire a car/);
});

test("a ruled-out destination, the wrong number of bases, and a skipped second read all fail", () => {
  const c = { notDestination: /caribbean|jamaica/i, basecamps: 1 };
  const p = plan([], { basecamps: [{}, {}] });
  p.destination = "Jamaica";
  delete p.itinerary.review;
  const out = qualityChecks(c, p);
  assert.match(String(out["goes nowhere the brief ruled out"]), /Jamaica/);
  assert.match(String(out["as many bases as asked"]), /2 basecamps/);
  assert.match(String(out["the second read ran"]), /no review/);
  assert.equal(out["says what it must get right"], true);
});

test("a clean plan passes everything", () => {
  const out = qualityChecks({}, plan([{ day: 1, morning: block("Ferry to Suðuroy at 07:45", "Smyril, 2h") }]));
  for (const [name, v] of Object.entries(out)) assert.equal(v, true, name);
});

test("the judge sees the same spread of blocks every run, and no backups", () => {
  const days = Array.from({ length: 6 }, (_, i) => ({ day: i + 1, morning: block(`m${i}`), afternoon: block(`a${i}`), evening: block(`e${i}`), backup: block(`b${i}`) }));
  const a = judgeSample({ days }).map((b) => b.text);
  assert.equal(a.length, 8);
  assert.deepEqual(judgeSample({ days }).map((b) => b.text), a);
  assert.ok(!a.some((t) => t.startsWith("b")), "a backup is not the plan");
  assert.ok(a[0].startsWith("m0") && a.at(-1).includes("5"), "from the first day to the last");
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
