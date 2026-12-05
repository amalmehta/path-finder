// The Mac app's real window, checked: `npm run mac-check`.
//
// Starts the app itself (electron/main.js, not the test harness's plain
// window) on a throwaway data folder with no key, so it is offline and free,
// and lets electron/self-check.mjs go through it: each screen light and dark,
// the header clear of the traffic lights, and "Save as PDF" through to a file.
// The window shows on screen for about half a minute. Screenshots, the PDF and
// result.json are left in dist/mac-check/ to look at.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

if (process.platform !== "darwin") {
  console.log("mac-check is for macOS: it opens the Mac app's own window.");
  process.exit(0);
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist", "mac-check");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const electron = /** @type {string} */ (createRequire(import.meta.url)("electron"));
/** @type {NodeJS.ProcessEnv} */
const env = { ...process.env, PATH_FINDER_SELF_CHECK: out, PATH_FINDER_NO_KEYCHAIN: "1" };
delete env.ANTHROPIC_API_KEY;

const child = spawn(electron, [path.join(root, "electron", "main.js")], { env, stdio: ["ignore", "inherit", "pipe"] });
child.stderr.on("data", (d) => {
  for (const line of String(d).split("\n")) if (line.includes("[check]")) console.log(line.replace(/^\S+ \[check\] /, "  "));
});
const timer = setTimeout(() => { console.log("  FAIL the check didn't finish in two minutes"); child.kill(); }, 120_000);
child.on("exit", (code) => {
  clearTimeout(timer);
  console.log(code === 0 ? `\nall passing — screenshots and the PDF are in ${path.relative(root, out)}/\n` : `\nfailing (exit ${code}) — see ${path.relative(root, out)}/\n`);
  process.exit(code ?? 1);
});
