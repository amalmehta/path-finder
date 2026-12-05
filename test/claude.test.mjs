// Verifies the Claude wrapper against a mock Messages endpoint: the outgoing
// request shape, the non-streaming and streaming response paths, refusal
// handling, and the graceful drop of the fallbacks beta if it is rejected.
// Run with: npm test
import http from "node:http";
import assert from "node:assert/strict";

let captured = [];
let mode = "json";
let failTimes = 0; // how many of the next calls answer with a passing error

const MESSAGE = (text) => ({
  id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5",
  content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
});

function sse(res, text) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("message_start", { type: "message_start", message: { ...MESSAGE(""), content: [], stop_reason: null } });
  send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  // Split across deltas so a naive single-chunk assumption would fail.
  for (const chunk of [text.slice(0, 5), text.slice(5)])
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: chunk } });
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
  send("message_stop", { type: "message_stop" });
  res.end();
}

const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    captured.push({ path: req.url, body });

    if (failTimes > 0) {
      failTimes--;
      res.writeHead(529, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
    }
    if (mode === "reject-beta" && body.fallbacks) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "The beta header server-side-fallback-2026-07-01 is not enabled" } }));
    }
    if (mode === "bad-key") {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
    }
    if (mode === "refusal") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ...MESSAGE(""), stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: "declined" } }));
    }
    if (body.stream) return sse(res, JSON.stringify({ ok: true, via: "stream" }));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(MESSAGE(JSON.stringify({ ok: true, via: "json" }))));
  });
});

