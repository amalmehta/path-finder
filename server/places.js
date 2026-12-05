// People paste lists in every shape: one per line, bulleted, numbered, or all on
// one line separated by commas. This strips the decoration and keeps the names.
//
// A line can also carry what you want to DO somewhere - "scuba diving in
// hawaii" - and that half is worth keeping apart from the place. The place on
// its own geocodes ("hawaii" lands; "scuba diving in hawaii" is a coin toss),
// dedupes against the rest of the map, and reads properly in a list, while the
// experience is the thing that actually explains why the line is there at all.
const MAX_PLACES = 100;

// What counts as an experience, listed rather than guessed at.
//
// The tempting rule is "a word ending in -ing", and it is wrong: Beijing,
// Nanjing, Chongqing, Wyoming, Hastings and Reading are all places. So this is
// a vocabulary, and anything outside it leaves the line alone - which is the
// old behaviour, and the safe way to be wrong. Add to it freely.
const EXPERIENCES = [
  "scuba diving", "scuba", "diving", "dive", "dives", "snorkelling", "snorkeling",
  "freediving", "wreck diving", "drift diving",
  "surfing", "surf", "kitesurfing", "windsurfing", "sailing", "kayaking", "canoeing",
  "rafting", "paddling", "packrafting", "swimming", "wild swimming", "cold water swimming",
  "hiking", "trekking", "walking", "backpacking", "thru hiking", "climbing", "bouldering",
  "mountaineering", "scrambling", "caving", "canyoning", "via ferrata",
  "skiing", "ski touring", "snowboarding", "splitboarding", "snowshoeing", "skating",
  "cycling", "biking", "mountain biking", "bikepacking", "riding", "horse riding",
  "horseback riding",
  "fishing", "fly fishing", "foraging",
  "camping", "wild camping", "bivvying", "glamping", "van life",
  "birding", "birdwatching", "bird watching", "whale watching", "wildlife watching",
  "safari", "game drive", "gorilla trekking",
  "stargazing", "northern lights", "aurora", "midnight sun", "eclipse",
  "photography", "street photography",
  "eating", "dining", "street food", "food", "wine tasting", "wine", "brewery",
  "cooking", "cookery",
  "yoga", "meditation", "retreat", "spa", "hot springs", "onsen", "sauna", "banya",
  "festival", "carnival", "concert", "gig", "diwali", "hanami",
  "museums", "galleries", "architecture", "ruins", "temples", "pilgrimage",
  "road trip", "roadtrip", "rail", "train journey", "overlanding",
  "marathon", "running", "trail running", "race", "triathlon",
  "paragliding", "skydiving", "bungee", "ballooning", "hot air balloon",
  "sightseeing", "exploring", "wandering",
  "honeymoon", "anniversary", "sabbatical",
];

// Longest first, so "scuba diving" is found before "diving".
const EXPERIENCE_PHRASES = [...EXPERIENCES].sort((a, b) => b.length - a.length);

/** Does this half of a line name something to do rather than somewhere to be? */
function looksLikeExperience(text) {
  const words = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 6) return false; // a long clause is prose, not an activity
  const joined = ` ${words.join(" ")} `;
  return EXPERIENCE_PHRASES.some((phrase) => joined.includes(` ${phrase} `));
}

// " on " is deliberately absent: Henley on Thames, Burton on Trent, Weston super
// Mare and Southend on Sea are all written without hyphens often enough that it
// would cost more places than it caught activities.
const JOINERS = [
  { sep: " in ", experienceOn: "left" },
  { sep: " at ", experienceOn: "left" },
  { sep: " — ", experienceOn: "either" },
  { sep: " – ", experienceOn: "either" },
  { sep: " - ", experienceOn: "either" },
  { sep: ": ", experienceOn: "either" },
];

/**
 * Split one cleaned line into the place and, where there is one, the experience.
 *
 * Anything that does not clearly divide is left whole as a place, so a line
 * this does not understand behaves exactly as it did before.
 */
