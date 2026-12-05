// A copy of the store kept each day, for a week.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-daily-"));
process.env.PATH_FINDER_DATA_DIR = dir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
const { load, flush, dailyCopy, dailyCopies, readDailyCopy, BACKUP_DIR } = await import("../server/store.js");

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const today = new Date().toISOString().slice(0, 10);

test("nothing on disk yet, nothing to copy", () => {
  load();
  flush(); // the first write: there was no store before it to keep
  assert.deepEqual(dailyCopies(), []);
});

test("the first write of a day keeps the store as it stood before it", () => {
  load().trips.push({ id: "x" });
  flush();
  const copies = dailyCopies();
  assert.equal(copies.length, 1);
  assert.equal(copies[0].day, today);
  assert.equal(copies[0].trips, 0, "the copy is from before the change");
  assert.equal(fs.statSync(path.join(BACKUP_DIR, `store-${today}.json`)).mode & 0o777, 0o600, "owner only, like the store");
});

test("later writes the same day leave that copy alone", () => {
  load().trips.push({ id: "y" });
  flush();
  assert.equal(readDailyCopy(today).trips.length, 0);
});

test("a week is kept, and older days go", () => {
  for (let i = 1; i <= 9; i++) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    fs.writeFileSync(path.join(BACKUP_DIR, `store-${d}.json`), "{}");
  }
  dailyCopy(new Date(Date.now() + 86400000)); // tomorrow's first write
  assert.equal(dailyCopies().length, 7);
  assert.equal(dailyCopies()[0].trips, 2, "tomorrow's copy has today's changes");
});

test("a day that isn't a date reads as nothing", () => {
  assert.equal(readDailyCopy("../store"), null);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} failing\n` : "\ndaily: all good\n");
process.exit(failures ? 1 : 0);
