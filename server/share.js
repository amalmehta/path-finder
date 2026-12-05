// A trip, shown to somebody without an account, at an address nobody can guess.
//
// The address is the whole of the permission: a random token, kept on the
// trip, that opens a read-only page and nothing else. Anyone who has it can
// read the plan; anyone who does not gets the same 404 a typo gets, whether
// there was ever a trip behind it or not.
//
// What the page shows is built here and only here, from a list of what may go
// out rather than a list of what may not. A field added to a trip later is
// private until somebody adds it to this file on purpose - the taste profile,
// the learnings, the interview, other trips and the budget never reach it,
// because nothing here reads them.
//
// The facts checked on the web do go out, but not the entry and visa rules
// among them: those are written for the passport the owner said they hold,
// and a shared plan saying "for Indian passport holders" tells whoever opens
// it the owner's nationality. They are for the owner, not for a link.

import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { addDays, isDate } from "./days.js";

// 32 random bytes is 256 bits; base64url makes that 43 characters that
// survive being pasted into a chat.
const TOKEN_BYTES = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const newShareToken = () => randomBytes(TOKEN_BYTES).toString("base64url");

/** Anything that could not be a token is turned away before it is looked up. */
export const looksLikeShareToken = (token) => TOKEN_RE.test(String(token || ""));

/**
 * What the database keeps instead of the token itself, so a copy of the
 * database is not a list of working links.
 */
export const shareHash = (token) => createHash("sha256").update(String(token)).digest("hex");

/** Compared as hashes, so the time it takes says nothing about how close a guess was. */
export function sameToken(a, b) {
  if (!a || !b) return false;
  return timingSafeEqual(Buffer.from(shareHash(a), "hex"), Buffer.from(shareHash(b), "hex"));
}

/** The trip in this store that a token opens, or null. */
export function tripForToken(state, token) {
  if (!looksLikeShareToken(token)) return null;
  return (state?.trips || []).find((t) => t.share?.token && sameToken(t.share.token, token)) || null;
}

const SLOTS = ["morning", "afternoon", "evening", "meal"];
const text = (v, max = 2000) => String(v ?? "").trim().slice(0, max);
const block = (b) => (b && (b.title || b.detail) ? { title: text(b.title, 200), detail: text(b.detail) } : null);
const FACTS_MAX = 20;
const SOURCES_MAX = 5;

/** A source's address, if it is a plain https page; null for anything else. */
function httpsUrl(v) {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" && u.href.length <= 2000 ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * What was checked on the web, each claim with the pages it came from.
 *
 * Only https sources go out, since a stranger clicks them. A claim left with
 * no source after that is dropped too: shown under "Checked on the web" with
 * nothing to check it against, it would claim more than it has.
 */
const ABOUT_ENTRY = /\b(passports?|visas?|e-?visa|visa-free|entry requirements?|entry rules?|ESTA|eTA|ETIAS|immigration|citizens?|nationals?|holders?)\b/i;

/** A fact about who may enter and on what papers: the owner's business only. */
export const aboutEntry = (claim) => ABOUT_ENTRY.test(String(claim || ""));

function sharedFacts(facts) {
  const items = [];
  for (const f of facts?.items || []) {
    const claim = text(f?.claim, 400);
    if (aboutEntry(claim)) continue;
    const sources = (f?.sources || [])
      .map((src) => ({ url: httpsUrl(src?.url), title: text(src?.title, 200) }))
      .filter((src) => src.url)
      .slice(0, SOURCES_MAX);
    if (claim && sources.length) items.push({ claim, sources });
    if (items.length === FACTS_MAX) break;
  }
  return { checkedOn: items.length && isDate(facts?.checkedOn) ? facts.checkedOn : null, items };
}

/**
 * Everything the shared page may show, and nothing else.
 *
 * `notes` and `privateNotes` are the store's own maps; a note marked private
 * is left out, and so is every note on anything that is not this trip.
 */
export function sharedTrip(trip, { title, notes = {}, privateNotes = {} } = /** @type {{ title?: string, notes?: object, privateNotes?: object }} */ ({})) {
  const it = trip.itinerary || {};
  const length = Number(it.tripLength) || (it.days || []).length || 0;
  const departure = isDate(trip.departure) ? trip.departure : null;
  // The schedule's dates when there is one, since it may have reordered the
  // days; otherwise the plan laid end to end from the departure.
  const scheduled = new Map();
  // Not a stale one, though: its days point at a plan or a departure that has
  // since changed, which is why the calendar export skips it too.
  for (const row of (trip.schedule?.stale ? [] : trip.schedule?.days) || []) {
    if (row?.planDay && isDate(row.date)) scheduled.set(row.planDay, row);
  }

  const days = (it.days || []).map((d) => {
    const placed = scheduled.get(d.day);
    const date = placed?.date || (departure && d.day ? addDays(departure, d.day - 1) : null);
    const out = {
      day: Number(d.day) || null,
      date,
      start: placed?.start || null,
      theme: text(d.theme, 120),
      backup: text(d.backup),
      useBackup: Boolean(placed?.useBackup),
    };
    for (const slot of SLOTS) out[slot] = block(d[slot]);
    return out;
  });
  days.sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) : (a.day || 0) - (b.day || 0)));

  const noteFor = (id) => (notes[id] && !privateNotes[id] ? text(notes[id], 400) : null);
  const places = (it.basecamps || []).map((b, i) => ({
    name: text(b.name, 160),
    nights: Number(b.nights) || null,
    note: noteFor(`stay:${trip.id}:${i}`),
  }));

  const dates = days.map((d) => d.date).filter(Boolean).sort();
  return {
    title: text(title, 120),
    destination: text(trip.destination || it.destination, 160),
    from: dates[0] || departure,
    to: dates[dates.length - 1] || (departure && length ? addDays(departure, length - 1) : null),
    length,
    places,
    days,
    note: noteFor(`trip:${trip.id}`),
    facts: sharedFacts(trip.facts),
  };
}

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", meal: "Eat" };

function niceDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

/** The page itself: one document, no script, nothing fetched from anywhere. */
export function sharedPage(view) {
  const when = view.from
    ? `${niceDate(view.from)}${view.to && view.to !== view.from ? ` – ${niceDate(view.to)}` : ""}`
    : view.length ? `${view.length} days, dates not set` : "";
  const places = view.places.length
    ? `<section><h2>Where</h2><ul class="places">${view.places.map((p) =>
      `<li><b>${esc(p.name)}</b>${p.nights ? ` <span class="muted">· ${p.nights} night${p.nights === 1 ? "" : "s"}</span>` : ""}${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}</li>`).join("")}</ul></section>`
    : "";
  const facts = view.facts?.items.length
    ? `<section><h2>Checked on the web</h2>${view.facts.checkedOn ? `<p class="muted">Looked up on ${esc(niceDate(view.facts.checkedOn))}.</p>` : ""}<ul class="facts">${view.facts.items.map((f) =>
      `<li>${esc(f.claim)} ${f.sources.map((src, i) =>
        `<a href="${esc(src.url)}" title="${esc(src.title)}" rel="noopener noreferrer">[${i + 1}]</a>`).join(" ")}</li>`).join("")}</ul><p class="muted">Things change. Confirm visas, permits and safety with the official source before you book.</p></section>`
    : "";
  const days = view.days.map((d) => {
    const head = [`Day ${d.day ?? ""}`, d.date && niceDate(d.date), d.start && `from ${d.start}`].filter(Boolean).join(" · ");
    const slots = SLOTS.filter((s) => d[s]).map((s) =>
      `<div class="slot"><span class="label">${LABEL[s]}</span><div><b>${esc(d[s].title)}</b><p>${esc(d[s].detail)}</p></div></div>`).join("");
    const backup = d.backup
      ? `<p class="backup"><span class="label">${d.useBackup ? "Plan for the weather" : "If it falls apart"}</span> ${esc(d.backup)}</p>`
      : "";
    return `<article class="day"><h3>${esc(head)}${d.theme ? ` <span class="theme">${esc(d.theme)}</span>` : ""}</h3>${slots}${backup}</article>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(view.title)}</title>
<style>
:root { --ink: #1f2522; --ink-2: #55605a; --line: #dde3df; --bg: #fbfaf7; --accent: #5b8f7d; }
@media (prefers-color-scheme: dark) { :root { --ink: #e8ece9; --ink-2: #a6b0aa; --line: #343c38; --bg: #171b19; --accent: #8fc2ae; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
main { max-width: 720px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { font-size: 28px; line-height: 1.2; margin: 0 0 6px; }
h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: var(--ink-2); margin: 32px 0 10px; }
h3 { font-size: 17px; margin: 0 0 10px; }
.muted, .theme { color: var(--ink-2); font-weight: normal; }
.lede { color: var(--ink-2); margin: 0 0 4px; }
.note { margin: 4px 0 0; padding-left: 10px; border-left: 2px solid var(--accent); color: var(--ink-2); }
ul.places { list-style: none; padding: 0; margin: 0; }
ul.places li { padding: 8px 0; border-bottom: 1px solid var(--line); }
ul.facts { padding-left: 18px; margin: 0 0 8px; }
ul.facts li { margin-bottom: 6px; }
a { color: var(--accent); }
.day { padding: 18px 0; border-bottom: 1px solid var(--line); }
.slot { display: grid; grid-template-columns: 92px 1fr; gap: 12px; margin: 8px 0; }
.slot p, .backup { margin: 2px 0 0; }
.label { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); }
@media (max-width: 520px) { .slot { grid-template-columns: 1fr; gap: 0; } }
footer { margin-top: 40px; font-size: 13px; color: var(--ink-2); }
</style>
</head>
<body>
<main>
<h1>${esc(view.title)}</h1>
${view.destination && view.destination !== view.title ? `<p class="lede">${esc(view.destination)}</p>` : ""}
${when ? `<p class="lede">${esc(when)}</p>` : ""}
${view.note ? `<p class="note">${esc(view.note)}</p>` : ""}
${places}
${view.days.length ? `<section><h2>Day by day</h2>${days}</section>` : ""}
${facts}
<footer>A read-only copy of a plan made in Path Finder. It stops working when its owner turns the link off.</footer>
</main>
</body>
</html>`;
}
