// The downloadable itinerary: one self-contained document, printed light because
// that is how documents get read and printed. Photos arrive already resolved by
// the caller - as data URIs for the standalone download, as app URLs for the
// print preview - so this file never touches the disk or the network.

import { classifyBooking } from "./bookings.js";
import { dayNotes } from "../public/lib.js";

const esc = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Budget fields arrive as whole sentences that already carry their own units
// ("per day, excluding flights", "all in per person"). Nothing may be appended
// to them; this only ensures one full stop so two can sit side by side.
const stop = (text) => {
  const t = String(text || "").trim();
  return !t || /[.!?]$/.test(t) ? t : `${t}.`;
};

const SLOTS = [
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
  ["meal", "Eat"],
];

/**
 * The facts checked on the web, keeping only sources on https pages: this
 * is the copy that gets emailed on, and a link in it is clicked by whoever
 * it reaches. A claim whose every source went is dropped with them.
 */
function checkedFacts(trip) {
  const https = (url) => {
    try { const u = new URL(String(url)); return u.protocol === "https:" ? u.href : null; } catch { return null; }
  };
  return (trip.facts?.items || [])
    .map((f) => ({
      claim: String(f?.claim || "").trim(),
      sources: (f?.sources || []).map((src) => ({ url: https(src?.url), title: String(src?.title || "").trim() })).filter((src) => src.url),
    }))
    .filter((f) => f.claim && f.sources.length);
}

const CONFIRM = "Things change. Confirm visas, permits and safety with the official source before you book.";

