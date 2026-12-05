// Runs every test/*.test.mjs, one process each, in name order, stopping at the
// first failure.
//
// `npm test` used to be a hand-written chain of 28 commands, so a new test
// file ran only if somebody also remembered to add it there. This finds them.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "test");
const files = readdirSync(dir).filter((f) => f.endsWith(".test.mjs")).sort();

for (const file of files) {
  const { status } = spawnSync(process.execPath, [path.join(dir, file)], { stdio: "inherit" });
  if (status !== 0) {
    console.error(`\n${file} failed (exit ${status}).`);
    process.exit(status || 1);
  }
}
console.log(`\n${files.length} test files passed.`);
