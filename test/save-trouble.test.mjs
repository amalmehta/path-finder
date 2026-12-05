// A change that never reached the disk.
//
// On a laptop the store is written just after each answer goes out, so a
// write that failed - a full disk, a data folder that lost its permissions -
// used to be a line in a console nobody has open, while the screen said the
// change was made. Quitting then lost it. These pin that the failure is said
// on every answer while it lasts, that it can be retried, and that it clears.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-save-"));
process.env.PATH_FINDER_DATA_DIR = dataDir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.PORT = "0";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.REQUIRE_AUTH;
delete process.env.DATABASE_URL;

const appModule = await import("../server/index.js");
const { flush } = await import("../server/store.js");
await new Promise((r) => setTimeout(r, 250));
const APP = `http://127.0.0.1:${appModule.server.address().port}`;

const ask = async (p, method = "GET", body) => {
  const res = await fetch(APP + p, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, failed: res.headers.get("x-save-failed"), data: await res.json() };
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nsaving, when the disk says no\n");

await test("all is well while writes go through", async () => {
  const set = await ask("/api/home", "POST", { name: "Oslo", lat: 59.91, lng: 10.75 });
  assert.equal(set.status, 200);
  await pause(300);
  const check = await ask("/api/store/saved");
  assert.equal(check.failed, null);
  assert.equal(check.data.saved, true);
  assert.match(fs.readFileSync(path.join(dataDir, "store.json"), "utf8"), /Oslo/);
});

await test("a write that fails is said on the next answer, and keeps being said", async () => {
  fs.chmodSync(dataDir, 0o500); // the folder can be read but not written
  const set = await ask("/api/home", "POST", { name: "Bergen", lat: 60.39, lng: 5.32 });
  assert.equal(set.status, 200, "the change itself was made, in memory");
  await pause(300);

  const check = await ask("/api/store/saved");
  assert.equal(check.data.saved, false);
  assert.ok(check.failed, "the answer is marked");
  assert.equal(decodeURIComponent(check.failed), "Path Finder isn't allowed to write to its data folder", "in plain words");

  const other = await ask("/api/state");
  assert.ok(other.failed, "and so is every other answer while it lasts");
  assert.doesNotMatch(fs.readFileSync(path.join(dataDir, "store.json"), "utf8"), /Bergen/, "the disk really is behind");
});

await test("trying again while it still fails says so", async () => {
  const retry = await ask("/api/store/retry", "POST");
  assert.equal(retry.status, 507);
  assert.equal(retry.data.code, "SAVE_FAILED");
  assert.ok(retry.failed);
});

await test("once the disk takes it, trying again writes everything and the mark goes", async () => {
  fs.chmodSync(dataDir, 0o700);
  const retry = await ask("/api/store/retry", "POST");
  assert.equal(retry.status, 200);
  assert.equal(retry.failed, null, "decided as the answer goes out, not before the retry ran");
  assert.match(fs.readFileSync(path.join(dataDir, "store.json"), "utf8"), /Bergen/, "the change made while failing is on disk now");
  assert.equal((await ask("/api/store/saved")).data.saved, true);
});

fs.chmodSync(dataDir, 0o700);
flush();
appModule.server.close();
fs.rmSync(dataDir, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failing\n`); process.exit(1); }
console.log("\nsaving: all good\n");
process.exit(0);
