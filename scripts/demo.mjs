// Path Finder with sample trips in it, for a first look or a test of the
// screens, without touching your own store and without spending anything.
//
// A copy of samples/store.json goes into a fresh folder each run, and the
// server starts on it with no API key, so nothing calls a model or reads the
// Keychain. Run with: npm run demo
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "path-finder-demo-"));
fs.copyFileSync(path.join(root, "samples", "store.json"), path.join(dir, "store.json"));
const port = process.env.PORT || "4500";

console.log(`\n  Sample trips in ${dir}\n  Open http://localhost:${port}\n`);
const server = spawn(process.execPath, [path.join(root, "server", "index.js")], {
  stdio: "inherit",
  env: { ...process.env, PATH_FINDER_DATA_DIR: dir, PATH_FINDER_NO_KEYCHAIN: "1", ANTHROPIC_API_KEY: "", PORT: port },
});
const end = () => { server.kill("SIGINT"); };
process.on("SIGINT", end);
process.on("SIGTERM", end);
server.on("exit", (code) => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(code ?? 0); });
