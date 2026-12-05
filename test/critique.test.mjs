// The second read of a plan.
//
// It rewrites up to a few blocks of a finished plan on a model's say-so, so
// what it accepts has to be narrow: a real day, a real slot, a whole block,
// once each, and no more than the cap. These pin what it takes, what it drops,
// and how the plan's brief is folded back into one piece.
import assert from "node:assert/strict";
import { applyCritique, foldBrief, forgetDay, MAX_FIXES } from "../server/critique.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const block = (title) => ({ title, detail: `${title}, in detail` });
const plan = () => ({
  days: [1, 2, 3].map((day) => ({
    day,
    morning: block(`d${day} morning`),
    afternoon: block(`d${day} afternoon`),
    evening: block(`d${day} evening`),
    meal: block(`d${day} meal`),
  })),
});
const fix = (day, slot, title = "New block", detail = "What to do instead", problem = "Generic") =>
  ({ day, slot, problem, block: { title, detail } });

test("a valid fix replaces the block and remembers what was there", () => {
  const p = plan();
  const r = applyCritique(p, { verdict: "One weak afternoon.", fixes: [fix(2, "afternoon", "Tide pools", "Go at low tide.")] });
  assert.deepEqual(p.days[1].afternoon, { title: "Tide pools", detail: "Go at low tide." });
  assert.deepEqual(r.fixes, [{ day: 2, slot: "afternoon", problem: "Generic", was: "d2 afternoon" }]);
  assert.equal(r.verdict, "One weak afternoon.");
  assert.ok(!Number.isNaN(Date.parse(r.at)), "stamped with when");
});

test("the rest of the plan is left word for word", () => {
  const p = plan();
  const before = structuredClone(p);
  applyCritique(p, { fixes: [fix(1, "meal")] });
  before.days[0].meal = { title: "New block", detail: "What to do instead" };
  assert.deepEqual(p, before);
});

test("a fix to an empty slot records nothing as what was there", () => {
  const p = plan();
  delete p.days[0].evening;
  const r = applyCritique(p, { fixes: [fix(1, "evening")] });
  assert.equal(r.fixes[0].was, "");
  assert.equal(p.days[0].evening.title, "New block");
});

test("a fix to a day the plan does not have is dropped", () => {
  const p = plan();
  const before = structuredClone(p);
  const r = applyCritique(p, { fixes: [fix(9, "morning"), fix("1", "morning"), fix(undefined, "morning")] });
  assert.deepEqual(r.fixes, []);
  assert.deepEqual(p, before);
});

test("a fix to a slot that is not a slot is dropped", () => {
  const p = plan();
  const before = structuredClone(p);
  const r = applyCritique(p, { fixes: [fix(1, "night"), fix(1, "day"), fix(1, undefined), fix(1, "__proto__")] });
  assert.deepEqual(r.fixes, []);
  assert.deepEqual(p, before);
});

test("a fix with no title or no detail is dropped", () => {
  const p = plan();
  const before = structuredClone(p);
  const r = applyCritique(p, {
    fixes: [
      fix(1, "morning", "", "Has detail"),
      fix(1, "afternoon", "Has title", ""),
      fix(1, "evening", "   ", "Whitespace title"),
      { day: 1, slot: "meal", problem: "No block at all" },
    ],
  });
  assert.deepEqual(r.fixes, []);
  assert.deepEqual(p, before);
});

test("a second fix to the same block is dropped; the first stands", () => {
  const p = plan();
  const r = applyCritique(p, { fixes: [fix(1, "morning", "First"), fix(1, "morning", "Second")] });
  assert.equal(r.fixes.length, 1);
  assert.equal(p.days[0].morning.title, "First");
  assert.equal(r.fixes[0].was, "d1 morning", "and was is the original, not the first fix");
});

test("a dropped fix does not use up the same block for a good one", () => {
  const p = plan();
  const r = applyCritique(p, { fixes: [fix(1, "morning", ""), fix(1, "morning", "Good")] });
  assert.equal(r.fixes.length, 1);
  assert.equal(p.days[0].morning.title, "Good");
});

test(`no more than ${MAX_FIXES} fixes are applied`, () => {
  assert.equal(MAX_FIXES, 4);
  const p = plan();
  const many = [];
  for (const day of [1, 2, 3]) for (const slot of ["morning", "afternoon", "evening", "meal"]) many.push(fix(day, slot, `${day} ${slot}`));
  const r = applyCritique(p, { fixes: many });
  assert.equal(r.fixes.length, MAX_FIXES);
  assert.deepEqual(r.fixes.map((f) => `${f.day}:${f.slot}`), ["1:morning", "1:afternoon", "1:evening", "1:meal"]);
  assert.equal(p.days[1].morning.title, "d2 morning", "the fifth is not applied");
});

