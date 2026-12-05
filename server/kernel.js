// The small things every part of the server leans on: the error a handler
// throws, a body that is not JSON, the tidying every field gets on the way in,
// where the app's files are and the address a request came to.
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { load } from "./store.js";
import { resolveKey } from "./claude.js";
import * as keychain from "./keychain.js";
import * as P from "./prompts.js";
import { today } from "./calendar.js";
import { COORDS } from "./offline.js";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC = path.join(here, "..", "public");

export class Raw {
  constructor(body, { contentType, filename, cacheControl } = /** @type {{ contentType?: string, filename?: string, cacheControl?: string }} */ ({})) {
    this.body = body;
    this.headers = { "content-type": contentType };
    if (filename) this.headers["content-disposition"] = `attachment; filename="${filename.replace(/["\\]/g, "")}"`;
    if (cacheControl) this.headers["cache-control"] = cacheControl;
  }
}

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || "ERROR";
  }
}

export const clean = (v, max = 200) => String(v ?? "").trim().slice(0, max);
export const cleanList = (v, max = 40) =>
  (Array.isArray(v) ? v : String(v ?? "").split("\n"))
    .map((x) => clean(x, 160))
    .filter(Boolean)
    .slice(0, max);

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// (0, 0) is the locate prompt's "can't place this" answer, so it never counts
// as a real position.
export function validCoords(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function stripBadCoords(o) {
  if (o && !validCoords(o.lat, o.lng)) {
    delete o.lat;
    delete o.lng;
  }
  return o;
}

export const coordsOf = (o) => (o && validCoords(o.lat, o.lng) ? { lat: o.lat, lng: o.lng } : null);
export const datasetCoords = (slug) => (COORDS[slug] ? { lat: COORDS[slug][0], lng: COORDS[slug][1] } : null);
export const tasteId = (text) => `taste:${createHash("sha1").update(text).digest("hex").slice(0, 10)}`;

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function thisMonth() {
  return today().slice(0, 7);
}

// Newest month first; undated trips after dated ones, most recently logged first.
export function sortedPastTrips(s) {
  return [...s.pastTrips].sort(
    (a, b) => (b.when || "").localeCompare(a.when || "") || (b.createdAt || "").localeCompare(a.createdAt || "")
  );
}

const monthName = (when) => {
  if (!when) return "";
  const [y, m] = String(when).split("-");
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
};

export function keySource() {
  const s = load();
  if (keychain.read()) return "macOS Keychain";
  if (s.settings.apiKey) return "saved in app";
  if (process.env.ANTHROPIC_API_KEY) return "ANTHROPIC_API_KEY";
  if (resolveKey()) return ".env file";
  return null;
}

/** Keep the entries for people who are still there, drop the rest. */
export const pick = (obj, names) => {
  const keep = new Set(names);
  return Object.fromEntries(Object.entries(obj).filter(([k]) => keep.has(k)));
};

/**
 * How many of these have not been looked at since they changed.
 *
 * Compared against when the set was made rather than against a flag, so a
 * re-read that says something new about somebody is unread again, and one
 * that says the same thing is not.
 */
export function unreadNudges(nudges) {
  if (!nudges?.people?.length) return 0;
  return nudges.people.filter((n) => !nudges.seen[n.who] || nudges.seen[n.who] < nudges.at).length;
}

/** The cache as the screen sees it: each learning says whether it is in use. */
export function publicCache(cache) {
  // Always in, whatever the plan; the rest come in when a plan's words match.
  const use = new Set(P.learningsAlways(cache));
  const { learningsBefore, ...rest } = cache;
  return {
    ...rest,
    learnings: (cache.learnings || []).map((l) => ({ ...l, inUse: use.has(l) })),
    canUndoTidy: Boolean(learningsBefore?.learnings),
  };
}

// What a delete can be taken back from: the last trip, place and logged trip,
// for the next few seconds, not for next week. Cleared once used.
const undoSlots = { trip: null, place: null, past: null };
export const undoSlot = () => undoSlots;

export const originOf = (req) => `http://${req.headers.host}`;
