// Photographs of places, from their Wikipedia articles. No API key and no
// third-party tracker, cached on disk so a second export doesn't re-fetch and a
// downloaded itinerary carries its pictures with it. Every photo keeps the
// credit and licence the export has to print.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DATA_DIR } from "./store.js";

const API = "https://en.wikipedia.org/w/api.php";
const MEDIA = "https://en.wikipedia.org/api/rest_v1/page/media-list";
// Wikimedia's User-Agent policy asks every tool to identify itself AND give a
// way to reach whoever runs it. A string without that contact gets throttled
// hard: back to back against the same endpoint, "PathFinder/1.0 (personal local
// trip planner)" answered 429 while this one answered 200. That throttling was
// why trips kept ending up with no cover photograph.
export const UA = "PathFinder/1.0 (https://github.com/amalmehta/path-finder)";
const PHOTO_DIR = path.join(DATA_DIR, "photos");
const execFileP = promisify(execFile);
// Wikimedia serves its images from several hosts; nothing else is ever fetched.
const IMAGE_HOST = /(^|\.)wikimedia\.org$/;
const TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 6_000_000;

// A country's lead image is its flag, and articles are full of maps, emblems,
// stamps and old engravings. None of those is a photograph of the place.
const NOT_A_PHOTOGRAPH =
  /\.svg$|flag|coat[_ ]of[_ ]arms|emblem|\bseal\b|logo|locator|orthographic|globe|projection|\bmaps?\b|stamp|banner|\bicon\b|diagram|chart|engraving|painting|drawing|portrait|\bcoin\b|\b1[5-9]\d\d\b/i;

