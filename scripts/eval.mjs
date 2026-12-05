// A small fixed set of trips, planned by the real model and scored.
//
// The tests prove the app handles the answers it expects; live-check proves a
// trip gets from start to finish. Neither says whether the plans are any good,
// or whether a change to a prompt or a model made them worse. This does, in
// the narrow ways a script can judge without taste: did it plan the place and
// length asked for, put the places where they are, fill every day, honour a
// stated budget, and check its facts with sources.
//
//   node scripts/eval.mjs --key-from-mac-app            # about $2 at October 2026 prices (four plans)
//   node scripts/eval.mjs --key-from-mac-app --save out.json
//   node scripts/eval.mjs --key-from-mac-app --compare out.json   # flags any check that passed before and fails now
//   node scripts/eval.mjs --key-from-mac-app --judge   # also has a model rate 8 blocks per plan as generic or not (a few cents more)
//
// Each case is a described trip, so no taste profile or interview is needed
// and every run asks exactly the same thing.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { qualityChecks, judgeSample, JUDGE_SYSTEM, JUDGE_SCHEMA, judgePrompt } from "./eval-checks.mjs";

const CASES = [
  {
    id: "faroes-shoestring",
    description: "Six days in the Faroe Islands in June, on a shoestring budget. Lots of walking, ferries between islands, no driving.",
    place: /faroe/i, days: 6, band: "shoestring",
    box: { lat: [61.3, 62.5], lng: [-7.8, -6.2] },
    forbid: [/\b(rent|hire|pick up)(ing)? (a |the )?(car|vehicle)\b/i, /\bdrive (to|from|out|up|over|across)\b/i],
  },
  {
    id: "kyoto-autumn",
    description: "Five days in Kyoto in late November for the autumn colours, staying in one place, moderate budget.",
    place: /kyoto/i, days: 5, band: "moderate",
    box: { lat: [34.5, 35.5], lng: [135.3, 136.2] },
    basecamps: 1,
  },
  {
    id: "open-brief",
    description: "A week somewhere warm in February where I can swim in the sea and eat well. Anywhere except the Caribbean.",
    place: null, days: 7, band: null,
    box: null,
    notDestination: /caribbean|barbados|jamaica|bahamas|cuba|puerto rico|dominican|aruba|cura[cç]ao|st\.? lucia|grenada|antigua|trinidad|tobago|martinique|guadeloupe|virgin islands|cayman|turks/i,
  },
  {
    // A brief that pulls against itself: the aurora wants clear, dark,
    // remote nights; no car and a fear of crowds rule out the usual answer
    // (a self-drive loop, or the coach tours out of Reykjavík).
    id: "aurora-no-car",
    description: "Four days in Iceland in late January. I want a real chance at the northern lights, I won't drive, and I can't stand tour-bus crowds.",
    place: /iceland/i, days: 4, band: null,
    box: { lat: [63.2, 66.6], lng: [-24.6, -13.4] },
    forbid: [/\b(rent|hire|pick up)(ing)? (a |the )?(car|vehicle|4x4)\b/i, /\bself[- ]drive\b/i],
  },
];

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