test("dropped fixes do not count toward the cap", () => {
  const p = plan();
  const r = applyCritique(p, {
    fixes: [fix(9, "morning"), fix(1, "night"), fix(1, "morning"), fix(1, "afternoon"), fix(2, "morning"), fix(2, "afternoon")],
  });
  assert.equal(r.fixes.length, 4);
});

test("over-long text is cut to its limit, and whitespace collapsed", () => {
  const p = plan();
  const r = applyCritique(p, {
    verdict: "v".repeat(500),
    fixes: [fix(1, "morning", "t".repeat(500), "d".repeat(5000), "p".repeat(500))],
  });
  assert.equal(p.days[0].morning.title.length, 120);
  assert.equal(p.days[0].morning.detail.length, 1200);
  assert.equal(r.fixes[0].problem.length, 160);
  assert.equal(r.verdict.length, 300);

  applyCritique(p, { fixes: [fix(1, "evening", "  Two\n\nlines  ", "a\t\tb")] });
  assert.deepEqual(p.days[0].evening, { title: "Two lines", detail: "a b" });
});

test("no critique at all changes nothing and lists no fixes", () => {
  const p = plan();
  const before = structuredClone(p);
  for (const out of [undefined, null, {}, { fixes: null }]) {
    const r = applyCritique(p, out);
    assert.deepEqual(r.fixes, []);
    assert.equal(r.verdict, "");
  }
  assert.deepEqual(p, before);
});

test("a plan with no days takes no fixes", () => {
  const r = applyCritique({}, { fixes: [fix(1, "morning")] });
  assert.deepEqual(r.fixes, []);
});

test("the brief's three flat fields fold into one", () => {
  const p = {
    title: "Coast",
    briefMustGetRight: "  Slow mornings,\n quiet beaches  ",
    briefTensions: ["Wants remote but no long drives", "Cheap but good food"],
    briefNotThis: "A highlights tour",
  };
  const out = foldBrief(p);
  assert.equal(out, p, "in place");
  assert.deepEqual(p, {
    title: "Coast",
    brief: {
      mustGetRight: "Slow mornings, quiet beaches",
      tensions: ["Wants remote but no long drives", "Cheap but good food"],
      notThis: "A highlights tour",
    },
  });
  for (const k of ["briefMustGetRight", "briefTensions", "briefNotThis"]) assert.ok(!(k in p), `${k} removed`);
});

test("no more than three tensions, and empty ones dropped", () => {
  const p = foldBrief({ briefMustGetRight: "x", briefTensions: ["a", "", "  ", "b", "c", "d", "e"], briefNotThis: "y" });
  assert.deepEqual(p.brief.tensions, ["a", "b", "c"]);
});

test("tensions that are not a list become none", () => {
  const p = foldBrief({ briefMustGetRight: "x", briefTensions: "just one", briefNotThis: "y" });
  assert.deepEqual(p.brief.tensions, []);
});

test("brief text is cut to 300", () => {
  const p = foldBrief({ briefMustGetRight: "m".repeat(400), briefTensions: ["t".repeat(400)], briefNotThis: "n".repeat(400) });
  assert.equal(p.brief.mustGetRight.length, 300);
  assert.equal(p.brief.tensions[0].length, 300);
  assert.equal(p.brief.notThis.length, 300);
});

test("one of the two main fields is enough for a brief", () => {
  assert.deepEqual(foldBrief({ briefNotThis: "A checklist" }).brief, { mustGetRight: "", tensions: [], notThis: "A checklist" });
  assert.deepEqual(foldBrief({ briefMustGetRight: "Sunsets" }).brief, { mustGetRight: "Sunsets", tensions: [], notThis: "" });
});

test("a plan without a brief comes back unchanged", () => {
  const p = { title: "Old plan", days: [{ day: 1 }] };
  const before = structuredClone(p);
  const out = foldBrief(p);
  assert.equal(out, p);
  assert.deepEqual(p, before);
  assert.ok(!("brief" in p));
});

test("forgetting a day drops only that day's fixes", () => {
  const review = {
    verdict: "v",
    at: "2026-11-24T00:00:00.000Z",
    fixes: [
      { day: 1, slot: "morning", problem: "a", was: "x" },
      { day: 2, slot: "meal", problem: "b", was: "y" },
      { day: 1, slot: "evening", problem: "c", was: "z" },
    ],
  };
  const before = structuredClone(review);
  const out = forgetDay(review, 1);
  assert.deepEqual(out, { ...before, fixes: [before.fixes[1]] });
  assert.deepEqual(review, before, "the original review is not changed");
  assert.deepEqual(forgetDay(review, 5).fixes, before.fixes, "a day with no fixes takes none away");
});

test("a review with no fixes is returned as it is", () => {
  const bare = { verdict: "Nothing to change." };
  assert.equal(forgetDay(bare, 1), bare);
  assert.equal(forgetDay(undefined, 1), undefined);
  assert.equal(forgetDay(null, 1), null);
});

console.log(failures ? `\n${failures} failing\n` : "\ncritique: all good\n");
process.exit(failures ? 1 : 0);
