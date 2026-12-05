// What the app has cost, counted honestly.
//
// Tokens are the measurement and money is a label put on them afterwards,
// because the price list in the source will go stale and a stale price should
// make a wrong label, never a wrong number in the file.
import assert from "node:assert/strict";
import { tokensOf, costOf, record, readSpend, PRICES } from "../server/spend.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const USAGE = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 200, cache_creation_input_tokens: 100 };

test("the four counts a response reports are all read", () => {
  assert.deepEqual(tokensOf(USAGE), { in: 1000, out: 500, cacheRead: 200, cacheWrite: 100 });
});

test("a response missing counts reads as zero, not as NaN", () => {
  // A cost record with NaN in it is worse than no cost record: it poisons
  // every total it is ever added to.
  assert.deepEqual(tokensOf({}), { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
  assert.deepEqual(tokensOf(), { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
  assert.deepEqual(tokensOf({ input_tokens: "x" }), { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
});

test("money is worked out per million, and cached input is cheaper", () => {
  const p = PRICES["claude-opus-5"];
  const usd = costOf("claude-opus-5", { in: 1_000_000, out: 0, cacheRead: 0, cacheWrite: 0 });
  assert.equal(usd, p.in, "a million input tokens costs the input price");

  const cached = costOf("claude-opus-5", { in: 0, out: 0, cacheRead: 1_000_000, cacheWrite: 0 });
  assert.ok(cached < usd, "and a million cached ones cost less");
});

test("a model with no published price costs null, not nothing", () => {
  // Showing $0.00 for a model this build has never heard of is a lie; a gap
  // is a gap.
  assert.equal(costOf("some-model-from-next-year", { in: 1000, out: 1000, cacheRead: 0, cacheWrite: 0 }), null);
});

test("calls accumulate, by day and by what they were for", () => {
  const at = new Date("2026-10-18T12:00:00Z");
  let spend = record(null, { what: "itinerary", model: "claude-opus-5", usage: USAGE, at });
  spend = record(spend, { what: "itinerary", model: "claude-opus-5", usage: USAGE, at });
  spend = record(spend, { what: "feed", model: "claude-opus-5", usage: USAGE, at });

  assert.equal(spend.calls, 3);
  assert.equal(spend.tokens.in, 3000);
  assert.equal(spend.byKind.itinerary.in, 2000, "two itineraries");
  assert.equal(spend.byKind.feed.in, 1000);
  assert.equal(spend.byDay["2026-10-18"].in, 3000);
  assert.equal(spend.since, "2026-10-18", "and it remembers when counting started");
});

test("a second day is its own row, and the first is kept", () => {
  let spend = record(null, { what: "feed", model: "claude-opus-5", usage: USAGE, at: new Date("2026-10-18T12:00:00Z") });
  spend = record(spend, { what: "feed", model: "claude-opus-5", usage: USAGE, at: new Date("2026-10-19T12:00:00Z") });

  assert.deepEqual(Object.keys(spend.byDay).sort(), ["2026-10-18", "2026-10-19"]);
  assert.equal(spend.since, "2026-10-18");
});

test("more than a year of days is pruned from the oldest end", () => {
  let spend = null;
  for (let i = 0; i < 400; i++) {
    const at = new Date(Date.UTC(2026, 0, 1 + i));
    spend = record(spend, { what: "feed", model: "claude-opus-5", usage: USAGE, at });
  }
  const days = Object.keys(spend.byDay).sort();
  assert.equal(days.length, 365, "a year of days is plenty to draw");
  assert.equal(spend.calls, 400, "but every call is still counted in the total");
  assert.ok(days[0] > "2026-01-01", "and it is the oldest that went");
});

test("nothing spent reads as nothing, rather than as a zeroed report", () => {
  assert.equal(readSpend(null, "claude-opus-5"), null);
  assert.equal(readSpend({ calls: 0 }, "claude-opus-5"), null);
});

test("the report puts the most expensive kind first, with money attached", () => {
  const at = new Date("2026-10-18T12:00:00Z");
  let spend = record(null, { what: "feed", model: "claude-opus-5", usage: { input_tokens: 100, output_tokens: 10 }, at });
  spend = record(spend, { what: "itinerary", model: "claude-opus-5", usage: { input_tokens: 9000, output_tokens: 8000 }, at });

  const out = readSpend(spend, "claude-opus-5");
  assert.equal(out.calls, 2);
  assert.equal(out.byKind[0].what, "itinerary", "the one that actually costs something leads");
  assert.ok(out.byKind[0].usd > out.byKind[1].usd);
  assert.ok(out.total.usd > 0);
  assert.equal(out.priced, true, "and it says the figure is a priced one");
});

test("an unpriced model reports its tokens and says the money is unknown", () => {
  const spend = record(null, { what: "feed", model: "x", usage: USAGE, at: new Date("2026-10-18T12:00:00Z") });
  const out = readSpend(spend, "some-model-from-next-year");

  assert.equal(out.priced, false, "so the screen can say the number is missing rather than zero");
  assert.equal(out.total.usd, null);
  assert.equal(out.total.in, 1000, "the tokens are still the tokens");
});

test("calls to different models are each priced at their own model's rate", () => {
  const at = new Date("2026-10-26T12:00:00Z");
  const million = { output_tokens: 1_000_000 };
  let spend = record(null, { what: "itinerary", model: "claude-opus-5-5", usage: million, at });
  spend = record(spend, { what: "locate", model: "claude-haiku-5-5", usage: million, at });
  const out = readSpend(spend, "claude-opus-5-5");
  assert.equal(out.total.usd, PRICES["claude-opus-5-5"].out + PRICES["claude-haiku-5-5"].out);
  assert.equal(out.byKind.find((k) => k.what === "locate").usd, PRICES["claude-haiku-5-5"].out, "a Haiku lookup at Haiku prices");
  assert.equal(out.byDay[0].usd, out.total.usd, "and the day adds up the same way");
});

test("a record from before the split is priced as the one model there was", () => {
  // Written by the old record(): tokens with no model attached.
  const old = { calls: 1, tokens: { in: 0, out: 1_000_000, cacheRead: 0, cacheWrite: 0 },
    byKind: { feed: { in: 0, out: 1_000_000, cacheRead: 0, cacheWrite: 0 } }, byDay: {}, models: { "claude-opus-5": 1 }, since: "2026-10-01" };
  assert.equal(readSpend(old, "claude-opus-5-5").total.usd, PRICES["claude-opus-5"].out);
  const next = record(old, { what: "feed", model: "claude-opus-5-5", usage: { output_tokens: 1_000_000 }, at: new Date("2026-10-26T12:00:00Z") });
  assert.equal(readSpend(next, "claude-opus-5-5").total.usd, PRICES["claude-opus-5"].out + PRICES["claude-opus-5-5"].out, "and carries on correctly");
});

console.log(failures ? `\n${failures} failing\n` : "\nspend: all good\n");
process.exit(failures ? 1 : 0);
