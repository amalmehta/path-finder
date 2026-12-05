// Builds "Path Finder.app" into dist/ for this Mac's native architecture, then
// signs it. Run with: npm run package:mac, or npm run install:mac to put it in
// ~/Applications as well.
//
// Ad hoc by default, which is enough for this Mac and for nobody else's: on
// another Mac, Gatekeeper refuses an app with no Developer ID behind it. To
// build one that opens anywhere, name a Developer ID Application certificate
// in your keychain, and optionally a notarytool keychain profile:
//
//   PATH_FINDER_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" \
//   PATH_FINDER_NOTARY_PROFILE=path-finder npm run package:mac
//
// The profile is made once with `xcrun notarytool store-credentials`; nothing
// here sees the Apple ID password. (From amal/next-fifteen, never merged.)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_NAME = "Path Finder";

// A terminal running under Rosetta reports x64 even on Apple Silicon, so ask the hardware.
function nativeArch() {
  try {
    return execFileSync("sysctl", ["-n", "hw.optional.arm64"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "1" ? "arm64" : "x64";
  } catch {
    return process.arch; // Intel Macs don't have the key at all
  }
}

const arch = process.env.PATH_FINDER_ARCH || process.env.TRIP_ARCH || nativeArch();

// Which build this is, and what changed in it, written into the app for
// Settings and "What's new" to read (server/build.js). Taken away again once
// the app is built: it belongs to the build, not the checkout.
const { readNews } = await import("../server/build.js");
const stamp = path.join(root, "build.json");
const git = (...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
fs.writeFileSync(stamp, JSON.stringify({
  commit: git("rev-parse", "--short", "HEAD"),
  branch: git("rev-parse", "--abbrev-ref", "HEAD"),
  dirty: Boolean(git("status", "--porcelain")),
  builtAt: new Date().toISOString(),
  news: readNews(fs.readFileSync(path.join(root, "path-finder.md"), "utf8")).slice(-8),
}, null, 2));

const [outDir] = await packager({
  dir: root,
  out: path.join(root, "dist"),
  name: APP_NAME,
  executableName: APP_NAME,
  platform: "darwin",
  arch: /** @type {any} */ (arch),
  icon: path.join(root, "electron", "icon.icns"),
  appBundleId: "local.path-finder",
  appCategoryType: "public.app-category.travel",
  // Asked the first time a plan is sent to Reminders.
  extendInfo: { NSAppleEventsUsageDescription: "Path Finder adds a plan's bookings and packing to Reminders when you ask it to." },
  asar: true,
  overwrite: true,
  prune: true,
  // Never bake in local data, tests or a .env that might hold an API key -
  // nor anything the desktop app has no use for. The iOS project is the big
  // one: Xcode leaves ~150MB of derived data under ios/build, and all of it
  // was being copied into the bundle, which is what finally filled the disk.
  ignore: [
    /^\/data(\/|$)/,
    /^\/dist(\/|$)/,
    /^\/test(\/|$)/,
    /^\/scripts(\/|$)/,
    /^\/samples(\/|$)/,
    /^\/ios(\/|$)/,
    /^\/\.git(\/|$)/,
    /^\/\.github(\/|$)/,
    /^\/\.claude(\/|$)/,
    /^\/\.env$/,
    /^\/\.gitignore$/,
    /^\/Dockerfile$/,
    /^\/fly\.toml$/,
    /^\/DEPLOY\.md$/,
    /^\/run\.sh$/,
    /^\/path-finder\.md$/,
  ],
});

fs.rmSync(stamp, { force: true });

const appPath = path.join(outDir, `${APP_NAME}.app`);

const identity = process.env.PATH_FINDER_SIGN_IDENTITY || "";
const notaryProfile = process.env.PATH_FINDER_NOTARY_PROFILE || "";

if (!identity) {
  // No Developer ID named, so ad hoc: enough for this Mac to run it, not for anyone else's.
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
} else {
  // Hardened runtime and a timestamp are what notarization asks for.
  execFileSync("codesign", ["--force", "--deep", "--options", "runtime", "--timestamp", "--sign", identity, appPath], { stdio: "inherit" });
}
execFileSync("codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "inherit" });

if (identity && notaryProfile) {
  // Apple checks it and the ticket is stapled on, so it opens offline too.
  const zip = path.join(outDir, `${APP_NAME}.zip`);
  execFileSync("ditto", ["-c", "-k", "--keepParent", appPath, zip], { stdio: "inherit" });
  execFileSync("xcrun", ["notarytool", "submit", zip, "--keychain-profile", notaryProfile, "--wait"], { stdio: "inherit" });
  execFileSync("xcrun", ["stapler", "staple", appPath], { stdio: "inherit" });
}

const signed = !identity ? "signed ad hoc: it opens on this Mac only"
  : notaryProfile ? `signed as ${identity} and notarized: it opens on any Mac`
  : `signed as ${identity}, not notarized: other Macs will still warn until it is`;
console.log(`\n  Built ${path.relative(root, appPath)} (${arch}), ${signed}\n`);

// With --install, the build goes to ~/Applications as well, so the app you
// open lives somewhere that lasts. It used to be launched straight out of a
// dist folder inside a temporary checkout, which disappears when that
// checkout is cleaned up - and the app with it.
if (process.argv.includes("--install")) {
  const dest = path.join(os.homedir(), "Applications", `${APP_NAME}.app`);
  // Copying over a running app leaves it half old and half new. It is asked
  // to quit - the way the Dock's Quit does, so it saves and closes properly -
  // and opened again once the new one is in place. Refusing and saying "quit
  // it and run this again" left the old build in place twice.
  const running = () => {
    try { return execFileSync("pgrep", ["-f", `${dest}/Contents/MacOS/`], { encoding: "utf8" }).trim(); }
    catch { return ""; }
  };
  const wasOpen = Boolean(running());
  if (wasOpen) {
    console.log(`  ${APP_NAME} is open; asking it to quit…`);
    try { execFileSync("osascript", ["-e", `tell application (POSIX file ${JSON.stringify(dest)} as text) to quit`], { stdio: "ignore" }); } catch {}
    const until = Date.now() + 20_000;
    while (running() && Date.now() < until) execFileSync("sleep", ["0.5"]);
    if (running()) {
      console.log(`  Not installed: ${APP_NAME} didn't quit (it may be asking something). Quit it and run this again.\n`);
      process.exit(1);
    }
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  execFileSync("ditto", [appPath, dest], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", dest], { stdio: "inherit" });
  console.log(`  Installed to ${dest}${wasOpen ? ", and opened again" : ""}\n`);
  if (wasOpen) execFileSync("open", [dest]);
}
