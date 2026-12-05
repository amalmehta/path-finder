// What makes the screens quicker: the map kept between changes to the store,
// and photos served at the size they are drawn. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-speed-"));
process.env.PATH_FINDER_DATA_DIR = dataDir;
process.env.PATH_FINDER_NO_KEYCHAIN = "1";
delete process.env.ANTHROPIC_API_KEY;
const { load, save } = await import("../server/store.js");
const { mapForReading } = await import("../server/map.js");
const { photoSized, photoBytes, PHOTO_WIDTHS } = await import("../server/photos.js");

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nspeed\n");

await test("the map is kept until the store changes, and built again after", () => {
  const a = mapForReading();
  assert.equal(mapForReading(), a, "the same answer while nothing changed");
  load().pins.push({ id: "p1", name: "Værøy", kind: "want", lat: 67.66, lng: 12.68, createdAt: "2026-11-29T00:00:00Z" });
  save();
  const b = mapForReading();
  assert.notEqual(b, a, "built again after a save");
  assert.ok(b.pins.some((p) => p.name === "Værøy"), "with the change in it");
});

await test("a photo is served whole when no copy is asked for, or the width is not one the page uses", async () => {
  const dir = path.join(dataDir, "photos");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "0123456789ab.jpg"), Buffer.alloc(1000, 1));
  const whole = photoBytes("0123456789ab.jpg");
  assert.equal(whole.buffer.length, 1000);
  assert.ok(!PHOTO_WIDTHS.has(333));
  assert.equal((await photoSized("0123456789ab.jpg", 333)).buffer.length, 1000, "an odd width gets the original");
  assert.equal((await photoSized("0123456789ab.jpg", 480)).buffer.length, 1000, "a small photo is not copied");
  assert.equal(await photoSized("../store.json", 480), null, "and nothing outside the photos is reachable");
});

process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
