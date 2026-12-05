// The API key, kept where macOS keeps secrets.
//
// It has been sitting in store.json in plain text. Last round that file was
// narrowed to its owner, which stopped every process on the machine reading
// it, and left the actual problem: a secret in a JSON file gets into backups,
// into exports, into a copy somebody emails themselves, and it is readable by
// anything running as that user.
//
// The Keychain is the right place and it costs nothing to use: `security` is
// part of the system, there is no dependency, and the user's own login
// password gates it. Not available everywhere, so this always answers - and
// the plain-text path stays as the fallback rather than being ripped out,
// because an app that cannot be used on Linux is worse than one that keeps a
// key in a file there.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { DATA_DIR } from "./store.js";

const SERVICE = "Path Finder";

/**
 * One Keychain item per data directory, not one per machine.
 *
 * The first version of this used a single fixed name, and the test suite -
 * which saves a key called "sk-ant-saved" to check the route works - wrote
 * that into the real Keychain, where every other instance then picked it up
 * as the live key. A test run quietly replaced the key the app was using.
 *
 * The data directory is what actually distinguishes one instance from
 * another: the real app, a preview, a test run and a second account all have
 * their own, so that is what the item is named for.
 */
const ACCOUNT = `anthropic-api-key.${createHash("sha256").update(DATA_DIR).digest("hex").slice(0, 12)}`;

/**
 * Off entirely when asked, and whenever there are accounts.
 *
 * The tests ask. They are checking the route's behaviour, not the Keychain's,
 * and nothing that runs on a whim should be writing secrets into somebody's
 * login keychain.
 */
export const available = () =>
  process.platform === "darwin" && process.env.PATH_FINDER_NO_KEYCHAIN !== "1" && process.env.TRIP_NO_KEYCHAIN !== "1";

const run = (args, input) => {
  try {
    return execFileSync("security", args, {
      encoding: "utf8",
      input,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 5000,
    });
  } catch (err) {
    // The one failure that is not a failure: nothing stored yet.
    if (err.status === 44) return null;
    throw err;
  }
};

// What the Keychain last answered, kept for the life of the process.
//
// Asking means running `security`, synchronously, for ~40ms - and the key is
// looked up several times a request (/api/state alone asked three times), so
// every request paid for it with the whole server stopped. This instance is
// the only writer of its own item, so after the first answer the only things
// that can change it are write() and clear() below, which keep this in step.
// undefined is "not asked yet"; null is "asked, and nothing is stored".
let remembered;

/** The key the Keychain holds, or null. */
export function read() {
  if (!available()) return null;
  if (remembered !== undefined) return remembered;
  try {
    const out = run(["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"]);
    remembered = (out || "").trim() || null;
    return remembered;
  } catch {
    // Locked, denied, or no Keychain - fall back rather than fail, and not
    // remembered, so it is asked again once the Keychain is unlocked.
    return null;
  }
}

/**
 * Put the key in the Keychain, replacing whatever was there.
 *
 * The value goes in the argument list, which is not ideal - it is briefly
 * visible to other processes of the same user - and is the only thing that
 * works: `-w` with the value on stdin is accepted and silently stores an
 * empty string, which would quietly destroy the key rather than move it.
 *
 * The exposure is a few milliseconds to processes already running as this
 * user, which can read the Keychain item itself in any case. What this
 * actually fixes is the key living in a JSON file that gets copied into
 * backups and exports, and that is worth it.
 *
 * Read back before reporting success, because that silent-empty behaviour is
 * exactly the sort of thing that changes between OS versions.
 */
export function write(key) {
  if (!available() || !key) return false;
  try {
    run(["add-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-U", "-w", key]);
    remembered = undefined; // read back from the Keychain itself, not from here
    return read() === key;
  } catch {
    return false;
  }
}

/** Take it out again. */
export function clear() {
  if (!available()) return false;
  try {
    run(["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT]);
    remembered = null;
    return true;
  } catch {
    remembered = undefined; // not sure what is there any more
    return false;
  }
}
