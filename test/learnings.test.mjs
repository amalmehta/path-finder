// The learnings tidy: what of the model's answer is taken, and what never moves.
import assert from "node:assert/strict";
import { foldLearnings, offlineTidy, wantsAutoTidy, landTidy, AUTO_TIDY_OVER, AUTO_TIDY_AGAIN_AFTER } from "../server/learnings.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`); }
};

const L = (text, more = {}) => ({ text, source: "Faroes", at: "2026-10-01T00:00:00Z", ...more });

test("merged learnings replace what they name, and the rest stay as they were", () => {
  const list = [
    L("Likes cold light", { at: "2026-09-01T00:00:00Z" }),
    L("Prefers low winter sun", { source: "Lofoten", at: "2026-10-05T00:00:00Z" }),
    L("Travels alone"),
    L("Wants a car", { pinned: true }),
  ];
  const out = foldLearnings(list, { learnings: [{ text: "  Drawn to low, cold light  ", from: [1, 2] }], dropped: [] });
  assert.equal(out.before, 4);
  assert.equal(out.after, 3);
  assert.equal(out.merged, 1);
  const m = out.learnings.find((l) => l.mergedFrom === 2);
  assert.equal(m.text, "Drawn to low, cold light");
  assert.equal(m.source, "Faroes, Lofoten");
  assert.equal(m.at, "2026-10-05T00:00:00Z", "dated by its newest source");
  assert.ok(out.learnings.some((l) => l.text === "Travels alone"), "not mentioned: kept");
  assert.ok(out.learnings.some((l) => l.text === "Wants a car" && l.pinned), "kept on purpose: untouched");
});

test("a learning kept on purpose can't be merged or dropped, and nothing is used twice", () => {
  const list = [L("A", { pinned: true }), L("B"), L("C")];
  const out = foldLearnings(list, {
    learnings: [{ text: "AB", from: [1, 2] }, { text: "B again", from: [2] }, { text: "nothing", from: [9, 0, -1] }],
    dropped: [{ n: 1, why: "old" }, { n: 3, why: "They changed their mind." }, { n: 3, why: "twice" }],
  });
  assert.deepEqual(out.learnings.map((l) => l.text).sort(), ["A", "AB"]);
  assert.equal(out.dropped.length, 1);
  assert.equal(out.dropped[0].text, "C");
  assert.equal(out.dropped[0].why, "They changed their mind.");
});

test("an empty or broken answer changes nothing", () => {
  const list = [L("A"), L("B")];
  for (const bad of [{}, null, { learnings: [{ text: "", from: [1] }] }, { learnings: "x" }]) {
    const out = foldLearnings(list, /** @type {any} */ (bad));
    assert.deepEqual(out.learnings.map((l) => l.text), ["A", "B"]);
  }
});

test("offline, only exact repeats are folded together", () => {
  const list = [L("Likes ferries."), L("likes  ferries"), L("Likes trains"), L("Likes ferries", { pinned: true })];
  const plan = offlineTidy(list);
  assert.deepEqual(plan.learnings, [{ text: "Likes ferries.", from: [1, 2] }]);
  const out = foldLearnings(list, plan);
  assert.equal(out.after, 3);
});

test("it tidies on its own only once well past what a prompt takes, and not again straight away", () => {
  const many = (n) => ({ learnings: Array.from({ length: n }, (_, i) => L(`line ${i}`)) });
  assert.equal(wantsAutoTidy(many(AUTO_TIDY_OVER)), false, "at the line, not yet");
  assert.equal(wantsAutoTidy(many(AUTO_TIDY_OVER + 1)), true, "past it, never tidied");
  assert.equal(wantsAutoTidy({ ...many(86), lastTidy: { after: 80 } }), false, "a pass that merged little is not run again at once");
  assert.equal(wantsAutoTidy({ ...many(90), lastTidy: { after: 90 - AUTO_TIDY_AGAIN_AFTER } }), true, "but is once enough new lines have come in");
  assert.equal(wantsAutoTidy({}), false);
});

test("a tidy lands on the list as it is now, or not at all", () => {
  const a = L("a"), b = L("b"), c = L("c"), merged = L("a and b");
  assert.deepEqual(landTidy([a, b], [a, b, c], [merged]), [merged, c], "learned while it read: kept on the end");
  assert.equal(landTidy([a, b], [a, c], [merged]), null, "a line it was shown has been forgotten: not applied");
  assert.deepEqual(landTidy([a, b], [a, b], [merged]), [merged]);
});

console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
