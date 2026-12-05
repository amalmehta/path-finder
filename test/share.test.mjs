// Shared trip links, on a laptop: making one, opening it with no session,
// turning it off, and - the part that matters most - that the page shows the
// plan and nothing else the store knows about the person who made it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shareStore, SECRET, SHARED_ID, OTHER_ID } from "./share-fixture.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-share-"));
fs.writeFileSync(path.join(dir, "store.json"), JSON.stringify(shareStore()));
process.env.PATH_FINDER_DATA_DIR = dir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.PORT = "0";
delete process.env.ANTHROPIC_API_KEY;

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nshared links\n");

const { sharedTrip, sharedPage, looksLikeShareToken, newShareToken } = await import("../server/share.js");

await test("the shared view is built from what may go out, and nothing else", () => {
  const s = shareStore();
  const view = sharedTrip(s.trips[0], { title: "Fog and ferries", notes: s.notes, privateNotes: s.privateNotes });
  assert.deepEqual(Object.keys(view).sort(), ["days", "destination", "facts", "from", "length", "note", "places", "title", "to"]);
  assert.equal(view.title, "Fog and ferries");
  assert.equal(view.from, "2026-06-10");
  assert.equal(view.to, "2026-06-11");
  assert.deepEqual(view.places.map((p) => p.name), ["Tórshavn", "Gjógv"]);
  assert.equal(view.places[0].note, null, "a note marked private stays out");
  assert.equal(view.places[1].note, "Ask for the room over the harbour");
  assert.equal(view.note, "Meet at the ferry terminal");
  assert.equal(view.days[1].date, "2026-06-11");
  assert.equal(view.days[0].morning.title, "Walk the old town");
  const out = JSON.stringify(view) + sharedPage(view);
  assert.doesNotMatch(out, SECRET, `leaked: ${out.match(/SECRET[\w-]*/)?.[0]}`);
});