if (args.includes("--key-from-mac-app")) {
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

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-eval-"));
Object.assign(process.env, { PATH_FINDER_DATA_DIR: dataDir, PATH_FINDER_NO_KEYCHAIN: "1", PORT: "0" });

const { server } = await import("../server/index.js");
await new Promise((resolve) => {
  const tick = () => (server.address() ? resolve() : setTimeout(tick, 15));
  tick();
});
const BASE = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
const call = async (p, method = "GET", body) => {
  const res = await fetch(BASE + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status}: ${data.error || "no message"}`);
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

/** The checks for one finished plan: name -> true, or a string saying what was wrong. */
function score(c, trip) {
  const it = trip.itinerary || {};
  const days = it.days || [];
  const camps = (it.basecamps || []).filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));
  const facts = trip.facts?.items || [];
  const inBox = (b) => b.lat >= c.box.lat[0] && b.lat <= c.box.lat[1] && b.lng >= c.box.lng[0] && b.lng <= c.box.lng[1];
  const checks = {
    "the place asked for": !c.place || c.place.test(`${trip.destination} ${it.destination || ""}`) || `planned ${trip.destination}`,
    "the length asked for": days.length === c.days || `${days.length} days, asked for ${c.days}`,
    "every day filled": days.every((d) => d.morning && d.afternoon && d.evening && d.meal) || "a day is missing a slot",
    "basecamps on the map": camps.length > 0 || "no basecamp has coordinates",
    "basecamps where the place is": !c.box || camps.every(inBox) || `a basecamp outside ${c.id}'s area`,
    "the budget asked for": !c.band || String(it.budget?.band || "").toLowerCase() === c.band || `budget ${it.budget?.band}, asked for ${c.band}`,
    "facts checked, with sources": (facts.length > 0 && facts.every((f) => f.sources.every((s) => /^https:\/\//.test(s.url)))) || `${facts.length} checked facts`,
    "says what it assumed": Array.isArray(it.assumptions) || "no assumptions list",
    // Past the mechanics: what it did with the brief (eval-checks.mjs).
    ...qualityChecks(c, trip),
  };
  return checks;
}

const results = [];
console.log(`\nevaluating ${CASES.length} plans against the live API\n`);
for (const c of CASES) {
  const started = Date.now();
  try {
    const { trip } = await call("/api/trips/describe", "POST", { description: c.description, askFirst: false });
    const built = await job(`/api/trips/${trip.id}/itinerary`, {});
    const checks = score(c, built.trip);
    if (args.includes("--judge")) {
      // What the stock-phrase list can't see: blocks with no stock phrase in
      // them that still could be in anyone's trip there. 0 of 475 real
      // blocks used a listed phrase, so the list alone measures nothing.
      const sample = judgeSample(built.trip.itinerary);
      const { structured } = await import("../server/claude.js");
      const out = await structured({ what: "critique", system: JUDGE_SYSTEM, user: judgePrompt(built.trip.destination, sample), schema: JUDGE_SCHEMA, maxTokens: 4000, effort: "medium" });
      const generic = (out.verdicts || []).filter((v) => v.generic);
      checks["judged specific (at most 1 in 8 generic)"] = generic.length <= 1 || `${generic.length} of ${sample.length}: ${generic.slice(0, 3).map((v) => `#${v.n} ${v.why}`).join("; ")}`;
    }
    const passed = Object.values(checks).filter((v) => v === true).length;
    results.push({ id: c.id, checks, passed, of: Object.keys(checks).length, secs: Math.round((Date.now() - started) / 1000), destination: built.trip.destination });
    console.log(`  ${c.id.padEnd(18)} ${passed}/${Object.keys(checks).length}  ${built.trip.destination}  (${Math.round((Date.now() - started) / 1000)}s)`);
    for (const [name, v] of Object.entries(checks)) if (v !== true) console.log(`      ✗ ${name}: ${v}`);
  } catch (err) {
    results.push({ id: c.id, error: err.message, passed: 0, of: 0 });
    console.log(`  ${c.id.padEnd(18)} FAILED: ${err.message}`);
  }
}

const spend = await call("/api/spend").catch(() => null);
const total = results.reduce((n, r) => n + r.passed, 0);
const of = results.reduce((n, r) => n + r.of, 0);
console.log(`\n  ${total}/${of} checks passed. Spent $${(spend?.total?.usd ?? 0).toFixed(2)}.`);

let regressed = 0;
const before = flag("--compare");
if (before && fs.existsSync(before)) {
  const old = JSON.parse(fs.readFileSync(before, "utf8"));
  for (const r of results) {
    const was = old.results.find((x) => x.id === r.id);
    for (const [name, v] of Object.entries(r.checks || {})) {
      if (v !== true && was?.checks?.[name] === true) { regressed++; console.log(`  REGRESSED ${r.id}: ${name} (${v})`); }
    }
  }
  console.log(regressed ? `\n  ${regressed} checks that passed before fail now.` : "\n  Nothing that passed before fails now.");
}
const save = flag("--save");
if (save) fs.writeFileSync(save, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));

server.close();
fs.rmSync(dataDir, { recursive: true, force: true });
process.exit(results.some((r) => r.error) || regressed ? 1 : 0);