// The schedule table keeps one line per slot; the full text lives further down.
function shortly(text, max = 120) {
  const clean = String(text || "").trim();
  const sentence = clean.split(/(?<=[.!?])\s/)[0] || clean;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

export function exportSlug(trip) {
  const name = trip.title || trip.itinerary?.title || trip.destination || "itinerary";
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "itinerary";
}

const DOC_CSS = `
  :root {
    --paper: #fbf9f6; --ink: #1b1d21; --ink-2: #4a4f57; --ink-3: #82888f;
    --line: #e2ddd4; --line-2: #cfc8bb; --accent: #b07c33; --tint: #f3efe8;
    --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
    --sans: ui-sans-serif, -apple-system, "Segoe UI", Inter, system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font-family: var(--sans); font-size: 14px; line-height: 1.6; -webkit-font-smoothing: antialiased; }
  .sheet { max-width: 820px; margin: 0 auto; padding: 0 44px 64px; }
  h1, h2, h3 { font-family: var(--serif); font-weight: 500; }
  h1 { font-size: 40px; line-height: 1.1; margin: 0 0 10px; }
  h2 { font-size: 24px; margin: 44px 0 14px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
  h3 { font-size: 17px; margin: 0 0 4px; }
  p { margin: 0 0 12px; }
  a { color: var(--accent); }
  .lede { font-size: 17px; color: var(--ink-2); margin-bottom: 22px; }

  .cover { position: relative; margin-bottom: 26px; }
  .cover img { display: block; width: 100%; height: 340px; object-fit: cover; border-radius: 0 0 18px 18px; }
  .cover .credit { font-size: 10px; color: var(--ink-3); padding: 6px 4px 0; text-align: right; }
  .masthead { padding-top: 40px; }
  .eyebrow { font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: var(--accent); font-weight: 700; margin-bottom: 12px; }

  .facts { display: flex; flex-wrap: wrap; gap: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; margin: 0 0 26px; }
  .facts div { flex: 1 1 140px; padding: 12px 16px; border-right: 1px solid var(--line); }
  .facts div:last-child { border-right: none; }
  .facts b { display: block; font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 3px; }

  .premise { font-family: var(--serif); font-size: 19px; line-height: 1.5; color: var(--ink); border-left: 3px solid var(--accent); padding: 4px 0 4px 18px; margin: 0 0 26px; }
  .note { background: var(--tint); border-radius: 12px; padding: 16px 20px; margin: 0 0 24px; }
  .note h3 { margin-bottom: 8px; }
  .note ul, .plain { margin: 0; padding-left: 18px; }
  .note li, .plain li { margin-bottom: 5px; color: var(--ink-2); }

  figure { margin: 0; }
  .map { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; margin: 0 0 10px; background: #eef1f3; }
  .map svg { display: block; width: 100%; height: auto; }

  table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
  .schedule { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .schedule th, .schedule td { text-align: left; vertical-align: top; padding: 11px 13px; border-bottom: 1px solid var(--line); }
  .schedule thead th { background: var(--tint); font-family: var(--sans); font-size: 9.5px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ink-3); font-weight: 700; }
  .schedule tbody tr:last-child th, .schedule tbody tr:last-child td { border-bottom: none; }
  .schedule tbody th { white-space: nowrap; border-right: 1px solid var(--line); background: #fdfcfa; }
  .schedule tbody th b { display: block; font-family: var(--serif); font-size: 15px; font-weight: 500; }
  .schedule tbody th span { color: var(--ink-3); font-size: 10.5px; }
  .schedule td b { display: block; margin-bottom: 2px; }
  .schedule td span { color: var(--ink-2); }

  .day { border: 1px solid var(--line); border-radius: 14px; padding: 18px 22px; margin: 0 0 16px; background: #fff; }
  .day-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 10px; }
  .day-n { font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  .day-theme { font-family: var(--serif); font-size: 19px; }
  .my-note { white-space: pre-wrap; border-left: 2px solid var(--accent); padding: 4px 0 4px 12px; margin: 6px 0 10px; font-style: italic; }
  .slot { display: grid; grid-template-columns: 90px 1fr; gap: 14px; padding: 11px 0; border-top: 1px dashed var(--line); }
  .slot > b { font-size: 9.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-3); padding-top: 3px; }
  .slot-title { font-weight: 600; }
  .slot-detail { color: var(--ink-2); }
  .slot-why { color: var(--ink-3); font-style: italic; margin-top: 4px; }

  .stay { display: flex; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
  .stay img { width: 132px; height: 96px; object-fit: cover; border-radius: 10px; border: 1px solid var(--line); flex: none; }
  .stay .body { flex: 1; }
  .stay .body b { color: var(--accent); }

  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 28px; }
  .permit { font-size: 8px; letter-spacing: 0.1em; text-transform: uppercase; color: #8a5a1e; border: 1px solid #d9bc8a; padding: 0 4px; border-radius: 3px; margin-right: 5px; }
  .rows td { border-bottom: 1px solid var(--line); padding: 9px 0; vertical-align: top; }
  .rows td:first-child { font-weight: 600; padding-right: 14px; white-space: nowrap; }
  .rows tr:last-child td { border-bottom: none; }

  .checked { margin: 0; padding-left: 18px; }
  .checked li { margin-bottom: 6px; color: var(--ink-2); }
  .checked a { font-size: 11px; text-decoration: none; }

  .credits { margin-top: 44px; padding-top: 14px; border-top: 1px solid var(--line); font-size: 11px; color: var(--ink-3); }
  .credits a { color: var(--ink-3); }

  @media print {
    body { background: #fff; }
    .sheet { max-width: none; padding: 0 0 12pt; }
    .cover img { height: 240pt; border-radius: 0; }
    h2 { break-after: avoid; }
    .day, .stay, .note, .schedule tr { break-inside: avoid; }
    thead { display: table-header-group; }
    a { text-decoration: none; }
  }
  @page { margin: 14mm; }
`;

/**
 * The schedule, as a lookup from a planned day to the date it landed on.
 *
 * The export is the thing somebody actually prints or sends, and it has been
 * saying "Day 1" with no dates on it even after the trip was put onto real
 * ones. A plan on paper with no dates is a plan you have to hold the dates
 * for in your head.
 *
 * Empty when there is no schedule, or when there is one built against an
 * older version of the plan - a wrong date on a printed page is worse than no
 * date, because nothing on the page says it might be wrong.
 */
function datedDays(trip) {
  const s = trip.schedule;
  if (!s?.days?.length || s.stale) return new Map();
  return new Map(s.days.filter((d) => d.planDay).map((d) => [d.planDay, d]));
}

/** "Mon 22 Sep", read in UTC because a plain date has no zone to read it in. */
function dayLabel(date) {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ` +
    `${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

/** What the weather and light added up to, in one line for the page. */
function conditionsLine(on, basis, years) {
  const bits = [];
  const w = on?.weather;
  if (w && w.high !== null && w.high !== undefined) {
    bits.push(`${w.summary}, ${Math.round(w.low)}\u2013${Math.round(w.high)}\u00b0C`);
    if (w.rainChance !== null && w.rainChance !== undefined) {
      bits.push(basis === "forecast" ? `${w.rainChance}% rain` : `wet in ${w.rainChance}% of ${years} years`);
    }
  }
  const l = on?.light;
  if (l) bits.push(l.polar ? l.polar : `light ${l.firstLight}\u2013${l.lastLight}`);
  return bits.join(" \u00b7 ");
}

export function itineraryDocument(trip, { photos = [], map = "", notes = false } = {}) {
  const it = trip.itinerary;
  // Their own notes, only when asked for: a copy for themselves.
  const mine = notes ? dayNotes(trip.myNotes, it.days) : null;
  const noteHtml = (text) => (text ? `<div class="my-note">${esc(text)}</div>` : "");
  const hero = photos.find((p) => p.role === "hero");
  const stays = new Map(photos.filter((p) => p.role === "stay").map((p) => [p.subject, p]));

  const section = (title, body) => (body ? `<h2>${esc(title)}</h2>${body}` : "");
  const list = (items) => (items || []).map((x) => `<li>${esc(x)}</li>`).join("");
  const facts = checkedFacts(trip);

  const dated = datedDays(trip);
  const sched = dated.size ? trip.schedule : null;

  // Dates first when there are dates, because that is what somebody reads the
  // page for once the trip is real.
  const dayHead = (d) => {
    const on = dated.get(d.day);
    return on
      ? `<b>${esc(dayLabel(on.date))}</b><span>${esc(d.theme)}</span>`
      : `<b>Day ${esc(d.day)}</b><span>${esc(d.theme)}</span>`;
  };

  const ordered = dated.size
    ? [...dated.values()].map((on) => (it.days || []).find((d) => d.day === on.planDay)).filter(Boolean)
    : it.days || [];

  const scheduleRows = ordered
    .map(
      (d) => `<tr><th scope="row">${dayHead(d)}</th>` +
        SLOTS.map(([key]) => {
          const slot = d[key];
          return `<td>${slot ? `<b>${esc(slot.title)}</b><span>${esc(shortly(slot.detail))}</span>` : "—"}</td>`;
        }).join("") +
        `</tr>`
    )
    .join("");

  const days = ordered
    .map((d) => {
      const on = dated.get(d.day);
      const slots = SLOTS.map(([key, label]) => {
        const slot = d[key];
        if (!slot) return "";
        return `<div class="slot"><b>${esc(label)}</b><div><div class="slot-title">${esc(slot.title)}</div><div class="slot-detail">${esc(slot.detail)}</div></div></div>`;
      }).join("");
      const backup = d.backup
        ? `<div class="slot"><b>If it rains</b><div class="slot-detail">${esc(d.backup)}</div></div>`
        : "";
      const spend = d.budgetNote ? `<div class="slot"><b>Spend</b><div class="slot-detail">${esc(d.budgetNote)}</div></div>` : "";

      // What the date brought with it: the conditions, the start time, and the
      // reason this day landed here rather than somewhere else in the week.
      const conditions = on ? conditionsLine(on, sched.basis, sched.years) : "";
      const when = on
        ? `<div class="slot"><b>On the day</b><div><div class="slot-detail">${
            [on.start ? `Start around ${esc(on.start)}.` : "", esc(on.why || ""), conditions ? esc(conditions) : ""]
              .filter(Boolean).join(" ")
          }</div></div></div>`
        : "";
      const swapped = on?.useBackup && d.backup
        ? `<div class="slot"><b>Switched</b><div class="slot-detail">The weather makes the backup the better plan here.</div></div>`
        : "";

      const label = on ? dayLabel(on.date) : `Day ${d.day}`;
      return `<div class="day"><div class="day-head"><span class="day-n">${esc(label)}</span><span class="day-theme">${esc(d.theme)}</span></div>${noteHtml(mine?.byDay.get(d.day))}${when}${swapped}${slots}${backup}${spend}</div>`;
    })
    .join("");

  const basecamps = (it.basecamps || [])
    .map((b) => {
      const photo = stays.get(b.name);
      return `<div class="stay">${photo ? `<img src="${esc(photo.src)}" alt="${esc(b.name)}">` : ""}<div class="body"><b>${esc(b.name)} — ${esc(b.nights)} night${b.nights === 1 ? "" : "s"}</b><div>${esc(b.whyHere)}</div><div class="slot-detail">${esc(b.lodgingStyle)}</div></div></div>`;
    })
    .join("");

  const bookNow = (it.bookNow || []).length
    ? `<table class="rows">${it.bookNow
        .map((b) => {
          // A printed plan is the copy you carry, so the one item with no
          // substitute should be visible on it without reading the note.
          const tag = classifyBooking(b) === "permit" ? `<b class="permit">permit</b> ` : "";
          return `<tr><td>${tag}${esc(b.item)}</td><td>${esc(b.whenToBook)} — ${esc(b.note)}</td></tr>`;
        })
        .join("")}</table>`
    : "";

  const budget = it.budget
    ? `<p class="lede" style="margin-bottom:12px">${esc(stop(it.budget.perDay))} ${esc(stop(it.budget.total))}</p>` +
      `<table class="rows">${(it.budget.breakdown || []).map((b) => `<tr><td colspan="2">${esc(b)}</td></tr>`).join("")}</table>`
    : "";

  const callbacks = (it.tasteCallbacks || []).length
    ? `<table class="rows">${it.tasteCallbacks.map((c) => `<tr><td colspan="2">${esc(c)}</td></tr>`).join("")}</table>`
    : "";

  const credits = photos.length
    ? `<div class="credits">Photographs from Wikimedia Commons: ${photos
        .map((p) => `${esc(p.subject)} — ${esc([p.credit, p.license].filter(Boolean).join(", ") || "see source")}${p.sourceUrl ? ` (<a href="${esc(p.sourceUrl)}">source</a>)` : ""}`)
        .join("; ")}. Map drawn from Natural Earth. Planned with Path Finder.</div>`
    : `<div class="credits">Map drawn from Natural Earth. Planned with Path Finder.</div>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(trip.title || it.title)}</title>
<style>${DOC_CSS}</style>
</head><body>
${hero ? `<figure class="cover"><img src="${esc(hero.src)}" alt="${esc(hero.subject)}"><div class="credit">${esc(hero.subject)} — ${esc([hero.credit, hero.license].filter(Boolean).join(", "))}</div></figure>` : ""}
<div class="sheet">
  <div class="${hero ? "" : "masthead"}">
    <div class="eyebrow">${esc(it.destination)} · ${esc(it.season)}</div>
    <h1>${esc(trip.title || it.title)}</h1>
    <p class="lede">${esc(it.headline)}</p>
  </div>

  <div class="facts">
    <div><b>Where</b>${esc(it.destination)}</div>
    <div><b>Length</b>${esc(it.tripLength)} days</div>
    <div><b>When</b>${esc(it.season)}</div>
    <div><b>Budget</b>${esc(it.budget?.band || "—")} · ${esc(it.budget?.perDay || "—")}</div>
  </div>

  <div class="premise">${esc(it.premise)}</div>${mine && trip.myNotes?.plan ? `<h2>Your notes</h2>${noteHtml(trip.myNotes.plan)}` : ""}

  ${it.brief?.mustGetRight ? `<div class="note"><h3>What this plan has to get right</h3><p style="color:var(--ink-2);margin:0">${esc(it.brief.mustGetRight)}</p>${(it.brief.tensions || []).length ? `<ul style="margin-top:8px">${list(it.brief.tensions)}</ul>` : ""}</div>` : ""}

  ${(it.assumptions || []).length ? `<div class="note"><h3>What was decided for you</h3><p style="color:var(--ink-2);margin-bottom:8px">You didn't say these, so they were chosen to fit what you did say.</p><ul>${list(it.assumptions)}</ul></div>` : ""}

  ${map ? `${section("The shape of it", `<figure class="map">${map}</figure>`)}` : ""}
  ${section("Schedule", `<table class="schedule"><thead><tr><th>Day</th>${SLOTS.map(([, label]) => `<th>${esc(label)}</th>`).join("")}</tr></thead><tbody>${scheduleRows}</tbody></table>`)}
  ${section("Where you sleep", basecamps)}
  ${section("Day by day", days)}
  ${section("Book ahead", bookNow)}
  ${section("Money", budget)}
  ${(it.packing || []).length || it.pacingNote ? `<h2>Before you go</h2><div class="cols">${(it.packing || []).length ? `<div><h3>Bring</h3><ul class="plain">${list(it.packing)}</ul></div>` : ""}${it.pacingNote ? `<div><h3>Pace</h3><p style="color:var(--ink-2)">${esc(it.pacingNote)}</p></div>` : ""}</div>` : ""}
  ${facts.length ? `<h2>Checked on the web</h2>${trip.facts.checkedOn ? `<p style="color:var(--ink-3)">Looked up on ${esc(trip.facts.checkedOn)}.</p>` : ""}<ul class="checked">${facts.map((f) =>
    `<li>${esc(f.claim)} ${f.sources.map((src, i) => `<a href="${esc(src.url)}" title="${esc(src.title)}">[${i + 1}]</a>`).join(" ")}</li>`).join("")}</ul><p style="color:var(--ink-3);margin-top:10px">${CONFIRM}</p>` : ""}
  ${it.oneStretch ? `<div class="note" style="margin-top:24px"><h3>The one uncomfortable thing</h3><p style="color:var(--ink-2);margin:0">${esc(it.oneStretch)}</p></div>` : ""}
  ${section("Where your taste shows up", callbacks)}
  ${trip.description ? section("What you asked for", `<p style="color:var(--ink-2)">${esc(trip.description)}</p>`) : ""}
  ${credits}
</div>
</body></html>`;
}

export function itineraryMarkdown(trip, { notes = false } = {}) {
  const it = trip.itinerary;
  const mine = notes ? dayNotes(trip.myNotes, it.days) : null;
  const cell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const out = [];
  const dated = datedDays(trip);
  const label = (d) => (dated.has(d.day) ? dayLabel(dated.get(d.day).date) : `Day ${d.day}`);
  const order = dated.size
    ? [...dated.values()].map((on) => (it.days || []).find((d) => d.day === on.planDay)).filter(Boolean)
    : it.days || [];

  // Their own name for it, if they gave it one; the plan's otherwise.
  out.push(`# ${trip.title || it.title}`, "", `_${it.headline}_`, "");
  out.push(`**Where:** ${it.destination}  `, `**Length:** ${it.tripLength} days  `, `**When:** ${it.season}  `);
  if (dated.size) out.push(`**Dates:** ${trip.schedule.days[0].date} to ${trip.schedule.days.at(-1).date}  `);
  if (it.budget) out.push(`**Budget:** ${it.budget.band} · ${it.budget.perDay} · ${it.budget.total}  `);
  out.push("", `> ${it.premise}`, "");
  if (mine && trip.myNotes?.plan) out.push("## Your notes", "", trip.myNotes.plan, "");

  if (it.brief?.mustGetRight) {
    out.push("## What this plan has to get right", "", it.brief.mustGetRight, "");
    if ((it.brief.tensions || []).length) out.push(...it.brief.tensions.map((x) => `- ${x}`), "");
  }

  if ((it.assumptions || []).length) {
    out.push("## What was decided for you", "");
    out.push(...it.assumptions.map((a) => `- ${a}`), "");
  }

  out.push("## Schedule", "");
  out.push(`| ${dated.size ? "Date" : "Day"} | ${SLOTS.map(([, l]) => l).join(" | ")} |`);
  out.push(`| --- | ${SLOTS.map(() => "---").join(" | ")} |`);
  for (const d of order) {
    const cells = SLOTS.map(([key]) => (d[key] ? `**${cell(d[key].title)}** — ${cell(shortly(d[key].detail))}` : "—"));
    out.push(`| **${label(d)}** — ${cell(d.theme)} | ${cells.join(" | ")} |`);
  }
  out.push("");

  if ((it.basecamps || []).length) {
    out.push("## Where you sleep", "");
    for (const b of it.basecamps) out.push(`- **${b.name}** — ${b.nights} night${b.nights === 1 ? "" : "s"}. ${b.whyHere} ${b.lodgingStyle}`);
    out.push("");
  }

  out.push("## Day by day", "");
  for (const d of order) {
    out.push(`### ${label(d)} — ${d.theme}`, "");
    if (mine?.byDay.get(d.day)) out.push(`_Your note:_ ${mine.byDay.get(d.day)}`, "");
    const on = dated.get(d.day);
    if (on) {
      const line = [on.start ? `Start around ${on.start}.` : "", on.why,
        conditionsLine(on, trip.schedule.basis, trip.schedule.years)].filter(Boolean).join(" ");
      if (line) out.push(`_${line}_`, "");
    }
    for (const [key, label] of SLOTS) {
      const slot = d[key];
      if (slot) out.push(`**${label} · ${slot.title}.** ${slot.detail}`, "");
    }
    if (d.budgetNote) out.push(`_Spend: ${d.budgetNote}_`, "");
  }

  if ((it.bookNow || []).length) {
    out.push("## Book ahead", "");
    for (const b of it.bookNow) {
      const tag = classifyBooking(b) === "permit" ? "PERMIT — " : "";
      out.push(`- ${tag}**${b.item}** (${b.whenToBook}) — ${b.note}`);
    }
    out.push("");
  }

  if (it.budget && (it.budget.breakdown || []).length) {
    // Each line of the breakdown is one sentence, so a list - the table header
    // this used to start with had nothing under it.
    out.push("## Money", "");
    for (const b of it.budget.breakdown) out.push(`- ${cell(b)}`);
    out.push("");
  }

  if ((it.packing || []).length) out.push("## Bring", "", ...it.packing.map((x) => `- ${x}`), "");
  const facts = checkedFacts(trip);
  if (facts.length) {
    // A bracket in a title or a parenthesis in an address would end the link early.
    const link = (src) => `[${(src.title || new URL(src.url).hostname).replace(/[[\]]/g, "")}](${src.url.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
    out.push("## Checked on the web", "");
    if (trip.facts.checkedOn) out.push(`_Looked up on ${trip.facts.checkedOn}._`, "");
    for (const f of facts) out.push(`- ${f.claim} ${f.sources.map(link).join(" ")}`);
    out.push("", `_${CONFIRM}_`, "");
  }
  if (it.pacingNote) out.push("## Pace", "", it.pacingNote, "");
  if (it.oneStretch) out.push("## The one uncomfortable thing", "", it.oneStretch, "");
  if ((it.tasteCallbacks || []).length) {
    out.push("## Where your taste shows up", "");
    for (const c of it.tasteCallbacks) out.push(`- ${c}`);
    out.push("");
  }
  if (trip.description) out.push("## What you asked for", "", trip.description, "");
  if ((trip.photos || []).length) {
    out.push("---", "", "Photographs from Wikimedia Commons: " + trip.photos.map((p) => `${p.subject} (${[p.credit, p.license].filter(Boolean).join(", ") || "see source"})`).join("; ") + ".", "");
  }
  out.push("Planned with Path Finder.");
  return out.join("\n");
}

const RESUME_CSS = `
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; margin: 0 0 28px; }
  .stats div { padding: 14px 16px; border-right: 1px solid var(--line); }
  .stats div:last-child { border-right: none; }
  .stats b { display: block; font-family: var(--serif); font-size: 26px; line-height: 1.1; }
  .stats span { font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-3); }
  .entry { margin: 0 0 16px; }
  .entry b { display: block; }
  .entry span { color: var(--ink-2); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 28px; }
  .strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0 0 8px; }
  .strip figure { margin: 0; }
  .strip img { width: 100%; height: 120px; object-fit: cover; border-radius: 10px; border: 1px solid var(--line); }
  .strip figcaption { font-size: 10px; color: var(--ink-3); padding-top: 4px; }
  @media print { .entry, .strip figure { break-inside: avoid; } }
`;

export function resumeDocument(resume, { photos = [], taken = [], profile = null } = {}) {
  const s = resume.stats || {};
  const hero = photos.find((p) => p.role === "hero");
  const rest = photos.filter((p) => p !== hero);

  const stat = (value, label) => (value ? `<div><b>${esc(value)}</b><span>${esc(label)}</span></div>` : "");
  const entries = (items, title, body) =>
    (items || []).length
      ? `<h2>${esc(title)}</h2>${items.map((i) => `<div class="entry"><b>${esc(i[body[0]])}</b><span>${esc(i[body[1]])}</span></div>`).join("")}`
      : "";

  const history = taken.length
    ? `<h2>Where you've been</h2><table class="rows">${taken
        .map((t) => {
          const facts = [t.when, t.days && `${t.days} days`, t.with].filter(Boolean).join(" · ");
          const note = [t.rating ? `${t.rating}/5` : "", t.loved].filter(Boolean).join(" — ");
          return `<tr><td>${esc(t.destination)}</td><td><b>${esc(facts)}</b>${note ? `<br>${esc(note)}` : ""}</td></tr>`;
        })
        .join("")}</table>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Travel résumé</title>
<style>${DOC_CSS}${RESUME_CSS}</style>
</head><body>
${hero ? `<figure class="cover"><img src="${esc(hero.src)}" alt="${esc(hero.subject)}"><div class="credit">${esc(hero.subject)} — ${esc([hero.credit, hero.license].filter(Boolean).join(", "))}</div></figure>` : ""}
<div class="sheet">
  <div class="${hero ? "" : "masthead"}">
    <div class="eyebrow">Travel résumé${profile?.travelerType ? ` · ${esc(profile.travelerType)}` : ""}</div>
    <h1>${esc(resume.headline)}</h1>
    <p class="lede">${esc(resume.summary)}</p>
  </div>

  <div class="stats">
    ${stat(s.trips, "trips")}${stat(s.places, "places")}${stat(s.days, "days away")}
    ${stat(s.years ? `${s.years.from}–${s.years.to}` : "", "years")}${stat(s.averageRating ? `${s.averageRating}/5` : "", "average")}
    ${stat(s.wouldReturn, "would repeat")}
  </div>

  ${rest.length ? `<div class="strip">${rest.map((p) => `<figure><img src="${esc(p.src)}" alt="${esc(p.subject)}"><figcaption>${esc(p.subject)} — ${esc([p.credit, p.license].filter(Boolean).join(", "))}</figcaption></figure>`).join("")}</div>` : ""}

  ${entries(resume.strengths, "What you're good at", ["title", "evidence"])}
  ${entries(resume.patterns, "Patterns in the record", ["pattern", "evidence"])}
  ${resume.signatureTrip?.destination ? `<h2>Signature trip</h2><div class="entry"><b>${esc(resume.signatureTrip.destination)}</b><span>${esc(resume.signatureTrip.why)}</span></div>` : ""}
  ${entries(resume.growthEdges, "Edges you haven't pushed", ["title", "why"])}
  ${entries(resume.nextMoves, "What follows from this", ["destination", "why"])}
  ${history}

  <div class="credits">${photos.length ? `Photographs from Wikimedia Commons: ${photos.map((p) => `${esc(p.subject)} — ${esc([p.credit, p.license].filter(Boolean).join(", ") || "see source")}`).join("; ")}. ` : ""}Counted and written by Path Finder${resume.at ? ` on ${esc(resume.at.slice(0, 10))}` : ""}.</div>
</div>
</body></html>`;
}

// --- A brief on a suggested place --------------------------------------------
//
// A feature, not a timetable: the photograph first, the trip in a line, why it
// suits you and why it might not, a spread of pictures, the trip as moments,
// then the plain facts a decision needs. Laid out for an A4 page, since its
// main use is a PDF.

const BRIEF_CSS = `
  .brief-cover img { display: block; width: 100%; height: 440px; object-fit: cover; }
  .brief-cover .credit { font-size: 10px; color: var(--ink-3); padding: 6px 44px 0; text-align: right; }
  .brief-head { padding-top: 30px; }
  .brief-head h1 { font-size: 46px; letter-spacing: -0.01em; }
  .brief-head .lede { font-size: 18px; max-width: 34em; }
  .glance { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); border-top: 1px solid var(--line-2); border-bottom: 1px solid var(--line); margin: 6px 0 34px; }
  .glance div { padding: 12px 16px 12px 0; }
  .glance b { display: block; font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 3px; }
  .pull { font-family: var(--serif); font-style: italic; font-size: 30px; line-height: 1.3; text-align: center; color: var(--ink); max-width: 22em; margin: 0 auto 34px; padding: 0 12px; text-wrap: balance; }
  .pull::before, .pull::after { content: ""; display: block; width: 48px; height: 1px; background: var(--accent); margin: 0 auto 18px; }
  .pull::after { margin: 18px auto 0; }
  .why { display: grid; grid-template-columns: 1.5fr 1fr; gap: 28px; margin-bottom: 34px; }
  .why h3 { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-family: var(--sans); font-weight: 700; color: var(--accent); margin-bottom: 8px; }
  .why .against h3 { color: var(--ink-3); }
  .why p { font-size: 15px; }
  .why .against p { color: var(--ink-2); }
  .spread { display: grid; grid-template-columns: 1.6fr 1fr; grid-template-rows: 190px 190px; gap: 8px; margin: 0 0 34px; }
  .spread figure:first-child { grid-row: span 2; }
  .spread.two { grid-template-columns: 1fr 1fr; grid-template-rows: 260px; }
  .spread.two figure:first-child { grid-row: auto; }
  .spread.one { grid-template-columns: 1fr; grid-template-rows: 320px; }
  .spread figure { position: relative; overflow: hidden; border-radius: 6px; }
  .spread img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .spread figcaption, .moment figcaption { font-size: 10px; color: var(--ink-3); padding-top: 4px; }
  .moment { display: grid; grid-template-columns: 1fr 1fr; gap: 26px; align-items: center; margin: 0 0 26px; }
  .moment.flip figure { order: 2; }
  .moment.solo { grid-template-columns: 1fr; }
  .moment img { width: 100%; height: 210px; object-fit: cover; border-radius: 6px; display: block; }
  .moment .n { font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  .moment h3 { font-size: 22px; margin: 4px 0 8px; }
  .moment p { color: var(--ink-2); font-size: 14.5px; margin: 0; }
  .plain-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 20px 32px; margin: 0 0 10px; }
  .plain-facts h3 { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-family: var(--sans); font-weight: 700; color: var(--ink-3); margin-bottom: 6px; }
  .plain-facts p { color: var(--ink-2); margin: 0; }
  .catch { font-family: var(--serif); font-size: 18px; line-height: 1.5; border-left: 3px solid var(--accent); padding: 4px 0 4px 18px; margin: 30px 0 0; }
  .catch b { display: block; font-family: var(--sans); font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent); margin-bottom: 4px; }
  .offline-note { background: var(--tint); border-radius: 10px; padding: 12px 16px; color: var(--ink-2); font-size: 13px; margin: 0 0 26px; }
  @media print {
    .brief-cover img { height: 300pt; }
    .brief-cover .credit { padding: 4pt 0 0; }
    .spread, .moment, .why, .plain-facts, .pull, .catch, .map { break-inside: avoid; }
    .moment img { height: 150pt; }
    .spread { grid-template-rows: 130pt 130pt; }
    .spread.two { grid-template-rows: 180pt; }
    .spread.one { grid-template-rows: 220pt; }
  }
