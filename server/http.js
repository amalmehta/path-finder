// The plumbing between a request and a route: matching it, refusing it,
// serving files, compressing answers, and the shared-link pages.
import http from "node:http";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { load, saveTrouble } from "./store.js";
import { NoKeyError, ClaudeError } from "./claude.js";
import { appShell } from "./shell.js";
import { looksLikeShareToken, tripForToken, sharedTrip, sharedPage } from "./share.js";
import { withZone, validZone, withCall } from "./context.js";
import { startJob, publicJob } from "./jobs.js";
import { partialPlan } from "./partial.js";

import { here, PUBLIC, Raw, HttpError, originOf } from "./kernel.js";
import { tripTitle } from "./trips.js";

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };

// Text worth compressing: the app's own script and styles, the ranges, and
// most API answers are text that gzips to a quarter of its size or less.
const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg)/;

/**
 * Whether a static file is worth compressing for this request.
 *
 * Not for a page on the same machine. Loopback moves a megabyte in about a
 * millisecond, so all gzip buys there is its own cost: every script, the
 * stylesheet and the atlases at level 9, the first time each is asked for on
 * every launch - and in the Mac app that is paid on the main process, the one
 * the opening window is also waiting on. API answers are small and compressed
 * at a lighter level, and keep it.
 */
function gzipFor(req) {
  if (!/\bgzip\b/.test(req.headers["accept-encoding"] || "")) return false;
  return !/^(127\.|::1$|::ffff:127\.)/.test(req.socket?.remoteAddress || "");
}

/**
 * The store is written after the answer goes out, so a write that failed is
 * only known to later requests. Every answer says so while it lasts - decided
 * as the answer is sent, so a retry that worked doesn't still report failure -
 * and the page keeps an error up until it clears.
 */
function markUnsaved(res) {
  const unsaved = saveTrouble();
  if (unsaved && !res.headersSent) res.setHeader("x-save-failed", encodeURIComponent(unsaved.why).slice(0, 300));
}

/**
 * Send a finished body, gzipped when the client takes it and it is worth it.
 *
 * Under a kilobyte the headers cost about what compressing would save.
 */
function sendBody(req, res, status, headers, body) {
  markUnsaved(res);
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const type = String(headers["content-type"] || "");
  if (buf.length >= 1024 && COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    res.writeHead(status, { ...headers, "content-encoding": "gzip", vary: "accept-encoding" });
    return res.end(zlib.gzipSync(buf, { level: 6 }));
  }
  res.writeHead(status, COMPRESSIBLE.test(type) ? { ...headers, vary: "accept-encoding" } : headers);
  res.end(buf);
}

const MAX_BODY = 2_000_000;

/**
 * What a model failure is, as a status. Everything used to be 502, so the
 * page could not tell "wait a minute" from "this is broken": being rate
 * limited is 429 and unreachable is 503, both worth trying again, while a
 * rejected key is 401 and will be rejected again. The SDK has already retried
 * the passing ones by the time they get here.
 */
const CLAUDE_STATUS = { RATE_LIMIT: 429, OFFLINE: 503, BAD_KEY: 401, NO_MODEL: 403, SPEND_LIMIT: 402 };

/**
 * The request body as JSON.
 *
 * Bytes are gathered and decoded once at the end. Decoding each chunk as it
 * came cut any character that straddled two chunks in half, so a restore of a
 * big archive turned "Tromsø" into "Troms\uFFFD\uFFFD" and saved it that way. And a
 * body over the limit is stopped, not just answered: the rejection used to be
 * sent while the rest kept being read into memory.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        req.removeAllListeners("data");
        req.resume(); // drain and discard, so the 413 can still be sent
        return reject(new HttpError(413, "Body too large"));
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (size > MAX_BODY) return;
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new HttpError(400, "Body was not valid JSON")); }
    });
    req.on("error", reject);
  });
}

// The routes slow enough to be worth running as a job.
const JOBBABLE = new Set([
  "POST /api/trips/:id/itinerary",
  "POST /api/trips/:id/day",
  "POST /api/trips/:id/facts",
  "POST /api/trips/describe",
  "POST /api/trips/import",
  "POST /api/trips/:id/schedule",
  "POST /api/taste",
  "POST /api/profile/derive",
  "POST /api/feed",
  "POST /api/feed/:slug/brief",
  "POST /api/cache/tidy",
]);

// --- plumbing ---------------------------------------------------------------

/** A path segment, decoded - or a 400, not an exception nobody catches. */
function decodeParam(raw) {
  try { return decodeURIComponent(raw); } catch { throw new HttpError(400, "That address is not well formed.", "BAD_PATH"); }
}

