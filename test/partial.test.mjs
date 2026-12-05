// Reading a plan while it is still being written: only what is finished.
import assert from "node:assert/strict";
import { partialPlan } from "../server/partial.js";
import { startJob, publicJob } from "../server/jobs.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`); }
};

const block = (title) => ({ title, detail: `About ${title}, with "quotes", braces {} and a ] or two.` });
const PLAN = {
  briefMustGetRight: "A week you cannot be reached in.",
  briefTensions: ["Quiet, but \"Kyoto in November\""],
  title: "The Unreachable Week",
  destination: "Suðuroy",
  headline: "Seven days off the grid.",
  tripLength: 3,
  basecamps: [{ name: "Tvøroyri", nights: 3 }],
  days: [1, 2, 3].map((n) => ({ day: n, theme: `Day ${n} shape`, morning: block(`M${n}`), afternoon: block(`A${n}`), evening: block(`E${n}`), meal: block(`F${n}`), backup: "x", budgetNote: "y" })),
  bookNow: [],
};
const full = JSON.stringify(PLAN, null, 1);

test("nothing written yet is nothing shown", () => {
  assert.equal(partialPlan(""), null);
  assert.equal(partialPlan('{"briefMustGetRight": "A week you can'), null, "half a sentence is not shown");
});

test("the brief and the title show as soon as they are finished", () => {
  const upTo = full.slice(0, full.indexOf('"destination"'));
  const p = partialPlan(upTo);
  assert.equal(p.mustGetRight, "A week you cannot be reached in.");
  assert.equal(p.title, "The Unreachable Week");
  assert.deepEqual(p.days, []);
});

test("each day shows once it is whole, and never half of one", () => {
  const cut = full.indexOf('"day": 3');
  const p = partialPlan(full.slice(0, cut));
  assert.equal(p.tripLength, 3);
  assert.deepEqual(p.days.map((d) => d.day), [1, 2], "the third is still being written");
  assert.deepEqual(p.days[0].slots, ["M1", "A1", "E1"]);
  assert.equal(p.days[1].theme, "Day 2 shape");
});

test("at every cut, what is read is a prefix of the whole plan", () => {
  // Strings full of braces and quotes must not throw the count off anywhere.
  let last = 0;
  for (let i = 0; i <= full.length; i += 7) {
    const p = partialPlan(full.slice(0, i));
    const n = p?.days.length || 0;
    assert.ok(n >= last, `days went backwards at ${i}`);
    last = n;
  }
  assert.equal(partialPlan(full).days.length, 3);
});

test("compact JSON reads the same as spaced", () => {
  const p = partialPlan(JSON.stringify(PLAN));
  assert.equal(p.days.length, 3);
  assert.equal(p.headline, "Seven days off the grid.");
});

// A job that peeks shows what is finished while it runs, and lets go of the
// text once it is done.
let release;
const job = startJob({ owner: "t", kind: "plan", label: "x", peek: partialPlan }, ({ progress }) => {
  progress(full.length, full.slice(0, full.indexOf('"day": 3')));
  return new Promise((r) => { release = r; });
});
await new Promise((r) => setTimeout(r, 0));
test("a running plan's job says which days are finished", () => {
  assert.deepEqual(publicJob(job).soFar.days.map((d) => d.day), [1, 2]);
  assert.ok(!("text" in publicJob(job)), "the raw text is not sent to the page");
});
release({ ok: true });
await new Promise((r) => setTimeout(r, 0));
test("and a finished one says nothing so far and keeps no text", () => {
  assert.equal(publicJob(job).soFar, null);
  assert.equal(job.text, null);
});
const plain = startJob({ owner: "t", kind: "other", label: "y" }, ({ progress }) => { progress(5, "{\"a\""); return new Promise(() => {}); });
await new Promise((r) => setTimeout(r, 0));
test("a job that does not peek keeps no text at all", () => {
  assert.equal(plain.text, null);
  assert.equal(publicJob(plain).soFar, null);
});

console.log(failures ? `\n${failures} failing\n` : "\npartial: all good\n");
process.exit(failures ? 1 : 0);