export function splitExperience(line) {
  for (const { sep, experienceOn } of JOINERS) {
    const at = line.indexOf(sep);
    if (at <= 0) continue;
    const left = line.slice(0, at).trim();
    const right = line.slice(at + sep.length).trim();
    if (!left || !right) continue;

    if (experienceOn !== "either") {
      if (looksLikeExperience(left)) return { name: right, experience: left };
      continue;
    }
    // "Hawaii — scuba diving" and "scuba diving — Hawaii" are the same request.
    if (looksLikeExperience(right) && !looksLikeExperience(left)) return { name: left, experience: right };
    if (looksLikeExperience(left) && !looksLikeExperience(right)) return { name: right, experience: left };
  }
  return { name: line, experience: "" };
}

// Small words stay small inside a name, as they would be written.
const SMALL = new Set(["a", "an", "and", "at", "by", "de", "del", "di", "do", "du", "for", "in", "la", "le", "of", "on", "the", "to", "y"]);

/**
 * A name typed all in lowercase, written as a name.
 *
 * Half the places on a real map were typed the way people type into a phone -
 * "athens", "acadia nat park", "burney falls, ca" - and showed that way
 * everywhere. Only the all-lowercase parts of a name are touched: anything
 * with a capital in it was written on purpose. A two-letter part after a
 * comma is a state or a country code, and goes to capitals.
 */
export function tidyName(name) {
  const text = String(name ?? "");
  if (!text.trim()) return text;
  return text
    .split(",")
    .map((part, i) => {
      // Each part on its own: "burney falls, CA" has its capitals in the
      // state code, and the name before it is still all lowercase.
      if (part !== part.toLowerCase()) return part;
      const bare = part.trim();
      if (i > 0 && /^[a-z]{2}$/.test(bare)) return part.replace(bare, bare.toUpperCase());
      let first = true;
      // A note in brackets - "(horse riding & hot air balloons)" - is a note,
      // not part of the name, and stays as it was written.
      return part.replace(/\([^)]*\)|[\p{L}\p{N}][\p{L}\p{N}'\u2019.-]*/gu, (word) => {
        if (word.startsWith("(")) return word;
        const keep = !first && SMALL.has(word);
        first = false;
        return keep ? word : word.charAt(0).toUpperCase() + word.slice(1);
      });
    })
    .join(",");
}