await test("facts checked on the web go out with their https sources only", () => {
  const view = sharedTrip(shareStore().trips[0], { title: "x" });
  assert.deepEqual(view.facts, {
    checkedOn: "2026-05-01",
    items: [{ claim: "The Smyril ferry to Suðuroy sails twice daily in summer.", sources: [{ url: "https://www.ssl.fo/en/timetable", title: "Ferry timetable" }] }],
  }, "the http and javascript: sources are dropped, the claim they leave with none, and the entry rule naming a passport");
  const page = sharedPage(view);
  assert.match(page, /<h2>Checked on the web<\/h2>/);
  assert.match(page, /<a href="https:\/\/www\.ssl\.fo\/en\/timetable" title="Ferry timetable" rel="noopener noreferrer">\[1\]<\/a>/);
  assert.match(page, /Confirm visas, permits and safety with the official source/);
  assert.doesNotMatch(page, /javascript:|http:\/\//);
});

await test("a fact can't carry markup or too much onto the page", () => {
  const trip = shareStore().trips[0];
  trip.facts.items = Array.from({ length: 30 }, (_, i) => ({
    claim: i === 0 ? `<script>alert(1)</script> is a fine claim` : `Claim number ${i} with a source`,
    sources: [{ url: `https://example.com/${i}?q="><img src=x>`, title: `"><b>t</b>` }],
  }));
  const view = sharedTrip(trip, { title: "x" });
  assert.equal(view.facts.items.length, 20, "capped");
  const page = sharedPage(view);
  assert.doesNotMatch(page, /<script>alert|<img src=x>|<b>t<\/b>/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt; is a fine claim/);
});

await test("a trip with no facts has no Checked on the web section", () => {
  const trip = shareStore().trips[0];
  delete trip.facts;
  const view = sharedTrip(trip, { title: "x" });
  assert.deepEqual(view.facts, { checkedOn: null, items: [] });
  assert.doesNotMatch(sharedPage(view), /Checked on the web/);
});

await test("a scheduled trip is shown on the schedule's dates and start times", () => {
  const trip = shareStore().trips[0];
  trip.schedule = { days: [
    { date: "2026-06-10", planDay: 2, start: "06:40", useBackup: true, why: "SECRET-why" },
    { date: "2026-06-11", planDay: 1, start: "", useBackup: false },
  ], reading: "SECRET-reading" };
  const view = sharedTrip(trip, { title: "x" });
  assert.deepEqual(view.days.map((d) => [d.date, d.day, d.start]), [["2026-06-10", 2, "06:40"], ["2026-06-11", 1, null]]);
  assert.equal(view.days[0].useBackup, true);
  assert.doesNotMatch(JSON.stringify(view), SECRET);
});

await test("a stale schedule's dates don't reach the shared page", () => {
  const trip = shareStore().trips[0];
  trip.departure = "2026-07-01";
  trip.schedule = { stale: true, days: [{ date: "2026-06-10", planDay: 1, start: "06:40" }] };
  const view = sharedTrip(trip, { title: "x" });
  assert.equal(view.days.find((d) => d.day === 1).date, "2026-07-01", "laid out from the departure instead");
  assert.equal(view.days[0].start, null);
});

await test("the page escapes what the plan says", () => {
  const trip = shareStore().trips[0];
  trip.itinerary.days[0].morning.title = `<script>alert(1)</script>`;
  const page = sharedPage(sharedTrip(trip, { title: `"><img src=x>` }));
  assert.doesNotMatch(page, /<script>alert|<img src=x>/);
  assert.match(page, /&lt;script&gt;/);
});

await test("tokens are long, random and checked for shape before anything is looked up", () => {
  const a = newShareToken();
  const b = newShareToken();
  assert.notEqual(a, b);
  assert.ok(looksLikeShareToken(a));
  assert.equal(a.length, 43);
  for (const bad of ["", "abc", `${a}x`, `${a.slice(0, 42)}!`, "../../etc/passwd", null]) {
    assert.equal(looksLikeShareToken(bad), false, `${bad} should not look like a token`);
  }
});

const app = await import("../server/index.js");
await new Promise((resolve) => {
  const tick = () => (app.server.address() ? resolve() : setTimeout(tick, 15));
  tick();
});
const BASE = `http://127.0.0.1:${app.server.address().port}`;
const call = (p, { method = "GET", body } = {}) =>
  fetch(`${BASE}${p}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
const json = async (p, opts) => {
  const res = await call(p, opts);
  return { status: res.status, body: await res.json() };
};
/** Status, type and body - everything a stranger can compare two answers by. */
const looks = async (p, opts) => {
  const res = await call(p, opts);
  return { status: res.status, type: res.headers.get("content-type"), cache: res.headers.get("cache-control"), body: await res.text() };
};

let token;
let notFound;

await test("sharing a trip makes a link, and asking again hands back the same one", async () => {
  const made = await json(`/api/trips/${SHARED_ID}/share`, { method: "POST" });
  assert.equal(made.status, 200);
  token = made.body.share.token;
  assert.ok(looksLikeShareToken(token));
  assert.equal(made.body.share.url, `${BASE}/s/${token}`);
  const again = await json(`/api/trips/${SHARED_ID}/share`, { method: "POST" });
  assert.equal(again.body.share.token, token, "one live link per trip");
  const trip = await json(`/api/trips/${SHARED_ID}`);
  assert.equal(trip.body.trip.share.token, token, "the trip knows its own link");
});

await test("a trip with no plan yet has nothing to share", async () => {
  const s = (await import("../server/store.js")).load();
  s.trips.push({ id: "trip-unbuilt", destination: "Nowhere yet", status: "interviewing", round: 1, qa: [], itinerary: null, share: null });
  const res = await json("/api/trips/trip-unbuilt/share", { method: "POST" });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, "NOT_PLANNED");
  s.trips = s.trips.filter((t) => t.id !== "trip-unbuilt");
});

await test("the link opens the plan with no session, and nothing private comes with it", async () => {
  const res = await call(`/s/${token}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.equal(res.headers.get("cache-control"), "no-store", "a revoked link must not live on in a cache");
  assert.equal(res.headers.get("referrer-policy"), "no-referrer", "the token must not leak out as a referrer");
  assert.match(res.headers.get("content-security-policy"), /default-src 'none'/);
  const page = await res.text();
  for (const shown of ["Fog and ferries", "Faroe Islands", "10 Jun 2026", "11 Jun 2026", "Tórshavn", "Gjógv",
    "Walk the old town", "Ferry to Nólsoy", "The museum if it pours.", "Meet at the ferry terminal", "Ask for the room over the harbour",
    "Checked on the web", "The Smyril ferry to Suðuroy sails twice daily in summer.", "https://www.ssl.fo/en/timetable"]) {
    assert.ok(page.includes(shown), `the page should show ${shown}`);
  }
  assert.doesNotMatch(page, SECRET, `leaked: ${page.match(/SECRET[\w-]*/)?.[0]}`);
  assert.doesNotMatch(page, /Lofoten/, "another trip leaked");
  assert.doesNotMatch(page, /<script/i, "the page runs nothing");
});