const idFor = (place) => createHash("sha1").update(place.toLowerCase()).digest("hex").slice(0, 12);
const stripTags = (html) => String(html || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const trimTo = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
// File names join words with underscores, which count as word characters - so
// word-boundary rules like "a year in the name" only work once they're spaces.
const looksLikeAPhotograph = (title) => !NOT_A_PHOTOGRAPH.test(String(title).replace(/_/g, " "));

// What the file is filed under says more than its name: old prints, satellite
// imagery and archive photographs are all labelled on Commons.
// Categories that mean this is a picture OF something rather than a picture of
// somewhere. The second group was added after a trip to windward Oʻahu came back
// illustrated with the Hawaii state quarter: a coin, filed under "With currency",
// "50 State quarter (Hawaii)" and "Location not applicable", and large enough to
// pass every other test.
export const isTravelPhoto = (categories) => !NOT_A_TRAVEL_PHOTO.test(String(categories || ""));

const NOT_A_TRAVEL_PHOTO = new RegExp(
  [
    "engraving", "lithograph", "\\bdrawings?\\b", "\\bpaintings?\\b",
    // Any map at all. "Old maps" and "historical maps" were too specific: a trip
    // to windward Oʻahu drew "Bathymetric maps of the Pacific Ocean" and one to
    // Vava'u drew a chart filed under "1770s maps of Oceania".
    "\\bmaps?\\b", "\\bcharts?\\b", "\\bdiagrams?\\b", "satellite (pictures|images)",
    "black and white photograph", "1[5-9]\\d{2}s? (photograph|print)",
    "\\d{2}th-century", "gallica",
    // Symbols and documents, which illustrate plenty of place articles.
    "with currency", "\\bcoins?\\b", "banknotes?", "\\bmoney\\b", "state quarter",
    "\\bflags? of\\b", "coats? of arms", "\\bseals? of\\b", "emblems?", "heraldry",
    "\\blogos?\\b", "postage stamps?", "\\bmedals?\\b",
    "location not applicable", "transparent background",
  ].join("|"),
  "i"
);

// Wikipedia asks for polite use: one request at a time, with a gap between them,
// and a wait when it says we're going too fast.
const GAP_MS = 700;
let queue = Promise.resolve();

function polite(work) {
  const run = queue.then(async () => {
    const result = await work();
    await new Promise((r) => setTimeout(r, GAP_MS));
    return result;
  });
  queue = run.then(() => {}, () => {});
  return run;
}

function fetchPolitely(url, init = {}) {
  return polite(async () => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        ...init,
        headers: { "user-agent": UA, ...(init.headers || {}) },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return res;
      const worthRetrying = res.status === 429 || res.status >= 500;
      if (attempt >= 1 || !worthRetrying) throw new Error(`Wikipedia answered ${res.status}`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  });
}

async function api(params) {
  const url = new URL(API);
  url.search = new URLSearchParams({ format: "json", formatversion: "2", action: "query", ...params }).toString();
  const body = await (await fetchPolitely(url, { headers: { accept: "application/json" } })).json();
  // MediaWiki reports some throttles as a 200 with an error in the body.
  if (body?.error) throw new Error(body.error.info || "Wikipedia refused the request");
  return body;
}

async function articleImages(title) {
  const res = await fetchPolitely(`${MEDIA}/${encodeURIComponent(title.replace(/ /g, "_"))}`, {
    headers: { accept: "application/json" },
  });
  const body = await res.json();
  return (body.items || []).filter((i) => i.type === "image" && i.title).map((i) => i.title);
}

// One call for every candidate: size, credit and licence together.
async function usableImages(titles, limit = 1) {
  if (!titles.length) return [];
  const info = await api({
    titles: titles.join("|"),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1600",
  });
  const key = (title) => title.replace(/_/g, " ").toLowerCase();
  const byTitle = new Map((info?.query?.pages || []).map((p) => [key(p.title), p.imageinfo?.[0]]));

  const out = [];
  for (const title of titles) {
    const image = byTitle.get(key(title));
    if (!image?.thumburl || !TYPES[image.mime]) continue;
    if (!isTravelPhoto(stripTags(image.extmetadata?.Categories?.value))) continue;
    // Small originals are icons or thumbnails of something else, not photographs.
    if ((image.width || 0) < 1000) continue;
    out.push({
      title,
      url: image.thumburl,
      width: image.thumbwidth || image.width,
      height: image.thumbheight || image.height,
      credit: trimTo(stripTags(image.extmetadata?.Artist?.value), 90),
      license: stripTags(image.extmetadata?.LicenseShortName?.value),
      sourceUrl: image.descriptionurl || "",
    });
    if (out.length >= limit) break;
  }
  return out;
}

const firstUsable = async (titles) => (await usableImages(titles, 1))[0] || null;

// A file name is the only caption Wikipedia's media list offers. They are mostly
// "Kinkaku-ji_2019_a.jpg" - the landmark, then noise - so keep the words and drop
// the rest. Anything left looking like a camera dump is not worth showing.
function captionFrom(title) {
  const words = String(title)
    .replace(/^File:/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b(DSC|IMG|DSCF|P\d{4})[\s_]?\d*\b/gi, "")
    .replace(/\b(1[5-9]|20)\d{2}\b/g, "")   // years
    .replace(/\b\d{2,}\b/g, "")            // sequence numbers
    .replace(/\(\s*\)/g, "")               // brackets those numbers left behind
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/^[\s,;:.\-]+|[\s,;:.\-]+$/g, "");
  if (words.length < 3 || /^\d+$/.test(words)) return "";
  return trimTo(words, 60);
}

/** A photograph of a place, from its Wikipedia article. Downloaded and cached. */
// A destination is written for the traveller, not for an encyclopaedia:
// "Værøy, Lofoten, Norway (with Bodø as the hinge)", "La Palma, Canary Islands —
// based in San Andrés y Sauces, north-east coast". Searched whole, those match
// nothing and the trip ends up with no picture at all. So the name is simplified
// a step at a time until something answers: drop the parenthetical, drop the
// clause after the dash, then keep only the place itself.
export function placeQueries(name) {
  const full = String(name || "").trim();
  if (!full) return [];

  const noParens = full.replace(/\s*\([^)]*\)/g, "").trim();
  const beforeDash = noParens.split(/\s+[—–]\s+/)[0].trim();
  const firstPart = beforeDash.split(",")[0].trim();

  // Ordered most specific first, de-duplicated, and never an empty string.
  return [...new Set([full, noParens, beforeDash, firstPart])].filter(Boolean).slice(0, 4);
}

