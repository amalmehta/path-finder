// The store has an API key in it, so it is the owner's and nobody else's.
//
// It was being written with whatever the umask gave it, which on a normal Mac
// is 0644: readable by every process running as any user on the machine. The
// key is still plain text in there - this is the half that was wrong by
// accident rather than by design.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-mode-"));
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
process.env.PATH_FINDER_DATA_DIR = dir;
const STORE = path.join(dir, "store.json");
const modeOf = (p) => fs.statSync(p).mode & 0o777;

const store = await import("../server/store.js");

await test("a store this build writes is readable by its owner only", async () => {
  const s = store.load();
  s.settings.apiKey = "sk-ant-not-a-real-key";
  store.save();
  store.flush();

  assert.ok(fs.existsSync(STORE), "it was written");
  assert.equal(modeOf(STORE).toString(8), "600");
  assert.match(fs.readFileSync(STORE, "utf8"), /sk-ant-not-a-real-key/, "and the key really is in there");
});

await test("the mode survives being written again", async () => {
  // The atomic write goes through a temp file and renames over the top, so a
  // mode set once is not enough - every write has to carry it.
  store.load().settings.apiKey = "sk-ant-still-not-real";
  store.save();
  store.flush();
  assert.equal(modeOf(STORE).toString(8), "600");
});

await test("a store an older build left open is narrowed on the way up", async () => {
  fs.chmodSync(STORE, 0o644);
  assert.equal(modeOf(STORE).toString(8), "644", "as an older build left it");

  const was = store.secureStoreFile();
  assert.equal(was, 0o644, "it reports what it found, so the log can say so");
  assert.equal(modeOf(STORE).toString(8), "600");
});

await test("narrowing an already-narrow store is a no-op, not a lie", async () => {
  assert.equal(store.secureStoreFile(), null, "nothing to report");
  assert.equal(modeOf(STORE).toString(8), "600");
});

await test("no store yet is not a failure", async () => {
  fs.rmSync(STORE);
  assert.equal(store.secureStoreFile(), null);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} failing\n` : "\nstore mode: all good\n");
process.exit(failures ? 1 : 0);
