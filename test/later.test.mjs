// The key tried before it is needed, and work nobody is waiting for sent as a
// batch at half price and landed when it comes back - against a mock API.
// Run with: npm test
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

let keyMode = "ok"; // "ok" | "bad" | "gone"
let batchMode = "take"; // "take" | "refuse"
let ended = false;
let answer = null; // the message a finished batch holds
const sent = [];

const MESSAGE = (content, extra = {}) => ({
  id: "msg_b", type: "message", role: "assistant", model: "claude-sonnet-5-5",
  content, stop_reason: "end_turn", stop_sequence: null,
  usage: { input_tokens: 1000, output_tokens: 200 }, ...extra,
});

let base = "";
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const json = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url.startsWith("/v1/models/")) {
      if (keyMode === "bad") return json(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
      if (keyMode === "gone") return json(404, { type: "error", error: { type: "not_found_error", message: "model" } });
      return json(200, { type: "model", id: "claude-opus-5-5", display_name: "Opus", created_at: "2026-01-01T00:00:00Z" });
    }
    const batch = () => ({
      id: "msgbatch_1", type: "message_batch", processing_status: ended ? "ended" : "in_progress",
      request_counts: { processing: ended ? 0 : 1, succeeded: ended ? 1 : 0, errored: 0, canceled: 0, expired: 0 },
      created_at: "2026-11-28T00:00:00Z", expires_at: "2026-11-29T00:00:00Z", ended_at: ended ? "2026-11-28T00:10:00Z" : null,
      cancel_initiated_at: null, archived_at: null,
      results_url: ended ? `${base}/v1/messages/batches/msgbatch_1/results` : null,
    });
    if (req.method === "POST" && req.url.startsWith("/v1/messages/batches")) {
      if (batchMode === "refuse") return json(404, { type: "error", error: { type: "not_found_error", message: "no batches" } });
      sent.push(JSON.parse(raw));
      return json(200, batch());
    }
    if (req.url.startsWith("/v1/messages/batches/msgbatch_1/results")) {
      res.writeHead(200, { "content-type": "application/x-jsonl" });
      return res.end(JSON.stringify({ custom_id: "x", result: { type: "succeeded", message: answer } }) + "\n");
    }
    if (req.url.startsWith("/v1/messages/batches/msgbatch_1")) return json(200, batch());
    json(404, { type: "error", error: { type: "not_found_error", message: req.url } });
  });
});
await new Promise((r) => api.listen(0, r));
base = `http://127.0.0.1:${api.address().port}`;

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-later-"));
process.env.ANTHROPIC_BASE_URL = base;
process.env.ANTHROPIC_API_KEY = "sk-ant-test-key";
process.env.PATH_FINDER_DATA_DIR = dataDir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";

const { load, save } = await import("../server/store.js");
const { checkKey, keyStatus, keyUsable, watchSpend } = await import("../server/claude.js");
const { collectLater, pending } = await import("../server/later.js");
const { tidyIfDue } = await import("../server/tidy.js");
const { recheckDue } = await import("../server/recheck.js");
const { costOf, PRICES } = await import("../server/spend.js");

const spent = [];
watchSpend((x) => spent.push(x));

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.stack}`); }
};

console.log("\nthe key, and work that can wait\n");

await test("the key is tried for nothing and said: works, rejected, or no model", async () => {
  assert.equal(keyStatus(), "unchecked", "not tried yet");
  assert.equal(await checkKey(), "ok");
  keyMode = "bad";
  assert.equal(await checkKey(), "bad");
  assert.equal(keyUsable(), false, "nothing is sent unasked on a rejected key");
  keyMode = "gone";
  assert.equal(await checkKey(), "no-model");
  keyMode = "ok";
  assert.equal(await checkKey(), "ok");
  assert.equal(spent.length, 0, "trying the key spent nothing");
});

await test("a long list is tidied on its own, as a batch, and lands only when it is back", async () => {
  const s = load();
  s.cache.learnings = Array.from({ length: 45 }, (_, i) => ({ text: `Line ${i + 1}`, source: "Somewhere", at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z` }));
  s.cache.learnings[1].text = "Line 1, again";
  save();
  await tidyIfDue();
  assert.equal(sent.length, 1, "sent as a batch");
  assert.equal(sent[0].requests[0].params.model, "claude-sonnet-5-5", "on the tidy's own model");
  assert.equal(pending(load(), "tidy").length, 1, "kept, so a quit does not lose it");
  assert.equal(tidyIfDue(), null, "not sent twice while one is out");

  // Not back yet: nothing changes.
  assert.deepEqual(await collectLater(), []);
  assert.equal(load().cache.learnings.length, 45);

  // A line learned while it was out stays on the end.
  load().cache.learnings.push({ text: "Learned meanwhile", source: "Elsewhere", at: "2026-11-28T00:00:00Z" });
  save();
  ended = true;
  answer = MESSAGE([{ type: "text", text: JSON.stringify({ learnings: [{ text: "Line 1, merged", from: [1, 2] }], dropped: [] }) }]);
  const landed = await collectLater();
  assert.equal(landed.length, 1, "landed");
  const now = load().cache;
  assert.equal(now.learnings.length, 45, "two merged into one, one learned since kept");
  assert.ok(now.learnings.some((l) => l.text === "Line 1, merged"), "the merged line is in");
  assert.ok(!now.learnings.some((l) => l.text === "Line 1, again"), "and the two it came from are not");
  assert.equal(now.learnings.at(-1).text, "Learned meanwhile");
  assert.equal(now.lastTidy.batched, true);
  assert.ok(now.learningsBefore, "and it can be undone");
  assert.equal(pending(load()).length, 0, "nothing left out");
  assert.equal(spent.at(-1).model, "claude-sonnet-5-5+batch", "recorded at the batch price");
});