// Fold for comparison only: lower case, accents off, everything that is not a
// letter or digit gone, so "Værøy Municipality" and "Værøy" line up and the
// okina in "Oʻahu" does not matter.
const fold = (text) =>
  String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9æøåðþ]+/g, "");

/**
 * Candidate articles, best match for the place first. The place is the last and
 * simplest query - the bare name - so an article titled after it beats one
 * merely containing it, which beats one that is some larger region entirely.
 */
export function rankByPlace(pages, destination) {
  const queries = placeQueries(destination);
  const place = fold(queries[queries.length - 1] || destination);
  const score = (title) => {
    const t = fold(title);
    if (!place || !t) return 0;
    if (t === place) return 3;      // the article is the place
    if (t.includes(place)) return 2; // "Værøy Municipality" for Værøy
    if (place.includes(t)) return 1; // a shorter title the place name contains
    return 0;                        // Lofoten for Værøy, Hawaii for Oʻahu
  };
  // Stable: equal scores keep the order the searches found them in.
  return pages
    .map((page, i) => ({ page, i, s: score(page.title) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.page);
}

/**
 * A photograph for a place.
 *
 * `skip` steps past the first N candidates. Choosing which picture represents
 * somewhere is not a thing an encyclopaedia can be relied on for - Oʻahu's
 * article leads with a satellite image and then offers Pearl Harbor twice
 * before it offers a beach - so rather than guessing harder, the caller can ask
 * for the next one.
 */
export async function fetchPhoto(place, { skip = 0 } = {}) {
  const name = String(place || "").trim();
  if (!name) return null;

  // Search can land on an article far broader than the destination: asking for
  // "Windward Oʻahu — Punaluʻu, Hawaiʻi" returns the article for the STATE of
  // Hawaii, whose pictures are of another island, and "Værøy, Lofoten, Norway"
  // returns Lofoten rather than Værøy. So every variant is tried, the candidate
  // articles are ranked by how well their title matches the place itself, and
  // the broad ones are only fallen back on.
  const candidates = [];
  for (const query of placeQueries(name)) {
    const found = await api({ generator: "search", gsrsearch: query, gsrlimit: "1", prop: "pageimages", piprop: "name" });
    const page = found?.query?.pages?.[0];
    if (page?.title && !candidates.some((p) => p.title === page.title)) candidates.push(page);
  }
  if (!candidates.length) return null;
  const pages = rankByPlace(candidates, name);

  // Candidates in the order they deserve to be offered: each article's own lead
  // image first, since that is what it considers a picture of itself, then what
  // the best-matching articles otherwise show.
  const wanted = skip + 1;
  const found = [];
  const take = async (titles, page) => {
    for (const c of await usableImages(titles, wanted - found.length)) {
      if (!found.some((f) => f.chosen.sourceUrl === c.sourceUrl)) found.push({ chosen: c, source: page });
    }
  };

  for (const page of pages) {
    if (found.length >= wanted) break;
    if (page.pageimage && looksLikeAPhotograph(page.pageimage)) await take([`File:${page.pageimage}`], page);
  }
  for (const page of pages.slice(0, 2)) {
    if (found.length >= wanted) break;
    const rest = (await articleImages(page.title).catch(() => []))
      .filter((title) => looksLikeAPhotograph(title))
      .slice(0, 8);
    await take(rest, page);
  }

  // Past the end, wrap round rather than leaving them with nothing.
  const pick = found.length ? found[skip % found.length] : null;
  const chosen = pick?.chosen || null;
  const source = pick?.source || null;
  if (!chosen) return null;

  const url = new URL(chosen.url);
  if (!IMAGE_HOST.test(url.hostname)) return null;

  const res = await fetchPolitely(url);
  const ext = TYPES[(res.headers.get("content-type") || "").split(";")[0].trim()];
  if (!ext) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return null;

  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  // Named for the picture, not the place. Named for the place, "Another
  // picture" wrote over the same file, so the browser kept showing the cached
  // old one beside the new credit, and two trips to one place swapped each
  // other's covers.
  const id = `${idFor(chosen.url)}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, id), bytes);

  return {
    id,
    place: name,
    title: source.title,
    width: chosen.width,
    height: chosen.height,
    credit: chosen.credit,
    license: chosen.license,
    sourceUrl: chosen.sourceUrl || `https://en.wikipedia.org/wiki/${encodeURIComponent(source.title)}`,
    at: new Date().toISOString(),
  };
}

// Download one already-chosen image and keep it on disk. `key` separates several
// photos of the same place, which would otherwise all land on one filename.
async function download(image, key) {
  const url = new URL(image.url);
  if (!IMAGE_HOST.test(url.hostname)) return null;

  const res = await fetchPolitely(url);
  const ext = TYPES[(res.headers.get("content-type") || "").split(";")[0].trim()];
  if (!ext) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return null;

  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const id = `${idFor(key)}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, id), bytes);
  return id;
}

/**
 * Several photographs of a place rather than one: a Wikipedia article about
 * somewhere leads with the place and goes on to what it is known for, so the
 * images after the lead are usually its landmarks.
 */
export async function fetchPlacePhotos(place, limit = 3) {
  const name = String(place || "").trim();
  if (!name) return [];

  const found = await api({ generator: "search", gsrsearch: name, gsrlimit: "1", prop: "pageimages", piprop: "name" });
  const page = found?.query?.pages?.[0];
  if (!page?.title) return [];

  const lead = page.pageimage && looksLikeAPhotograph(page.pageimage) ? [`File:${page.pageimage}`] : [];
  const rest = (await articleImages(page.title).catch(() => []))
    .filter((title) => looksLikeAPhotograph(title) && !lead.includes(title));
  // Ask for more than we need: some candidates fail on size, licence or type.
  const chosen = await usableImages([...lead, ...rest].slice(0, 12), limit);

  const photos = [];
  for (const image of chosen) {
    try {
      const id = await download(image, `${name}#${image.title}`);
      if (!id) continue;
      photos.push({
        id,
        place: name,
        caption: captionFrom(image.title),
        width: image.width,
        height: image.height,
        credit: image.credit,
        license: image.license,
        sourceUrl: image.sourceUrl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title)}`,
      });
    } catch (err) {
      console.warn(`[photos] ${image.title}: ${err.message}`);
    }
  }
  return photos;
}

/**
 * Delete the picture files nothing refers to any more.
 *
 * Photos are fetched against a trip or a place and written to disk by a name
 * derived from the subject. Delete the trip, re-fetch the place, skip to the
 * next picture - and the old file stays, referred to by nothing, for good.
 * It is only megabytes, but it is megabytes that only ever grow.
 *
 * Takes the set of ids still in use rather than working them out, because
 * this module does not know the shape of the store and should not learn it.
 *
 * Nothing younger than `minAgeMs` goes, whatever the set says. A picture is
 * written to disk before the store that refers to it is saved - a request
 * fetching one is still running - and a sweep in that gap would delete it out
 * from under the request that just paid for it.
 */
export function sweepPhotos(keep, { minAgeMs = 60 * 60 * 1000, now = Date.now() } = {}) {
  if (!fs.existsSync(PHOTO_DIR)) return { removed: 0, bytes: 0 };
  const alive = new Set(keep);
  let removed = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(PHOTO_DIR)) {
    if (alive.has(name)) continue;
    // Only files this app writes, so a stray thing in the folder is left be.
    if (!/^[a-f0-9]{12}\.(jpg|png|webp)$/.test(name)) continue;
    try {
      const file = path.join(PHOTO_DIR, name);
      const stat = fs.statSync(file);
      if (now - stat.mtimeMs < minAgeMs) continue;
      bytes += stat.size;
      fs.rmSync(file);
      removed++;
    } catch {
      // A file we cannot remove is not worth failing a request over.
    }
  }
  sweepSized(alive);
  return { removed, bytes };
}

// --- smaller copies ------------------------------------------------------------
//
// Photos are kept as fetched: a median of 650 KB and up to 5 MB, for a cover
// drawn 300 pixels wide in the list of trips. Opening Trips decoded a dozen of
// them before it could paint, which was most of a second and a half. A copy
// at the size the screen asks for is made once, with macOS's own `sips`, and
// kept beside the original; anywhere without `sips`, or for a photo already
// small, the original is served as before.

/** The widths the page asks for. Anything else gets the original. */
export const PHOTO_WIDTHS = new Set([480, 960, 1600]);
const SIZED_DIR = path.join(PHOTO_DIR, "sized");
const SMALL_ENOUGH = 250 * 1024;
const making = new Map(); // one sips per copy, however many ask at once
let running = 0;
/** @type {(() => void)[]} */
const waiting = [];
const slot = () => (running < 3 ? Promise.resolve(running++) : new Promise((r) => waiting.push(() => r(undefined))).then(() => running++));
const free = () => { running--; waiting.shift()?.(); };

/** The photo at most `width` wide, made the first time it is asked for. */
export async function photoSized(id, width) {
  const found = photoBytes(id);
  if (!found || !PHOTO_WIDTHS.has(width) || process.platform !== "darwin" || found.buffer.length <= SMALL_ENOUGH) return found;
  const out = path.join(SIZED_DIR, `${width}-${id.replace(/\.\w+$/, "")}.jpg`);
  // Ids come from the place's name, so "Refresh photos" can put a new picture
  // under the same one: a copy older than its original is made again.
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(path.join(PHOTO_DIR, id)).mtimeMs) return smaller(out, found);
  if (!making.has(out)) {
    making.set(out, (async () => {
      await slot();
      try {
        fs.mkdirSync(SIZED_DIR, { recursive: true });
        const tmp = `${out}.${process.pid}.tmp.jpg`;
        await execFileP("sips", ["-Z", String(width), "-s", "format", "jpeg", "-s", "formatOptions", "82", path.join(PHOTO_DIR, id), "--out", tmp], { timeout: 15_000 });
        fs.renameSync(tmp, out);
      } finally {
        free();
      }
    })().finally(() => making.delete(out)));
  }
  try {
    await making.get(out);
    return smaller(out, found);
  } catch (err) {
    console.warn(`[photos] no ${width}px copy of ${id}: ${err.message}`);
    return found;
  }
}

// A copy no smaller than the original is no use.
function smaller(out, found) {
  const buffer = fs.readFileSync(out);
  return buffer.length < found.buffer.length ? { buffer, contentType: "image/jpeg" } : found;
}

/** Smaller copies whose photo is gone. */
function sweepSized(alive) {
  if (!fs.existsSync(SIZED_DIR)) return;
  const stems = new Set([...alive].map((a) => String(a).replace(/\.\w+$/, "")));
  for (const name of fs.readdirSync(SIZED_DIR)) {
    const m = /^\d+-([a-f0-9]{12})\.jpg$/.exec(name);
    if (!m || stems.has(m[1])) continue;
    try { fs.rmSync(path.join(SIZED_DIR, name)); } catch {}
  }
}

export function photoBytes(id) {
  if (!/^[a-f0-9]{12}\.(jpg|png|webp)$/.test(id || "")) return null;
  const file = path.join(PHOTO_DIR, id);
  if (!fs.existsSync(file)) return null;
  const [contentType] = Object.entries(TYPES).find(([, ext]) => ext === id.split(".").pop());
  return { buffer: fs.readFileSync(file), contentType };
}

/**
 * A photo for a saved page: inside it, so it works with no network, at 1600
 * pixels rather than as fetched. A page with a few 3-5 MB originals in it
 * was tens of megabytes, mostly picture nobody would see at that size.
 */
export async function photoEmbed(id) {
  const found = await photoSized(id, 1600);
  return found ? `data:${found.contentType};base64,${found.buffer.toString("base64")}` : null;
}

/** Photos travel inside the downloaded file, so it works with no network. */
export function photoDataUri(id) {
  const found = photoBytes(id);
  return found ? `data:${found.contentType};base64,${found.buffer.toString("base64")}` : null;
}