`;

const credit = (p) => [p.credit, p.license].filter(Boolean).join(", ") || "see source";

/**
 * The brief on a kept card, as one page to read or print.
 *
 * `photos` arrive resolved, each with a `role`: "cover", "spread", or
 * "moment" with the moment's index. Anything the brief does not say is left
 * out rather than shown empty, so a brief written offline from the card alone
 * is shorter, not full of gaps.
 */
export function placeBriefDocument(card, { photos = [], map = "" } = {}) {
  const b = card.placeBrief || {};
  const cover = photos.find((p) => p.role === "cover");
  const spread = photos.filter((p) => p.role === "spread").slice(0, 3);
  const momentPhoto = new Map(photos.filter((p) => p.role === "moment").map((p) => [p.moment, p]));
  const facts = checkedFacts({ facts: b.facts });
  const where = [card.region, card.country].filter((x, i, all) => x && all.indexOf(x) === i).join(" · ");
  const title = b.title || card.name;

  const glance = [
    ["Where", card.name],
    ["When", (card.bestMonths || []).join(", ")],
    ["How long", card.idealLength],
    ["Budget", { shoestring: "Shoestring", moderate: "Moderate", splurge: "Splurge" }[card.budgetBand] || card.budgetBand],
  ].filter(([, v]) => v);

  const figure = (p, cls = "") =>
    `<figure class="${cls}"><img src="${esc(p.src)}" alt="${esc(p.caption || p.subject)}"></figure>`;
  const spreadHtml = spread.length
    // No captions here: these come from the article, and their file names
    // ("Dreierprofil" under a row of puffins) say less than the picture does.
    // Each one is still credited at the foot of the page.
    ? `<div class="spread ${["", "one", "two", ""][spread.length]}">${spread.map((p) => figure(p)).join("")}</div>`
    : "";

  let shown = 0;
  const moments = (b.moments || [])
    .filter((m) => m?.title || m?.text)
    .map((m, i) => {
      const p = momentPhoto.get(i);
      const cls = p ? (shown++ % 2 ? "moment flip" : "moment") : "moment solo";
      const body = `<div><div class="n">${String(i + 1).padStart(2, "0")}</div><h3>${esc(m.title)}</h3><p>${esc(m.text)}</p></div>`;
      return `<div class="${cls}">${p ? `<figure><img src="${esc(p.src)}" alt="${esc(p.caption || p.subject)}"><figcaption>${esc(p.caption || p.subject)}</figcaption></figure>` : ""}${body}</div>`;
    })
    .join("");

  const plain = [
    ["When to go", b.when],
    ["How long", b.howLong],
    ["What it costs", b.cost],
    ["Getting there", b.gettingThere],
  ].filter(([, v]) => v);

  const know = (b.knowBefore || []).filter(Boolean);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${DOC_CSS}${BRIEF_CSS}</style>
</head><body>
${cover ? `<figure class="brief-cover"><img src="${esc(cover.src)}" alt="${esc(cover.caption || cover.subject)}"><div class="credit">${esc(cover.caption || cover.subject)} — ${esc(credit(cover))}</div></figure>` : ""}
<div class="sheet">
  <div class="brief-head ${cover ? "" : "masthead"}">
    <div class="eyebrow">${esc(where || card.name)}</div>
    <h1>${esc(title)}</h1>
    ${b.dek || card.oneLiner ? `<p class="lede">${esc(b.dek || card.oneLiner)}</p>` : ""}
  </div>

  ${glance.length ? `<div class="glance">${glance.map(([k, v]) => `<div><b>${esc(k)}</b>${esc(v)}</div>`).join("")}</div>` : ""}

  ${b.offline ? `<div class="offline-note">Written offline from the suggestion alone. Nothing here was checked on the web, and the costs and timings a full brief carries are missing. Add an API key and write it again for the real thing.</div>` : ""}

  ${b.pullQuote ? `<p class="pull">${esc(b.pullQuote)}</p>` : ""}

  ${b.whyYou || b.wrongIf ? `<div class="why">${b.whyYou ? `<div><h3>Why you</h3><p>${esc(b.whyYou)}</p></div>` : ""}${b.wrongIf ? `<div class="against"><h3>Wrong for you if</h3><p>${esc(b.wrongIf)}</p></div>` : ""}</div>` : ""}

  ${spreadHtml}

  ${moments ? `<h2>What it would be like</h2>${moments}` : ""}

  ${plain.length ? `<h2>The plain facts</h2><div class="plain-facts">${plain.map(([k, v]) => `<div><h3>${esc(k)}</h3><p>${esc(v)}</p></div>`).join("")}</div>` : ""}

  ${map ? `<figure class="map" style="margin-top:22px">${map}</figure>` : ""}

  ${know.length || facts.length ? `<h2>Know before you decide</h2>` : ""}
  ${know.length ? `<ul class="plain">${know.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
  ${facts.length ? `<h3 style="margin-top:18px">Checked on the web${b.facts?.checkedOn ? ` on ${esc(b.facts.checkedOn)}` : ""}</h3><ul class="checked">${facts.map((f) =>
    `<li>${esc(f.claim)} ${f.sources.map((src, i) => `<a href="${esc(src.url)}" title="${esc(src.title)}">[${i + 1}]</a>`).join(" ")}</li>`).join("")}</ul><p style="color:var(--ink-3);margin-top:10px">${CONFIRM}</p>` : ""}

  ${b.theCatch ? `<div class="catch"><b>The catch</b>${esc(b.theCatch)}</div>` : ""}

  <div class="credits">${photos.length ? `Photographs from Wikimedia Commons: ${photos.map((p) => `${esc(p.caption || p.subject)} — ${esc(credit(p))}${p.sourceUrl ? ` (<a href="${esc(p.sourceUrl)}">source</a>)` : ""}`).join("; ")}. ` : ""}${map ? "Map drawn from Natural Earth. " : ""}Costs and travel times are estimates. Written by Path Finder${b.at ? ` on ${esc(b.at.slice(0, 10))}` : ""}.</div>
</div>
</body></html>`;
}

export function resumeMarkdown(resume) {
  const s = resume.stats || {};
  const out = [`# ${resume.headline}`, "", resume.summary, ""];

  const facts = [
    s.trips ? `${s.trips} trips` : "",
    s.places ? `${s.places} places` : "",
    s.days ? `${s.days} days away` : "",
    s.years ? `${s.years.from}–${s.years.to}` : "",
    s.averageRating ? `${s.averageRating}/5 average` : "",
  ].filter(Boolean);
  if (facts.length) out.push(`**${facts.join(" · ")}**`, "");

  const section = (title, items, keys) => {
    if (!(items || []).length) return;
    out.push(`## ${title}`, "");
    for (const item of items) out.push(`- **${item[keys[0]]}** — ${item[keys[1]]}`);
    out.push("");
  };
  section("What you're good at", resume.strengths, ["title", "evidence"]);
  section("Patterns in the record", resume.patterns, ["pattern", "evidence"]);
  if (resume.signatureTrip?.destination) out.push("## Signature trip", "", `**${resume.signatureTrip.destination}** — ${resume.signatureTrip.why}`, "");
  section("Edges you haven't pushed", resume.growthEdges, ["title", "why"]);
  section("What follows from this", resume.nextMoves, ["destination", "why"]);

  out.push("Counted and written by Path Finder.");
  return out.join("\n");
}