function match(routes, method, pathname) {
  const direct = `${method} ${pathname}`;
  // The key comes back too: it is how a route is recognised as a public one.
  if (routes[direct]) return { handler: routes[direct], params: {}, key: direct };
  const parts = pathname.split("/");
  for (const key of Object.keys(routes)) {
    const [m, pattern] = key.split(" ");
    if (m !== method || !pattern.includes(":")) continue;
    const pp = pattern.split("/");
    if (pp.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(":")) params[pp[i].slice(1)] = decodeParam(parts[i]);
      else if (pp[i] !== parts[i]) { ok = false; break; }
    }
    if (ok) return { handler: routes[key], params, key };
  }
  return null;
}

// Browser libraries served straight out of node_modules, so the map needs no
// CDN. Keyed by URL prefix.
const VENDOR = {
  "/vendor/leaflet/": path.join(here, "..", "node_modules", "leaflet", "dist"),
  "/vendor/world-atlas/": path.join(here, "..", "node_modules", "world-atlas"),
  "/vendor/topojson-client/": path.join(here, "..", "node_modules", "topojson-client", "dist"),
};

// Static files as last sent, compressed, keyed by path and version, so a file
// is gzipped once per edit rather than once per request.
const gzipped = new Map();

// The page itself may run only its own scripts. Styles allow inline because
// every element helper call sets a style attribute; scripts never do. Images
// come from here (photos are proxied) plus the map's detail tiles.
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Headers every response carries. Before this the app sent none of them: no
 * policy on what the page could run, nothing stopping another site framing it.
 */
function baseHeaders(res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "same-origin");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
}

function serveStatic(req, res, pathname) {
  let root = PUBLIC;
  let rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  for (const [prefix, dir] of Object.entries(VENDOR)) {
    if (pathname.startsWith(prefix)) {
      root = dir;
      rel = pathname.slice(prefix.length);
    }
  }
  const file = path.join(root, rel);
  // Never serve outside the chosen root.
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found");
  }
  const type = MIME[path.extname(file)] || "application/octet-stream";
  // The opening page goes out with its splash already drawn (server/shell.js).
  // Should that ever fail, the file as it is still opens the app.
  let shell = null;
  if (root === PUBLIC && rel === "index.html") {
    try {
      shell = appShell(PUBLIC);
    } catch (err) {
      console.error("[shell] couldn't prepare the opening page:", err.message);
    }
  }
  if (shell) {
    const headers = { "content-type": type, "cache-control": "no-cache", "content-security-policy": APP_CSP, etag: shell.etag };
    if (req.headers["if-none-match"] === shell.etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    return sendBody(req, res, 200, headers, shell.body);
  }
  // Still "no-cache" - an edited file has to show on the next load - but with
  // a version to check against, so an unchanged file costs a 304 rather than
  // the whole of app.js again.
  const stat = fs.statSync(file);
  const etag = `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const headers = { "content-type": type, "cache-control": "no-cache", etag };
  if (type.startsWith("text/html")) headers["content-security-policy"] = APP_CSP;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  if (!COMPRESSIBLE.test(type) || stat.size < 1024 || !gzipFor(req)) {
    res.writeHead(200, COMPRESSIBLE.test(type) ? { ...headers, vary: "accept-encoding" } : headers);
    // A file that can't be read (or vanished since the stat) ends this
    // response; unheard, the stream's error would take the whole server down.
    return fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  }
  let zipped = gzipped.get(file);
  if (zipped?.etag !== etag) {
    zipped = { etag, body: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) };
    gzipped.set(file, zipped);
  }
  res.writeHead(200, { ...headers, "content-encoding": "gzip", vary: "accept-encoding" });
  res.end(zipped.body);
}

// Loopback binding keeps other machines out. These two checks keep other
// websites out: a page elsewhere can't reach the server through a hostname it
// controls (DNS rebinding), and can't post changes to it from its own origin.
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const WRITES = (method) => method !== "GET" && method !== "HEAD";

function refuse(req) {
  const host = req.headers.host || "";
  const { origin } = req.headers;

  if (!LOOPBACK_HOST.test(host)) return "Unexpected host";
  if (WRITES(req.method) && origin && origin !== `http://${host}`)
    return "Cross-origin request refused";
  return null;
}

/**
 * What a shared link shows, or null for anything that is not a live link.
 *
 */
async function openShared(token) {
  if (!looksLikeShareToken(token)) return null;
  const show = (s, trip) => trip && sharedTrip(trip, { title: tripTitle(trip), notes: s.notes, privateNotes: s.privateNotes });
  const s = load();
  return show(s, tripForToken(s, token)) || null;
}

// Every answer at a shared address carries these, the 404 included, so a
// missing link and a revoked one look the same down to the headers. Never
// cached, so revoking is not undone by a copy somewhere on the way; never
// sent on as a referrer, so the token does not leak out of the page.
const SHARED_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
};

/**
 * A shared trip, for whoever has the link: signed in or not, this account or
 * another. Guessed, revoked, malformed or for a trip since deleted, it is the
 * same plain 404, which says nothing about whether a trip was ever there.
 */