await test("a note marked private comes off the page, and back on when unmarked", async () => {
  const id = `stay:${SHARED_ID}:1`;
  await json("/api/pins/note", { method: "POST", body: { id, note: "Ask for the room over the harbour", private: true } });
  assert.doesNotMatch(await (await call(`/s/${token}`)).text(), /room over the harbour/);
  const map = await json("/api/map");
  assert.equal(map.body.pins.find((p) => p.id === id)?.notePrivate, true, "the map knows it is private");
  // Saving the text again without saying leaves it private.
  await json("/api/pins/note", { method: "POST", body: { id, note: "Ask for the room over the harbour" } });
  assert.doesNotMatch(await (await call(`/s/${token}`)).text(), /room over the harbour/);
  await json("/api/pins/note", { method: "POST", body: { id, note: "Ask for the room over the harbour", private: false } });
  assert.match(await (await call(`/s/${token}`)).text(), /room over the harbour/);
});

await test("Settings lists the links that are on", async () => {
  const { body } = await json("/api/shares");
  assert.equal(body.shares.length, 1);
  assert.equal(body.shares[0].tripId, SHARED_ID);
  assert.equal(body.shares[0].title, "Fog and ferries");
  assert.equal(body.shares[0].url, `${BASE}/s/${token}`);
  const state = (await json("/api/state")).body;
  assert.equal(state.trips.find((t) => t.id === SHARED_ID).shared, true);
  assert.equal(state.trips.find((t) => t.id === OTHER_ID).shared, false);
});

await test("a guessed token gets a plain 404 that says nothing", async () => {
  notFound = await looks(`/s/${newShareToken()}`);
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body, "Not found");
  assert.match(notFound.type, /text\/plain/);
  assert.equal(notFound.cache, "no-store");
  // One character off the real one - always a different character.
  const near = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
  for (const other of ["/s/nope", "/s/", `/s/${token}/extra`, `/s/${near}`, `/s/${SHARED_ID}`, "/s/%E0%A4%A"]) {
    assert.deepEqual(await looks(other), notFound, `${other} should look exactly like a guess`);
  }
  assert.deepEqual(await looks(`/s/${token}`, { method: "POST" }), notFound, "a link is read-only");
});

await test("copies of the store never carry a working link", async () => {
  const exported = await (await call("/api/store/export")).text();
  const archived = await (await call("/api/archive")).text();
  assert.ok(!exported.includes(token), "export carried the token");
  assert.ok(!archived.includes(token), "archive carried the token");
});

await test("revoking turns the link off at once, looking just like a guess", async () => {
  const off = await json(`/api/trips/${SHARED_ID}/share`, { method: "DELETE" });
  assert.equal(off.status, 200);
  assert.deepEqual(await looks(`/s/${token}`), notFound);
  assert.equal((await json("/api/shares")).body.shares.length, 0);
  assert.equal((await json(`/api/trips/${SHARED_ID}`)).body.trip.share, null);
});

await test("sharing again makes a new address; the old one stays dead", async () => {
  const again = await json(`/api/trips/${SHARED_ID}/share`, { method: "POST" });
  assert.notEqual(again.body.share.token, token);
  assert.deepEqual(await looks(`/s/${token}`), notFound);
  assert.equal((await call(`/s/${again.body.share.token}`)).status, 200);
  token = again.body.share.token;
});

await test("restoring a store brings back no links, even ones written into it", async () => {
  const incoming = shareStore();
  const planted = newShareToken();
  incoming.trips[0].share = { token: planted, createdAt: "2026-01-01T00:00:00.000Z" };
  const res = await json("/api/archive/restore", { method: "POST", body: { store: incoming } });
  assert.equal(res.status, 200);
  assert.deepEqual(await looks(`/s/${planted}`), notFound, "a link planted in a backup opened");
  assert.deepEqual(await looks(`/s/${token}`), notFound, "the link from before the restore still opened");
  assert.equal((await json("/api/shares")).body.shares.length, 0);
});

await test("a deleted trip's link opens nothing", async () => {
  token = (await json(`/api/trips/${SHARED_ID}/share`, { method: "POST" })).body.share.token;
  await call(`/api/trips/${SHARED_ID}`, { method: "DELETE" });
  assert.deepEqual(await looks(`/s/${token}`), notFound);
});

await test("erasing everything ends every link", async () => {
  await call("/api/trips/undelete", { method: "POST" });
  assert.equal((await call(`/s/${token}`)).status, 200, "undeleting brings the trip and its link back");
  await call("/api/reset", { method: "POST" });
  assert.deepEqual(await looks(`/s/${token}`), notFound);
});

app.server.close();
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
