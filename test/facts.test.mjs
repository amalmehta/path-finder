// Checking a plan's facts on the web again, without rebuilding the plan.
//
// The web search is the Messages API's own search tool, so it is mocked the
// way flow.test.mjs mocks every other call: a local server standing in for
// the API, answering with cited text or, when told to, with an error.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

let searchFails = false;
const asked = [];

const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    asked.push(body.messages?.[0]?.content || "");
    if (searchFails) {
      // A 400 isn't retried, so the failure arrives at once.
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "web search is unavailable" } }));
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: 1 } },
      content: [
        { type: "text", text: "The Mykines ferry runs daily from May to August.", citations: [
          { type: "web_search_result_location", url: "https://www.ssl.fo/en/timetable", title: "SSL timetable", cited_text: "daily", encrypted_index: "x" },
        ] },
      ],
    }));
  });
});
await new Promise((r) => api.listen(0, r));

// A plan written before the web check could run: a destination, a date, no facts.
const TRIP_ID = "facts-trip-0001";
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-facts-"));
fs.writeFileSync(path.join(dataDir, "store.json"), JSON.stringify({
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  settings: { apiKey: null },
  trips: [{
    id: TRIP_ID, destination: "Faroe Islands", slug: null, card: null, status: "planned", round: 2, qa: [],
    readSoFar: "", departure: "2027-06-10", createdAt: "2026-01-03T00:00:00.000Z",
    itinerary: { destination: "Faroe Islands", headline: "Fog", premise: "", tripLength: 1, days: [], basecamps: [], assumptions: [], offline: false },
    facts: null,
  }],
}));

process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.address().port}`;
process.env.ANTHROPIC_API_KEY = "sk-ant-test-key";
process.env.PATH_FINDER_DATA_DIR = dataDir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.PORT = "0";

const appModule = await import("../server/index.js");
await new Promise((r) => setTimeout(r, 250));
const APP = `http://127.0.0.1:${appModule.server.address().port}`;

const post = async (p) => {
  const res = await fetch(APP + p, { method: "POST" });
  return { status: res.status, data: await res.json() };
};

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nchecking a plan's facts again\n");

await test("a plan built without facts gets them, for the month it leaves in", async () => {
  const { status, data } = await post(`/api/trips/${TRIP_ID}/facts`);
  assert.equal(status, 200, data.error);
  const { facts, itinerary } = data.trip;
  assert.equal(facts.items.length, 1);
  assert.equal(facts.items[0].sources[0].url, "https://www.ssl.fo/en/timetable");
  assert.equal(facts.forWhen, "June 2027", "it records the month it searched for");
  assert.match(facts.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(asked.at(-1).includes("June 2027"), "and that month is what the search was asked about");
  assert.equal(itinerary.headline, "Fog", "the plan itself is untouched");
});

await test("a search that fails keeps the facts that were there", async () => {
  // Moved to October: what was checked is now for the wrong month.
  const moved = await fetch(`${APP}/api/trips/${TRIP_ID}/departure`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2027-10-02" }),
  });
  assert.equal(moved.status, 200);
  searchFails = true;
  const { status, data } = await post(`/api/trips/${TRIP_ID}/facts`);
  searchFails = false;
  assert.equal(status, 200, "a failed search is not a failed request");
  assert.equal(data.trip.facts.forWhen, "June 2027", "the old facts stay");
  assert.equal(data.trip.facts.items.length, 1);
  assert.ok(asked.at(-1).includes("October 2027"), "though it did try the new month");
});

await test("it runs as a job, like a build", async () => {
  const { status, data } = await post(`/api/trips/${TRIP_ID}/facts?async=1`);
  assert.equal(status, 202);
  let job = data.job;
  for (let i = 0; i < 50 && job.state === "running"; i++) {
    await new Promise((r) => setTimeout(r, 50));
    job = (await (await fetch(`${APP}/api/jobs/${job.id}`)).json()).job;
  }
  assert.equal(job.state, "done");
  assert.equal(job.result.trip.facts.forWhen, "October 2027");
});

await test("with no key it is a 400, not a search", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const before = asked.length;
  const { status, data } = await post(`/api/trips/${TRIP_ID}/facts`);
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-key";
  assert.equal(status, 400);
  assert.equal(data.code, "NO_KEY");
  assert.equal(asked.length, before, "nothing went out");
});

const { flush } = await import("../server/store.js");
flush(); // the last save is queued; written before the folder goes
appModule.server.close();
api.close();
fs.rmSync(dataDir, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failing\n`); process.exit(1); }
console.log("\nall passing\n");