export function parsePlaceList(text) {
  const lines = String(text || "")
    .split(/[\n;]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  // A single line carrying several commas is a list too.
  const parts = lines.length === 1 && (lines[0].match(/,/g) || []).length >= 2 ? lines[0].split(",") : lines;

  const seen = new Set();
  const places = [];
  for (const part of parts) {
    const cleaned = part
      .replace(/^[\s\-–—*•·>]+/, "") // bullets
      .replace(/^\d+[.)]\s*/, "") // numbering
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
    if (!cleaned) continue;

    const { name, experience } = splitExperience(cleaned);
    if (!name) continue;
    // The same place twice is still one pin, but wanting two different things
    // there is two lines worth keeping.
    const key = `${name.toLowerCase()}|${experience.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ name: name.slice(0, 160), experience: experience.slice(0, 80) });
    if (places.length >= MAX_PLACES) break;
  }
  return places;
}

// --- a file of places, with where they are -------------------------------
//
// All 47 pins were dropped by hand, and the lists people already keep -
// Google Maps saved places, a My Maps layer, a spreadsheet - could only come
// in as pasted names, which lost where each one was. These read the files
// those come out as and keep the coordinates, so the places land on the map
// where they are rather than wherever a name lookup puts them.

const MAX_FILE_PLACES = 500;
const num = (v) => (v === "" || v === null || v === undefined ? NaN : Number(v));
const coords = (lat, lng) => {
  const a = num(lat), b = num(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0)
    ? { lat: a, lng: b } : { lat: null, lng: null };
};
const short = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** "…/@35.0116,135.7681,15z" or "…?q=35.0116,135.7681" or "…!3d35.01!4d135.76" in a maps link. */
export function coordsFromUrl(url) {
  const s = String(url || "");
  const m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s)
    || /[?&](?:q|ll|query)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/.exec(s)
    || /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s)
    || /\/search\/(-?\d+\.\d+),\+?(-?\d+\.\d+)/.exec(s);
  return m ? coords(m[1], m[2]) : { lat: null, lng: null };
}

function fromGeoJson(data) {
  const features = data?.type === "FeatureCollection" ? data.features : data?.type === "Feature" ? [data] : null;
  if (!Array.isArray(features)) return null;
  return features.map((f) => {
    const p = f?.properties || {};
    // Google's saved places: the name sits under location, the note in Comment.
    const name = p.name || p.Name || p.title || p.Title || p.location?.name || p.location?.address || "";
    const [lng, lat] = f?.geometry?.type === "Point" ? f.geometry.coordinates || [] : [];
    const at = coords(lat, lng);
    const fallback = at.lat === null ? coordsFromUrl(p.google_maps_url || p["Google Maps URL"]) : at;
    return { name, note: p.description || p.Comment || p.note || "", ...fallback };
  });
}

const unXml = (s) => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

function fromKml(text) {
  if (!/<kml[\s>]/i.test(text) && !/<Placemark[\s>]/i.test(text)) return null;
  return [...text.matchAll(/<Placemark[\s>][\s\S]*?<\/Placemark>/gi)].map(([pm]) => {
    const tag = (t) => (new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i").exec(pm) || [])[1] || "";
    // KML writes longitude first.
    const [lng, lat] = tag("coordinates").trim().split(/\s+/)[0]?.split(",") || [];
    return { name: unXml(tag("name")), note: unXml(tag("description")), ...coords(lat, lng) };
  });
}

/** One CSV line into fields, quotes and doubled quotes respected. */
function csvRow(line) {
  const out = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function fromCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = csvRow(lines[0]).map((h) => h.toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const name = col("title", "name", "place", "location");
  if (name < 0) return null;
  const lat = col("latitude", "lat"), lng = col("longitude", "lng", "lon", "long");
  const url = col("url", "google maps url", "link");
  const note = col("note", "notes", "comment", "description");
  return lines.slice(1).map((line) => {
    const r = csvRow(line);
    // A link left unquoted splits on its own commas ("@59.32,18.06,17z"): the
    // spare fields are the rest of it.
    const spare = Math.max(0, r.length - head.length);
    const link = url >= 0 ? r.slice(url, url + 1 + spare).join(",") : "";
    const at = lat >= 0 && lng >= 0 ? coords(r[lat], r[lng]) : { lat: null, lng: null };
    return { name: r[name] || "", note: note >= 0 && note < url ? r[note] || "" : note >= 0 ? r[note + spare] || "" : "", ...(at.lat === null && link ? coordsFromUrl(link) : at) };
  });
}

/**
 * A file of places - GeoJSON (Google's saved places), KML (My Maps), or CSV
 * (Google's saved lists, or any sheet with a name column) - as
 * `{ name, note, lat, lng }`, coordinates null where the file had none.
 * Null when it is none of those, so the caller can read it as a pasted list.
 */
export function parsePlaceFile(text) {
  const raw = String(text || "").replace(/^﻿/, "");
  let parsed = null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) { try { parsed = fromGeoJson(JSON.parse(trimmed)); } catch { parsed = null; } }
  if (!parsed) parsed = fromKml(raw);
  if (!parsed) parsed = fromCsv(raw);
  if (!parsed) return null;
  const seen = new Set();
  const out = [];
  for (const p of parsed) {
    const name = short(p.name, 160);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, note: short(p.note, 400), lat: p.lat, lng: p.lng, experience: "" });
    if (out.length >= MAX_FILE_PLACES) break;
  }
  return out;
}