await new Promise((r) => server.listen(0, r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-test-key";

const { structured, ClaudeError, MODEL } = await import("../server/claude.js");
const SCHEMA = { type: "object", properties: { ok: { type: "boolean" }, via: { type: "string" } }, required: ["ok", "via"], additionalProperties: false };
const call = (extra) => structured({ system: "sys", user: "usr", schema: SCHEMA, maxTokens: 1000, ...extra });

let failures = 0;
const test = async (name, fn) => {
  captured = [];
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nclaude.js against a mock Messages endpoint\n");

await test("non-streaming call returns the parsed object", async () => {
  const out = await call();
  assert.deepEqual(out, { ok: true, via: "json" });
});

await test("request carries model, schema, cached system and fallbacks", async () => {
  await call();
  const { body, path } = captured[0];
  assert.equal(body.model, MODEL, "model");
  assert.equal(body.model, "claude-opus-5-5", "model id");
  assert.equal(body.output_config.format.type, "json_schema", "output format type");
  assert.deepEqual(body.output_config.format.schema, SCHEMA, "schema passed through");
  assert.equal(body.output_config.effort, "high", "effort");
  assert.equal(body.system[0].cache_control.type, "ephemeral", "system prompt is cached");
  assert.equal(body.fallbacks, "default", "refusal fallbacks requested");
  assert.equal(body.max_tokens, 1000, "max_tokens");
  assert.ok(!("budget_tokens" in (body.thinking || {})), "no removed budget_tokens");
  assert.ok(!body.messages.some((m) => m.role === "assistant"), "no assistant prefill");
  assert.ok(path.includes("/v1/messages"), `path was ${path}`);
});

await test("streaming call assembles deltas and parses", async () => {
  const out = await call({ stream: true });
  assert.deepEqual(out, { ok: true, via: "stream" });
  assert.equal(captured[0].body.stream, true, "stream flag sent");
});

await test("a refusal surfaces as a ClaudeError, not a parse crash", async () => {
  mode = "refusal";
  await assert.rejects(call(), (err) => err instanceof ClaudeError && err.code === "REFUSAL");
  mode = "json";
});

await test("a rejected fallbacks beta retries once without it", async () => {
  mode = "reject-beta";
  const out = await call();
  assert.deepEqual(out, { ok: true, via: "json" });
  assert.equal(captured.length, 2, "one retry");
  assert.equal(captured[0].body.fallbacks, "default", "first attempt asked for fallbacks");
  assert.ok(!captured[1].body.fallbacks, "retry dropped fallbacks");
  mode = "json";
});

await test("later calls stop asking for the rejected beta", async () => {
  await call();
  assert.equal(captured.length, 1, "no wasted retry");
  assert.ok(!captured[0].body.fallbacks, "fallbacks stayed off");
});

await test("a passing failure is waited out rather than handed to the person", async () => {
  // Being overloaded is weather. Answering it with an error is handing
  // somebody a failure for something that would have worked in a second.
  mode = "json";
  failTimes = 2;
  const started = Date.now();
  const out = await call();
  assert.deepEqual(out, { ok: true, via: "json" }, "it got there in the end");
  assert.equal(captured.length, 3, "two refusals and the one that worked");
  assert.equal(failTimes, 0);
  // Backed off rather than hammered: an immediate retry is just another 529.
  assert.ok(Date.now() - started > 1000, "it waited between tries");
});

await test("a failure that is not weather is not retried", async () => {
  // A rejected key will be rejected again. Trying twice more only wastes
  // their time, and on a paid endpoint their money.
  mode = "bad-key";
  failTimes = 0;
  await assert.rejects(() => call(), (err) => err instanceof ClaudeError && err.code === "BAD_KEY");
  assert.equal(captured.length, 1, "asked once and stopped");
  mode = "json";
});

await test("a searched answer becomes whole cited lines, each with its sources", async () => {
  const { factsFrom } = await import("../server/claude.js");
  const cite = (url) => [{ type: "web_search_result_location", url, title: "T", cited_text: "x" }];
  const facts = factsFrom([
    { type: "text", text: "**Entry**\n- A guide says " },
    { type: "text", text: "UK passports need no visa", citations: cite("https://a.example/visa") },
    { type: "text", text: " for 90 days.\n- Ferries are " },
    { type: "text", text: "daily in June", citations: cite("https://b.example/ferry") },
    { type: "text", text: ".\nIt is lovely there." },
  ]);
  assert.deepEqual(facts.map((f) => f.claim), ["A guide says UK passports need no visa for 90 days.", "Ferries are daily in June."]);
  assert.equal(facts[0].sources[0].url, "https://a.example/visa");
});

await test("small calls go to smaller models, each with its own timeout", async () => {
  const { TIERS, tierFor } = await import("../server/claude.js");
  await call({ what: "locate" });
  assert.equal(captured[0].body.model, "claude-haiku-5-5", "a coordinates lookup is a Haiku job");
  assert.ok(!captured[0].body.fallbacks, "Haiku has no server-side fallback to ask for");
  captured = [];
  await call({ what: "interview" });
  assert.equal(captured[0].body.model, "claude-sonnet-5-5", "an interview round is a Sonnet job");
  captured = [];
  await call({ what: "itinerary" });
  assert.equal(captured[0].body.model, "claude-opus-5-5", "the itinerary stays on the main model");
  assert.ok(tierFor("locate").timeout < tierFor("itinerary").timeout, "and a lookup gives up long before a plan does");
  assert.equal(tierFor("something-new"), TIERS.main, "anything unlisted runs on the main model");
});

await test("who they are goes first, marked for the cache, ahead of the question", async () => {
  // The cache is a prefix match: the part that repeats from call to call has
  // to come before the part that doesn't, and say where the cached part ends.
  await call({ user: { context: "WHO THEY ARE", task: "THE QUESTION" } });
  const [first, second] = captured[0].body.messages[0].content;
  assert.equal(first.text, "WHO THEY ARE");
  assert.equal(first.cache_control.type, "ephemeral", "the repeated part is cached");
  assert.equal(second.text, "THE QUESTION");
  assert.ok(!second.cache_control, "the part that changes is not");
  captured = [];
  await call({ user: "plain" });
  assert.equal(captured[0].body.messages[0].content, "plain", "a plain prompt goes as it was");
});

server.close();
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