// --- the map, as one file you can send ---------------------------------------

/**
 * Everywhere you have pinned, drawn once and carrying its own picture, so it can
 * be mailed to someone who has never heard of this app. No network, no script,
 * no tracking - the same standalone rule the itinerary download follows.
 */
export function mapDocument({ svg, groups, counts, insight }) {
  const legend = groups
    .map((g) => `<li><i style="background:${esc(g.color)}"></i>${esc(g.label)} <b>${g.count}</b></li>`)
    .join("");

  // The same order as the card in the app: the one thing, what backs it up,
  // what's missing, then what to do. Older readings may carry five points.
  const points = [
    ...(insight?.observations || []).slice(0, 3).map((o) => `<li><b>${esc(o.label)}</b> — ${esc(o.detail)}</li>`),
    insight?.blindSpot ? `<li class="gap"><b>Blind spot</b> — ${esc(insight.blindSpot)}</li>` : "",
  ].join("");
  const read = insight
    ? `<div class="note"><h3>${esc(insight.headline || "What this map says")}</h3>` +
      (insight.reading ? `<p class="lead">${esc(insight.reading)}</p>` : "") +
      (points ? `<ul>${points}</ul>` : "") +
      (insight.nextMove ? `<p class="next"><b>Next move</b> ${esc(insight.nextMove)}</p>` : "") +
      `</div>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Where I'm going</title>
<style>${DOC_CSS}
  .map-figure { margin: 0 0 18px; }
  .map-figure svg { display: block; width: 100%; height: auto; border-radius: 10px; border: 1px solid var(--line); }
  .map-key { list-style: none; display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 0 0 22px; padding: 0; font-size: 12px; color: var(--ink-2); }
  .map-key li { display: flex; align-items: center; gap: 7px; }
  .map-key i { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
  .map-key b { color: var(--ink-3); font-weight: 600; }
  .note h3 { font-size: 21px; }
  .note .lead { font-family: var(--serif); font-size: 17px; line-height: 1.5; color: var(--ink); margin: 0 0 12px; max-width: 60ch; }
  .note ul { margin-bottom: 12px; }
  .note li.gap { font-style: italic; }
  .note .next { margin: 0; padding-left: 12px; border-left: 3px solid var(--accent); color: var(--ink); }
  .note .next b { display: block; font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); }
  /* Printed, this is one landscape page: the map as large as it will go, the
     legend and the reading under it, and nothing split across a page break. */
  @media print {
    .sheet { padding-top: 0; }
    .map-figure { break-inside: avoid; }
    /* The map is what the page is for, so it gets the width. 62vh was holding
       it to about two thirds of an A4 landscape sheet. */
    .map-figure svg { border: none; max-height: 76vh; }
    .map-key, .premise, .note { break-inside: avoid; }
    /* The credit flows after the legend. Pinning it to the foot of the page put
       it straight through the legend as soon as the map grew. */
    .credit { margin-top: 10pt; }
  }
</style>
</head><body>
<div class="sheet">
  <div class="masthead">
    <div class="eyebrow">${esc(counts.line)}</div>
    <h1>Where I'm going</h1>
  </div>
  <figure class="map-figure">${svg}</figure>
  <ul class="map-key">${legend}</ul>
  ${read}
  <p class="credit">Drawn with Path Finder. Coastlines from Natural Earth.</p>
</div>
</body></html>`;
}

/**
 * The plan as it would be read aloud: its name, what it is for, where you
 * sleep, then each day slot by slot, in sentences, with nothing a voice would
 * stumble over - no tables, links or markup. For the Mac app's "Listen".
 */
export function itinerarySpoken(trip) {
  const it = trip.itinerary || {};
  const say = (t) => String(t || "").replace(/[*_`#>|]/g, "").replace(/\s+/g, " ").trim();
  const stop = (t) => { const x = say(t); return x && !/[.!?]$/.test(x) ? `${x}.` : x; };
  const out = [stop(trip.title || it.title), stop(it.headline), "", stop(it.premise), ""];
  if ((it.basecamps || []).length) {
    out.push(`Where you sleep. ${it.basecamps.map((b) => `${say(b.name)}, ${b.nights} night${b.nights === 1 ? "" : "s"}.`).join(" ")}`, "");
  }
  for (const d of it.days || []) {
    out.push(`Day ${d.day}. ${stop(d.theme)}`);
    for (const [key, label] of SLOTS) {
      const slot = d[key];
      if (slot) out.push(`${label}: ${stop(slot.title)} ${stop(slot.detail)}`);
    }
    if (d.backup) out.push(`If it falls apart: ${stop(d.backup)}`);
    out.push("");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
