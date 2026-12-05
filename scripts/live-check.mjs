// One real trip, start to finish, against the live Anthropic API.
//
// Every test mocks the API, which proves the app handles the answers it
// expects and nothing about whether the real model gives them. This runs the
// path a new user takes - taste, profile, feed, interview, itinerary, dates -
// on a throwaway data folder, checks each answer is real (not offline
// scaffolding) and the right shape, and says what it cost.
//
//   ANTHROPIC_API_KEY=sk-ant-... node scripts/live-check.mjs
//   node scripts/live-check.mjs --key-from-mac-app     # the key the Mac app keeps in the Keychain
//   node scripts/live-check.mjs --budget 3             # stop once it has spent $3 (default $5)
//   node scripts/live-check.mjs --batch                # also send the web check as a batch and wait for it
//
// It spends real money: about one Opus itinerary's worth.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const budget = Number(args[args.indexOf("--budget") + 1]) || 5;

if (args.includes("--key-from-mac-app")) {
  // The Mac app names its Keychain item for its data folder (server/keychain.js).
  // Read straight into this process's environment; never printed.
  const dir = path.join(os.homedir(), "Library", "Application Support", "Path Finder", "data");
  const account = `anthropic-api-key.${createHash("sha256").update(dir).digest("hex").slice(0, 12)}`;
  try {
    process.env.ANTHROPIC_API_KEY = execFileSync("security", ["find-generic-password", "-s", "Path Finder", "-a", account, "-w"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    console.error("The Mac app has no key in the Keychain. Set ANTHROPIC_API_KEY instead.");
    process.exit(2);
  }
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Needs a real key: ANTHROPIC_API_KEY=... or --key-from-mac-app.");
  process.exit(2);
}

// A data folder of its own, so nothing real is read or written, and no
// Keychain: the key comes from the environment.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-live-check-"));
Object.assign(process.env, { PATH_FINDER_DATA_DIR: dataDir, PATH_FINDER_NO_KEYCHAIN: "1", PORT: "0" });

const { server } = await import("../server/index.js");
await new Promise((resolve) => {
  const tick = () => (server.address() ? resolve() : setTimeout(tick, 15));
  tick();
});
const BASE = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;

const call = async (p, method = "GET", body) => {
  const res = await fetch(BASE + p, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${data.code || ""}: ${data.error || "no message"}`);
  return data;
};

// The slow routes run as jobs, as the app runs them: one request answering
// past five minutes would outlast Node's own fetch, which gives up waiting.
const job = async (p, body) => {
  const { job: started } = await call(`${p}?async=1`, "POST", body);
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const { job: j } = await call(`/api/jobs/${started.id}`);
    if (j.state === "done") return j.result;
    if (j.state !== "running") throw new Error(`${p}: ${j.error?.message || j.state}`);
  }
};

const results = [];
const spent = async () => (await call("/api/spend")).total?.usd ?? 0;

async function step(name, fn, check) {
  const started = Date.now();
  process.stdout.write(`  ${name} … `);
  try {
    const out = await fn();
    const problem = check?.(out);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const usd = await spent();
    results.push({ name, ok: !problem, secs, usd, problem });
    console.log(problem ? `WRONG (${secs}s): ${problem}` : `ok (${secs}s, $${usd.toFixed(2)} so far)`);
    if (problem) throw new Error(problem);
    if (usd > budget) throw new Error(`Over the $${budget} budget; stopping.`);
    return out;
  } catch (err) {
    if (!results.find((r) => r.name === name)) {
      results.push({ name, ok: false, secs: ((Date.now() - started) / 1000).toFixed(1), problem: err.message });
      console.log(`FAILED: ${err.message}`);
    }
    throw err;
  }
}

const notOffline = (what) => (out) => (out?.offline || out?.profile?.derived?.offline ? `${what} came back as offline scaffolding` : null);

console.log(`\nlive check against the Anthropic API (data in ${dataDir})\n`);
let finished = false;
try {
  const state = await call("/api/state");
  console.log(`  model: ${state.model}\n`);

  await step("taste → profile", () => call("/api/taste", "POST", {
    music: ["Grouper", "Nils Frahm"], film: ["Stalker", "Paris, Texas"], books: ["Pilgrim at Tinker Creek", "The Rings of Saturn"],
    activities: ["Long walks", "Swimming in cold water"], places: ["a wet week in Galway"], notes: "I like fog, empty roads and good bread.",
  }), (out) => notOffline("the profile")(out) || (!out.profile?.derived?.travelerType ? "no traveller type" : null));

  const { cards } = await step("feed batch", () => call("/api/feed", "POST", { count: 3 }),
    (out) => notOffline("the feed")(out) || (!out.cards?.length ? "no cards" : out.cards.some((c) => !c.name || !c.whyYou) ? "a card with no name or reason" : null));

  let round = await step(`plan "${cards[0].name}" → interview`, () => call("/api/trips", "POST", { slug: cards[0].slug }),
    (out) => (!out.trip?.id ? "no trip" : !out.ready && !out.questions?.length ? "no questions and not ready" : null));
  const tripId = round.trip.id;

  for (let n = 1; !round.ready && n <= 3; n++) {
    const answers = round.questions.map((q) => ({
      id: q.id, prompt: q.prompt,
      answer: q.kind === "choice" && q.choices?.length ? q.choices[0]
        : q.kind === "scale" && q.choices?.length === 2 ? `Closer to "${q.choices[1]}"`
        : "A week in late spring, on my own, walking most days, mid-range budget, no flights over eight hours.",
    }));
    round = await step(`interview round ${n}`, () => call(`/api/trips/${tripId}/answers`, "POST", { answers }),
      (out) => (!out.ready && !out.questions?.length ? "neither ready nor asking anything" : null));
  }
  if (!round.ready) await step("interview: build from what's said", () => call(`/api/trips/${tripId}/ready`, "POST"));

  const built = await step("itinerary (the long one)", () => job(`/api/trips/${tripId}/itinerary`, {}), (out) => {
    const it = out.trip?.itinerary;
    if (!it) return "no itinerary";
    if (it.offline) return "the itinerary came back as offline scaffolding";
    if (!it.days?.length) return "no days";
    if (it.days.some((d) => !d.morning || !d.afternoon || !d.evening)) return "a day missing a morning, afternoon or evening";
    if (!it.basecamps?.length) return "no basecamps";
    return null;
  });
  console.log(`      ${built.trip.itinerary.days.length} days, ${built.trip.itinerary.basecamps.length} basecamps`);

  const leave = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  await step(`dates from ${leave}`, () => call(`/api/trips/${tripId}/departure`, "POST", { date: leave }));
  await step("schedule against weather and daylight", () => call(`/api/trips/${tripId}/schedule`, "POST", {}),
    (out) => (!out.schedule?.days?.length ? "no scheduled days" : out.schedule.days[0].date !== leave ? "doesn't start on the departure" : null));
  await step("the key is tried for nothing and taken", () => call("/api/settings/key/check", "POST", { again: true }),
    (out) => (out.keyState !== "ok" ? `the key check said ${out.keyState}` : null));
  await step("a question about the plan, answered from the web", () => call(`/api/trips/${tripId}/ask`, "POST", { question: "What is the cheapest way to get from the airport to the first place I sleep?" }),
    (out) => (!out.entry?.answer?.length ? "no cited answer" : !out.entry.answer.every((f) => f.sources?.length) ? "a line without a source" : null));
  if (args.includes("--batch")) {
    // Whether web search goes through the Message Batches API, which the
    // recheck relies on at half price. A batch can take up to an hour; this
    // waits as long as --batch-wait minutes (default 30) and says what it saw.
    const { submitBatch, collectBatch } = await import("../server/claude.js");
    const { factsAsk } = await import("../server/trips.js");
    const { load } = await import("../server/store.js");
    const trip = load().trips.find((t) => t.id === tripId);
    const wait = Number(args[args.indexOf("--batch-wait") + 1]) || 30;
    await step(`the web check as a batch, at half price (waits up to ${wait} min)`, async () => {
      const sent = await submitBatch("research", factsAsk(trip, load()).ask);
      const until = Date.now() + wait * 60_000;
      for (;;) {
        const got = await collectBatch({ ...sent, kind: "research", what: "research" });
        if (got.state !== "waiting") return got;
        if (Date.now() > until) return { state: "timed out" };
        await new Promise((r) => setTimeout(r, 30_000));
      }
    }, (got) => (got.state !== "done" ? `the batch came back ${got.state}${got.error ? `: ${got.error}` : ""}${got.refused ? " (refused: the recheck will run live)" : ""}` : !got.value?.length ? "no cited facts in it" : null));
  }
  finished = true;
} catch {
  // Already reported by the step that failed.
} finally {
  const spend = await call("/api/spend").catch(() => null);
  console.log(`\n  ${results.filter((r) => r.ok).length} of ${results.length} steps passed. Spent $${(spend?.total?.usd ?? 0).toFixed(2)} over ${spend?.calls ?? 0} calls.`);
  for (const k of spend?.byKind || []) console.log(`    ${k.what.padEnd(12)} $${(k.usd ?? 0).toFixed(3)}  (${k.in} in, ${k.out} out)`);
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(finished ? 0 : 1);
}