async function sharedRoute(req, res, url) {
  const token = url.pathname.slice("/s/".length);
  let view = null;
  if ((req.method === "GET" || req.method === "HEAD") && !token.includes("/")) {
    try { view = await openShared(token); } catch (err) { console.error("[shared]", err); }
  }
  if (!view) {
    res.writeHead(404, { ...SHARED_HEADERS, "content-type": "text/plain" });
    return res.end("Not found");
  }
  return sendBody(req, res, 200, {
    ...SHARED_HEADERS,
    "content-type": "text/html; charset=utf-8",
    // The page has no script and loads nothing; this keeps it that way even
    // if something in a plan ever got past the escaping.
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  }, sharedPage(view));
}

/** The server, answering from one table of routes. */
export const createServer = (routes) => http.createServer(async (req, res) => {
  baseHeaders(res);
  // For the host's health check, which arrives by the machine's own address
  // and so would be refused by the host check below. Says nothing but that
  // this process is up and answering, which a crashed boot never is.
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
    return res.end("ok");
  }
  try {
    await answer(req, res, routes);
  } catch (err) {
    // Every request ends here rather than in an unhandled rejection. One
    // address with a bad % in it - /api/trips/%E0 - used to throw before the
    // try below it, and an unhandled rejection takes the whole process down:
    // anyone, signed in or not, could stop the server with a single request.
    //
    // A malformed address is the caller's fault and stays a 400. Anything
    // else without a status is a bug here, and was also answered "Bad
    // request" and never logged, so it could not be found.
    const known = Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599;
    const status = known ? err.status : err instanceof URIError ? 400 : 500;
    if (status >= 500) console.error(`  ${req.method} ${String(req.url).split("?")[0]} failed:`, err?.stack || err);
    if (res.headersSent) return res.end();
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({
      error: status >= 500 ? "Something went wrong on our side." : err?.message || "Bad request",
      code: err?.code || (status >= 500 ? "SERVER" : "BAD_REQUEST"),
    }));
  }
});

async function answer(req, res, routes) {
  const refusal = refuse(req);
  if (refusal) {
    res.writeHead(403, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: refusal, code: "FORBIDDEN" }));
  }
  const url = new URL(req.url, originOf(req));

  if (url.pathname.startsWith("/s/")) {
    return sharedRoute(req, res, url);
  }
  if (!url.pathname.startsWith("/api/")) return serveStatic(req, res, url.pathname);

  const found = match(routes, req.method, url.pathname); // may throw a 400 for a bad path
  if (!found) {
    res.writeHead(404, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "No such endpoint" }));
  }

  try {
    const body = req.method === "GET" || req.method === "DELETE" ? {} : await readBody(req);
    // Query string as a plain object; handlers that don't want it ignore it.
    const args = [body, found.params, Object.fromEntries(url.searchParams), req, res];
    // Answered as of the day it is where they are. The app says its zone on
    // every request; a request that didn't is answered in the server's own.
    // A plain link - a download - cannot set a header, so it may say it as ?tz=.
    const zone = validZone(req.headers["x-time-zone"]) || validZone(url.searchParams.get("tz"));

    // Asked for as a job: answer now with its id, and carry on with the work.
    if (url.searchParams.get("async") === "1" && JOBBABLE.has(found.key)) {
      // A plan being written shows its finished days while it waits.
      const peek = found.key === "POST /api/trips/:id/itinerary" ? partialPlan : null;
      const job = startJob({ owner: "local", kind: found.key, label: url.pathname, peek }, ({ signal, progress }) =>
        withCall({ signal, progress }, () => withZone(zone, () => found.handler(...args))));
      return sendBody(req, res, 202, { "content-type": "application/json" }, JSON.stringify({ job: publicJob(job) }));
    }

    // Otherwise the work is this request's, and ends with it: a tab closed
    // mid-call cancels the model call rather than paying for an answer
    // nobody will read.
    const gone = new AbortController();
    res.on("close", () => { if (!res.writableFinished) gone.abort(); });
    const out = await withCall({ signal: gone.signal }, () => withZone(zone, () => found.handler(...args)));
    if (out instanceof Raw) return sendBody(req, res, 200, out.headers, out.body);
    sendBody(req, res, 200, { "content-type": "application/json" }, JSON.stringify(out));
  } catch (err) {
    // Any error may name its own status - HttpError does, and so do the ones
    // thrown out of modules that have no reason to import HttpError.
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
      ? err.status
      : err instanceof NoKeyError ? 400 : err instanceof ClaudeError ? (CLAUDE_STATUS[err.code] || 502) : 500;
    if (status >= 500) console.error(`[${req.method} ${url.pathname}]`, err);
    if (res.headersSent) return res.end();
    markUnsaved(res);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: err.message || "Something went wrong", code: err.code || "ERROR" }));
  }
}