await test("a tidy that comes back after a line it read was forgotten is not landed", async () => {
  sent.length = 0; ended = false;
  const s = load();
  s.cache.lastTidy = null;
  save();
  await tidyIfDue();
  assert.equal(sent.length, 1);
  load().cache.learnings.splice(3, 1); // forgotten while it was out
  save();
  const before = load().cache.learnings.map((l) => l.text);
  ended = true;
  await collectLater();
  assert.deepEqual(load().cache.learnings.map((l) => l.text), before, "the list as they left it");
  assert.equal(pending(load()).length, 0, "and it is not waited for again");
});

await test("a dated trip's facts go as a batch and land with what is new", async () => {
  sent.length = 0; ended = false;
  const dep = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const s = load();
  s.trips.push({ id: "t1", destination: "Værøy", departure: dep, status: "planned", itinerary: { days: [] }, archivedAt: null,
    facts: { checkedOn: "2026-09-01", forWhen: "x", items: [{ claim: "The ferry runs daily." }] } });
  save();
  const done = await recheckDue();
  assert.deepEqual(done, [{ id: "t1", sent: true }]);
  assert.ok(sent[0].requests[0].params.tools[0].type.startsWith("web_search"), "the search goes in the batch");
  assert.equal(await recheckDue().then((d) => d.length), 0, "not sent again while it is out");
  ended = true;
  const cite = [{ type: "web_search_result_location", url: "https://ferry.example", title: "Ferry", cited_text: "x" }];
  answer = MESSAGE([
    { type: "text", text: "The ferry runs daily.", citations: cite },
    { type: "text", text: "\nThe Bodø ferry takes no cars in winter.", citations: cite },
  ]);
  await collectLater();
  const t = load().trips.find((x) => x.id === "t1");
  assert.equal(t.facts.items.length, 2);
  assert.deepEqual(t.factsNews.claims, ["The Bodø ferry takes no cars in winter."]);
});

await test("where no batch can be made, the tidy runs live as before", async () => {
  sent.length = 0; batchMode = "refuse";
  const s = load();
  s.cache.lastTidy = null;
  s.cache.learnings.push(...Array.from({ length: 12 }, (_, i) => ({ text: `More ${i}`, at: "2026-11-01T00:00:00Z" })));
  save();
  // The live call goes to /v1/messages, which this mock does not answer: it
  // fails quietly and the list is as it was, which is the promise.
  const n = load().cache.learnings.length;
  await tidyIfDue();
  assert.equal(load().cache.learnings.length, n);
  assert.equal(pending(load()).length, 0, "nothing kept as out");
  batchMode = "take";
});

await test("a batch that refuses the request inside it sends that kind live from then on", async () => {
  sent.length = 0; ended = false;
  const s = load();
  const t = s.trips.find((x) => x.id === "t1");
  t.facts.checkedOn = "2026-09-01";
  delete t.factsAutoAt;
  save();
  await recheckDue();
  assert.equal(sent.length, 1);
  ended = true;
  const was = answer;
  answer = undefined;
  // The results line says the request was invalid.
  const realResult = api.listeners("request")[0];
  api.removeAllListeners("request");
  api.on("request", (req, res) => {
    if (req.url.endsWith("/results")) {
      res.writeHead(200, { "content-type": "application/x-jsonl" });
      return res.end(JSON.stringify({ custom_id: "x", result: { type: "errored", error: { type: "error", error: { type: "invalid_request_error", message: "web search is not supported in batches" } } } }) + "\n");
    }
    return realResult(req, res);
  });
  await collectLater();
  api.removeAllListeners("request");
  api.on("request", realResult);
  answer = was;
  assert.ok(load().noBatch?.recheck, "remembered");
  assert.equal(load().trips.find((x) => x.id === "t1").factsAutoAt, undefined, "and tried again at once");
  sent.length = 0;
  await recheckDue();
  assert.equal(sent.length, 0, "the next recheck is not sent as a batch");
});

await test("a batched call is priced at half", () => {
  const t = { in: 1_000_000, out: 0, cacheRead: 0, cacheWrite: 0 };
  assert.equal(costOf("claude-sonnet-5-5+batch", t), PRICES["claude-sonnet-5-5"].in / 2);
  assert.equal(costOf("claude-sonnet-5-5", t), PRICES["claude-sonnet-5-5"].in);
});

await test("a rejected key stops what is out from being looked at", async () => {
  keyMode = "bad";
  await checkKey();
  assert.deepEqual(await collectLater(), []);
  assert.deepEqual(await recheckDue(), []);
  keyMode = "ok";
  await checkKey();
});

await new Promise((r) => setTimeout(r, 400));
api.close();
// After the store's own last write on exit, which is registered first.
process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
