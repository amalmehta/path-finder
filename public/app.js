import { el, $, clear, glide, still } from "./dom.js";
import { inView } from "./lib.js";
import { drawPins, effectiveView, hiddenKinds, hiddenRegions, map, mapData, mapMarkers, pinShown, redrawBasemap, renderMap, renderMapChrome, setFocusTrip, setMapView, warmMap } from "./map.js";
import { openFolds, renderSettings } from "./settings.js";
import { sel } from "./record.js";
import { syncNudgeBadge, watchForNudgeOpens } from "./crew.js";
import { renderFirstRun } from "./first-run.js";
import { watchForPhotos } from "./photo-place.js";
import { openFind, watchKeys, watchMapKeys } from "./find.js";
import { announce, notice, readyElsewhere, report } from "./notices.js";
import { briefWriting, feedShown, followBrief, redrawBrief, renderFeed } from "./feed.js";
import { renderDescribe } from "./describe.js";
import { openTripById, renderTrips } from "./trips.js";
import { renderProfile, renderTaste } from "./profile.js";
export { FIRMNESS, monthLabel, openPastForm, openTripById, pasteBox, pasteOpen, renderTrips, setEditingPast, setTripsTab, thisMonth } from "./trips.js";
export { downloadLinks, pdfButton, shareButton, sharesBox, slot } from "./trip.js";
export { beginTaste, setTasteDraft } from "./profile.js";
export { renderDescribe } from "./describe.js";
export { planFrom, renderFeed, setFeedExhausted, startTrip } from "./feed.js";
export { announce, notice, report } from "./notices.js";
// Front end. No framework: a tiny element helper, one state object pulled from
// the server, and a render function per view. Everything is built with
// textContent rather than innerHTML, so model output can never inject markup.

// Where this is being used, sent with every request: "today" is a question
// about where the person is.
export const TIME_ZONE = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; }
})();

export const api = async (path, method = "GET", body, { signal } = /** @type {{ signal?: AbortSignal }} */ ({})) => {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(TIME_ZONE ? { "x-time-zone": TIME_ZONE } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  }).catch((err) => {
    if (wasCancelled(err)) throw err;
    throw new Error("Couldn't reach Path Finder just now. If it's still open, try again in a moment.");
  });
  const data = await res.json().catch(() => ({ error: "The answer came back garbled. Try again in a moment." }));
  saveState(res.headers.get("x-save-failed"));
  if (method !== "GET") checkSavedSoon();
  if (!res.ok) throw Object.assign(new Error(data.error || "That didn't go through. Try again in a moment."), { code: data.code });
  return data;
};

/**
 * Whether changes are reaching the disk.
 *
 * The store is written just after each answer, so a write that fails (a full
 * disk, a folder that lost its permissions) can't be said in the answer that
 * caused it. The server marks every later answer instead, and a change is
 * followed a moment later by a quiet check, so the news arrives even if
 * nothing else is clicked. The error stays up until a write succeeds.
 */
let unsavedNotice = /** @type {HTMLElement | null} */ (null);
function saveState(/** @type {string | null} */ failed) {
  if (failed && !unsavedNotice?.isConnected) {
    let why = failed;
    try { why = decodeURIComponent(failed); } catch {}
    unsavedNotice = notice(
      `Your changes aren't being saved: ${why}. They are kept while Path Finder stays open and it keeps trying, but quitting now would lose them. Free up some space or check the data folder, then try again.`,
      // A retry that fails comes back marked like any other answer, which puts this up again.
      { kind: "error", actions: [["Try again", () => api("/store/retry", "POST").catch(() => {})]] }
    );
  } else if (!failed && unsavedNotice) {
    const was = unsavedNotice;
    unsavedNotice = null;
    if (was.isConnected) was.remove();
    notice("Saved. Everything is on disk again.");
  }
}

let savedCheck = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
function checkSavedSoon() {
  clearTimeout(savedCheck);
  savedCheck = setTimeout(() => { api("/store/saved").catch(() => {}); }, 1000);
}

/** An abort the caller asked for, as opposed to something going wrong. */
export const wasCancelled = (err) => err?.name === "AbortError";

/**
 * A slow route, run as a job on the server rather than as one long request.
 *
 * The request answers at once; this then asks how it is going every couple
 * of seconds. Closing the tab no longer loses the work - it carries on, and
 * the next load finds it (resumeJobs). Stopping really stops: the job is
 * cancelled on the server, and so is the model call it was paying for.
 */
/**
 * @typedef {{ signal?: AbortSignal, onProgress?: (job: any) => void }} JobWait
 * `onProgress` is handed the job each time it is asked about, for a wait that
 * can show what is finished so far.
 */
export async function apiJob(path, body, { signal, onProgress } = /** @type {JobWait} */ ({})) {
  const { job } = await api(`${path}${path.includes("?") ? "&" : "?"}async=1`, "POST", body);
  return waitForJob(job.id, { signal, onProgress });
}

export async function waitForJob(id, { signal, onProgress } = /** @type {JobWait} */ ({})) {
  const stopped = () => Object.assign(new Error("Stopped."), { name: "AbortError" });
  for (;;) {
    if (signal?.aborted) {
      await api(`/jobs/${id}`, "DELETE").catch(() => {});
      throw stopped();
    }
    const { job } = await api(`/jobs/${id}`);
    if (job.state === "done") return job.result;
    if (job.state === "cancelled") throw stopped();
    if (job.state !== "running") throw Object.assign(new Error(job.error?.message || "That didn't finish. Try it again when you're ready."), { code: job.error?.code });
    try { onProgress?.(job); } catch {}
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 2000);
      signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
    });
  }
}

/**
 * Jobs still running from before this page loaded - a tab closed mid-build,
 * or the Mac app quit and reopened. Each is waited for quietly, and says so
 * when it lands.
 */
async function resumeJobs() {
  let jobs = [];
  try { ({ jobs } = await api("/jobs")); } catch { return; }
  // A brief still being written: pick it up on its card, by the slug in its path.
  for (const job of jobs.filter((j) => j.state === "running" && /\/feed\/:slug\/brief/.test(j.kind))) {
    const slug = decodeURIComponent(String(job.label || "").split("/")[3] || "");
    const card = state.feed?.cards?.find((c) => c.slug === slug);
    if (!card || briefWriting.has(slug)) continue;
    const run = waitForJob(job.id)
      .then((result) => followBrief(card, result))
      .catch((err) => { if (!wasCancelled(err)) report(`The brief on ${card.name} didn't finish: ${err.message}`); })
      .finally(() => { briefWriting.delete(slug); redrawBrief(card); });
    briefWriting.set(slug, run);
    redrawBrief(card);
  }
  for (const job of jobs.filter((j) => j.state === "running" && /itinerary/.test(j.kind))) {
    // Its trip, so the notice can open it: the trip's page shows the days
    // written so far, and draws the plan when it lands.
    const tripId = decodeURIComponent(String(job.label || "").split("/")[3] || "");
    notice("An itinerary is still being written. It'll say here when it's ready.",
      tripId ? { actions: [["Watch it", () => openTripById(tripId).catch(report)]] } : {});
    waitForJob(job.id)
      .then(async (result) => {
        await refresh();
        renderTrips();
        if (result?.trip) readyElsewhere(`${tripName(result.trip)}: the itinerary is ready.`, result.trip.id);
      })
      .catch((err) => { if (!wasCancelled(err)) report(`An itinerary didn't finish: ${err.message}`); });
  }
}




export const spinner = (label) => {
  announce(typeof label === "string" ? label : "Working…");
  return el("div", { class: "working" }, el("div", { class: "spinner" }), label);
};

// A wait of several minutes with no moving number looks like a hang. This counts
// up, and stops itself once whatever it was attached to leaves the page.
/**
 * A wait of several minutes, with a clock and a way out.
 *
 * An itinerary takes five or six minutes and there was no way to stop one.
 * Starting the wrong one, or changing your mind, meant watching it finish -
 * and navigating away left it running and still spending.
 *
 * `onStop` makes the button appear. The request is actually aborted; the
 * server call it started is not, which the wording is careful about.
 */
export function longSpinner(label, onStop, { typical = 0, since = 0 } = {}) {
  announce(label);
  const clock = el("span", { class: "working-clock", text: "0:00" });
  // For the long ones, how far through the usual time it is, and that it is
  // fine to go and do something else: five minutes of a clock and nothing else
  // read as a hang, and the page had always been safe to leave.
  const bar = typical ? el("i") : null;
  const note = typical
    ? el("div", { class: "working-note" },
        el("div", { class: "working-bar" }, bar),
        el("span", { text: "You can close this page. It keeps going, and says when it's ready." }))
    : null;
  const stop = onStop
    ? el("button", { class: "btn ghost small working-stop", text: "Stop" })
    : null;
  if (stop) {
    stop.addEventListener("click", () => {
      stop.disabled = true;
      stop.textContent = "Stopping…";
      onStop();
    });
  }
  const node = el("div", { class: "working" }, el("div", { class: "spinner" }), label, clock, stop);
  // A wait picked up after a reload counts from when the work began.
  const started = since && since < Date.now() ? since : Date.now();
  const tick = setInterval(() => {
    if (!node.isConnected) return clearInterval(tick);
    const s = Math.round((Date.now() - started) / 1000);
    clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    // Never quite full: the usual time is not a promise.
    if (bar) bar.style.width = `${Math.min(95, Math.round((s / typical) * 100))}%`;
  }, 1000);
  const wrap = note ? el("div", { class: "working-wrap" }, node, note) : node;
  // What is finished so far, for a wait that can say: see `soFar`.
  // Put in only once there is something, so a wait that never has any is
  // laid out exactly as before.
  const shown = el("div", { class: "so-far", "aria-live": "polite" });
  const out = wrap;
  let was = "", seen = 0;
  /** @type {any} */ (out).show = (/** @type {any} */ p) => {
    // Asked every couple of seconds; redrawn only when something new is finished.
    const now = JSON.stringify(p || null);
    if (now === was) return;
    was = now;
    const filled = soFar(p, seen);
    if (!filled || !wrap.isConnected) return;
    seen = p.days?.length || 0;
    if (!shown.isConnected) wrap.after(shown);
    shown.replaceChildren(...filled);
    // Written days are a truer measure than the clock once there are any.
    if (bar && p.tripLength && p.days.length) bar.style.width = `${Math.min(95, Math.round((p.days.length / p.tripLength) * 90))}%`;
  };
  return out;
}

/**
 * A plan's finished parts, while the rest is written: the brief, the title,
 * and each whole day's shape. Five minutes of a clock was all there was, with
 * the answer arriving the whole time.
 */
function soFar(/** @type {any} */ p, seen = 0) {
  if (!p) return null;
  const days = p.days || [];
  const parts = [];
  if (p.title || p.headline) parts.push(el("p", { class: "so-far-head" }, el("b", { text: p.title || "" }), p.headline ? ` ${p.headline}` : ""));
  if (p.mustGetRight) parts.push(el("p", { class: "so-far-brief" }, el("span", { class: "muted", text: "Has to get right: " }), p.mustGetRight));
  if (days.length) {
    // Only the days new since the last look come in with a fade.
    parts.push(el("ol", { class: "so-far-days" }, days.map((d, i) => el("li", { class: i >= seen ? "new" : "" },
      el("b", { text: `Day ${d.day}` }), d.theme ? ` · ${d.theme}` : "",
      d.slots?.length ? el("span", { class: "muted", text: ` — ${d.slots.join(" · ")}` }) : ""))));
  }
  const all = p.tripLength && days.length >= p.tripLength;
  parts.push(el("p", { class: "muted so-far-note", text: all
    ? "Every day is written. A second read is going over it now, and may still rewrite a block."
    : days.length ? `${days.length}${p.tripLength ? ` of ${p.tripLength}` : ""} ${days.length === 1 ? "day" : "days"} written. The rest follow as each is finished.`
    : "The days follow as each is finished." }));
  return parts;
}
export const banner = (text, kind = "") => {
  // Said out loud when it is a failure; the ordinary notices are already on
  // screen and do not need interrupting.
  if (kind === "error") report(text, { quiet: true });
  return el("div", { class: `banner ${kind}`.trim() }, text);
};
export const IN_MAC_APP = document.documentElement.classList.contains("mac-app");

export let state = null;
export let openTrip = null;


/**
 * Fly to a pin and open it.
 *
 * Opened directly as well as on moveend: flying to where the map already is
 * produces no move, so the event never arrives and the click does nothing -
 * which looks exactly like a dead row.
 */
export function focusPin(id) {
  const p = (mapData?.pins || []).find((x) => x.id === id);
  if (!p || !map || !Number.isFinite(p.lat)) return;
  // A pin the filters are hiding has no marker to open, so the map flew to an
  // empty spot. Whatever hides it is lifted, and the map redrawn, first.
  if (!pinShown(p)) {
    hiddenKinds.delete(p.kind);
    hiddenRegions.delete(p.region);
    if (!inView(p, effectiveView())) setMapView("all");
    renderMapChrome();
    drawPins(false);
  }
  $("#map")?.scrollIntoView({ behavior: glide(), block: "center" });
  const open = () => mapMarkers.get(id)?.openPopup();
  map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 6), { duration: 0.8, animate: !still() });
  map.once("moveend", open);
  setTimeout(open, 900);
}

/**
 * What a trip is called, wherever it is named.
 *
 * The server decides (tripTitle): their own name for it, the itinerary's
 * title, the interview's working title, and only then the place. The
 * destination is where, and is shown as where - not as the trip's name.
 */
export const tripName = (t) => t?.title || t?.destination || "Your trip";

// --- views ------------------------------------------------------------------

const VIEWS = ["feed", "describe", "map", "trips", "trip", "profile", "taste", "settings"];

// The screens worth coming back to after a reload. A trip page needs a trip,
// and the taste survey is a thing you start, so neither is reopened on its own.
const RETURNABLE = new Set(["feed", "describe", "map", "trips", "profile", "settings"]);

// Who you are, what you like and how the app is set up are one place, You,
// with its three screens a line of words at the top rather than three tabs.
// Their own tab buttons are still there, hidden, so the Go menu and every
// "open Settings" elsewhere reach them the way they always did.
const YOU = ["profile", "taste", "settings"];
const YOU_NAMES = { profile: "Profile", taste: "Taste", settings: "Settings" };
const youNav = el("div", { class: "you-nav", role: "navigation", "aria-label": "You" },
  ...YOU.map((v) => el("button", { type: "button", "data-you": v, text: YOU_NAMES[v],
    onclick: () => /** @type {HTMLElement} */ (document.querySelector(`header nav button[data-view="${v}"]`))?.click() })));

/**
 * Where you are, as an address the window's history keeps: "#/trips", or
 * "#/trip/<id>" for one trip. Back and Forward - the button, the mouse's side
 * buttons, a two-finger swipe - used to leave the app, because nothing was
 * ever written to the history; and a trip had no address, so a reload put you
 * back on a list. Moving because of Back or Forward writes nothing, or the
 * way back would fill up with the way forward.
 */
let followingHistory = false;
let historyTrip = null; // the trip a Back or Forward is opening, so its arrival is not a new step
const addressFor = (view, tripId) => (view === "trip" ? (tripId ? `#/trip/${tripId}` : null) : `#/${view}`);

function remember(view, tripId = null) {
  const at = addressFor(view, tripId);
  if (!at || at === location.hash) return;
  // The first screen takes the place of the bare address rather than adding
  // a step that Back would land on with nothing to show.
  if (followingHistory || !location.hash) { history.replaceState({ view, tripId }, "", at); return; }
  history.pushState({ view, tripId }, "", at);
}

/** The screen an address names: { view, tripId }, or null for none. */
export function readAddress(hash) {
  const m = /^#\/(trip)\/([\w-]{1,100})$/.exec(String(hash || "")) || /^#\/(\w+)$/.exec(String(hash || ""));
  if (!m) return null;
  if (m[1] === "trip" && m[2]) return { view: "trip", tripId: m[2] };
  return VIEWS.includes(m[1]) && m[1] !== "trip" ? { view: m[1], tripId: null } : null;
}

window.addEventListener("popstate", () => {
  const to = readAddress(location.hash);
  if (!to || !state) return;
  followingHistory = true;
  try {
    if (to.view === "trip") {
      historyTrip = to.tripId;
      openTripById(to.tripId).catch(report).finally(() => { historyTrip = null; });
    } else {
      /** @type {HTMLElement} */ (document.querySelector(`header nav button[data-view="${to.view}"]`))?.click();
    }
  } finally {
    followingHistory = false;
  }
});

/** The screen last opened with show(). */
let shownView = null;

export function show(view) {
  shownView = view;
  if (RETURNABLE.has(view)) { try { sessionStorage.setItem("pf-view", view); } catch {} }
  remember(view, view === "trip" ? openTrip?.id : null);
  for (const v of VIEWS) $(`#view-${v}`)?.classList.toggle("active", v === view);
  const tab = YOU.includes(view) ? "profile" : view;
  for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("header nav button")))
    b.setAttribute("aria-current", String(b.dataset.view === tab));
  if (YOU.includes(view)) {
    $(`#view-${view}`).prepend(youNav);
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (youNav.querySelectorAll("button")))
      b.setAttribute("aria-current", b.dataset.you === view ? "page" : "false");
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}


/**
 * The detail a section used to open with, one tap down. Each section says
 * what it is in a line; how it works is here for whoever wants it.
 */
export function howTo(label, ...paras) {
  return el("details", { class: "how" }, el("summary", { text: label }), ...paras.map((t) => el("p", { text: t })));
}

// The day as it is where they are, which is the day today's picks belong to.
export const localDay = () => new Date().toLocaleDateString("en-CA");

// Small line icons, drawn rather than imported, so a day reads as a shape before
// it reads as text. 24px grid, single stroke, inherits colour.
const ICON_PATHS = {
  morning: ["M12 15a4 4 0 0 1 8 0", "M3 19h18", "M12 5v2.5", "M5.6 8.1l1.8 1.8", "M18.4 8.1l-1.8 1.8", "M4 15h1.5", "M18.5 15H20"],
  afternoon: ["M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7", "M12 3v2", "M12 19v2", "M3 12h2", "M19 12h2", "M5.6 5.6l1.4 1.4", "M17 17l1.4 1.4", "M18.4 5.6L17 7", "M7 17l-1.4 1.4"],
  evening: ["M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"],
  meal: ["M6 3v8a2 2 0 0 0 4 0V3", "M8 11v10", "M17 3c-1.5 1.5-2 3.5-2 6s.5 3 2 3", "M17 12v9"],
  backup: ["M12 4a8 8 0 0 0-8 8h16a8 8 0 0 0-8-8z", "M12 12v6a2 2 0 0 0 4 0"],
  spend: ["M12 4v16", "M15.5 7.5c-.6-1-1.9-1.5-3.5-1.5-2 0-3.5 1-3.5 2.6 0 3.6 7 2 7 5.4 0 1.7-1.6 2.7-3.7 2.7-1.8 0-3.2-.6-3.8-1.7"],
  bed: ["M3 17v-6h13a4 4 0 0 1 4 4v2", "M3 17h18", "M3 11V7", "M7.5 11a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6"],
};

export function icon(name, size = 16) {
  const svg = sel("svg", {
    class: "ic", width: size, height: size, viewBox: "0 0 24 24",
    fill: "none", stroke: "currentColor", "stroke-width": "1.6",
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
  });
  for (const d of ICON_PATHS[name] || []) svg.append(sel("path", { d }));
  return svg;
}

// --- theme and the loading screen -------------------------------------------

const THEME_KEY = "path_finder.theme";

export function themeChoice() {
  try {
    return localStorage.getItem(THEME_KEY) || "auto";
  } catch {
    return "auto";
  }
}

export function applyTheme(choice) {
  if (choice === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", choice);
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {}
  redrawBasemap(); // the map takes its colours from the stylesheet
  window.dispatchEvent(new Event("pathfinder:theme"));
}

// The system theme can change under us while the app is set to follow it.
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (themeChoice() === "auto") { redrawBasemap(); window.dispatchEvent(new Event("pathfinder:theme")); }
});

// The loading screen is the world itself, drawn from the same outlines the map
// uses, with a route tracing across it while the app wakes up. The server
// writes it into the page (server/shell.js), so it is there in the first frame
// rather than arriving once this script has fetched an atlas and drawn it.
/**
 * Lay out and paint a screen once while the splash still covers everything,
 * so its first real showing is as quick as any after. Left alone if it is
 * the screen being opened, or the splash has already gone.
 */
/**
 * What changed since the app was last opened, after an update: the spec's
 * change entries, said for a reader, in a panel to read or close. Three rounds
 * of features had shipped and none had been tried; nothing said they were there.
 */
/**
 * What's new, for someone using the app: by the day it came, not the round it
 * was asked for in, and - while the key isn't working - what can be used now
 * apart from what waits on the key.
 * @param {{ news: { date: string, lines: (string | { text: string, needsKey?: boolean })[] }[], more?: number, keyWorks?: boolean, firstTime?: boolean }} got
 */
function showWhatsNew({ news, more = 0, keyWorks = true, firstTime = false }) {
  const close = async () => {
    panel.remove();
    try { await api("/whats-new/seen", "POST"); } catch {}
  };
  const shut = el("button", { class: "btn small", text: "Got it" });
  shut.addEventListener("click", close);
  const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const lines = news.flatMap((e) => e.lines.map((l) => (typeof l === "string" ? { text: l, needsKey: false, date: e.date } : { ...l, date: e.date })));
  const list = (items) => el("ul", {}, items.map((l) => el("li", { text: l.text })));
  const now = keyWorks ? lines : lines.filter((l) => !l.needsKey);
  const later = keyWorks ? [] : lines.filter((l) => l.needsKey);
  const dates = [...new Set(lines.map((l) => l.date))];
  const panel = el("aside", { class: "whats-new", role: "dialog", "aria-label": "What's new" },
    el("h2", { text: "What's new" }),
    el("p", { class: "muted", text: firstTime
      ? `The latest, from ${day(dates[0])}:`
      : `Since you last opened Path Finder${dates.length > 1 ? `, from ${day(dates.at(-1))} to ${day(dates[0])}` : `, on ${day(dates[0])}`}:` }),
    el("div", { class: "whats-new-list" },
      now.length ? el("section", {}, keyWorks ? null : el("h3", { text: "You can use now" }), list(now)) : null,
      later.length ? el("section", {}, el("h3", { text: "Once your API key works" }), list(later)) : null,
      more ? el("p", { class: "muted", text: `And ${more} smaller ${more === 1 ? "change" : "changes"}.` }) : null),
    el("div", { class: "row", style: "margin-top:12px" }, shut));
  panel.addEventListener("keydown", (ev) => { if (ev.key === "Escape") close(); });
  document.body.append(panel);
  shut.focus({ preventScroll: true });
}

/** How long the splash stays at least, from when it was first seen, so it doesn't flash. */
const SPLASH_HOLD = 400;

async function warmUnderSplash(view) {
  const section = $(`#view-${view}`);
  // Nothing is painted in a window that isn't showing, so there is nothing to
  // warm - and its timers are slowed to once a second, which made even the
  // cap below a second's wait (caught by the e2e test's hidden window).
  if (!$("#splash") || !section || section.classList.contains("active") || document.visibilityState !== "visible") return;
  section.classList.add("active", "warming");
  section.setAttribute("aria-hidden", "true");
  try {
    // Two frames, or a fifth of a second, whichever comes first. A window
    // not yet on screen gets no frames at all, and waiting for them held the
    // whole app on its splash until it was shown.
    await Promise.race([
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      new Promise((r) => setTimeout(r, 200)),
    ]);
  } finally {
    section.classList.remove("warming");
    section.removeAttribute("aria-hidden");
    // Left showing if it has been opened meanwhile: taking it down then left
    // no screen at all.
    if (shownView !== view) section.classList.remove("active");
  }
}

function hideSplash() {
  const splash = $("#splash");
  if (!splash) return;
  splash.classList.add("done");
  setTimeout(() => splash.remove(), 400);
}

// --- boot -------------------------------------------------------------------

export async function refresh() {
  // The feed comes again only when it has changed since the copy held here.
  const held = state?.feed && state.feedTag ? state : null;
  const next = await api(`/state${held ? `?feedTag=${encodeURIComponent(held.feedTag)}` : ""}`);
  if (next.feedSame && held) next.feed = held.feed;
  state = next;
  syncNudgeBadge();
}

// Taste is an onboarding step, not a place you keep going back to. Once a profile
// has been derived it leaves the nav and is reached from the Profile screen.
export function syncNav() {
  // The one place offline mode is mentioned. It used to be a banner on every
  // screen and a disclaimer on every card; once, up here, is enough.
  // A key that was turned away is said here too: the app is as offline as it
  // would be with none, and it used to find out only when a plan failed.
  const chip = $("#offline-chip");
  const bad = state.hasKey && (state.keyState === "bad" || state.keyState === "no-model");
  chip.hidden = Boolean(state.hasKey) && !bad;
  chip.textContent = bad ? "Key rejected" : "Offline";
  const since = state.keySince ? ` since ${new Date(state.keySince).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "";
  chip.title = bad
    ? state.keyState === "bad" ? `The API key has been rejected${since}: plans, fact checks, tidying and questions are paused. Replace it in Settings.` : `This key can't use ${state.model}${since}: check it in Settings`
    : "No API key: add one in Settings";
  chip.setAttribute("aria-label", bad ? "The API key was rejected. Replace it in Settings" : "Offline. Add an API key in Settings");
}

$("#offline-chip").addEventListener("click", () => {
  openFolds.add("API key");
  renderSettings();
  show("settings");
});

export function renderAll() {
  syncNav();
  syncNudgeBadge();
  renderFirstRun();
  renderFeed();
  renderTrips();
  renderProfile();
  renderTaste();
  renderSettings();
}

for (const b of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("header nav button"))) {
  b.addEventListener("click", () => {
    // Nothing to draw until the app has its state. The Mac app's Go menu
    // works during the loading screen, and a screen opened then threw.
    if (!state) return;
    const v = b.dataset.view;
    // Leaflet measures its container, so the map view has to be visible first.
    if (v === "map") { setFocusTrip(null); show(v); renderMap(); return; }
    // The tab opens at the top, so on the first few again rather than every
    // card scrolled past last time drawn below the fold.
    if (v === "feed") { feedShown.clear(); renderFeed(); }
    if (v === "describe") renderDescribe();
    if (v === "trips") renderTrips();
    if (v === "profile") renderProfile();
    // Back to the survey where it was left: renderTaste starts a fresh one only
    // when there's no draft, and a finished build clears the draft.
    if (v === "taste") renderTaste();
    if (v === "settings") renderSettings();
    show(v);
  });
}

// The Mac app's Go menu: the same as clicking the screen's tab.
// Clicking a notification about a booking. It can arrive while a window opened
// just for it is still loading, in which case the start of the app picks it up.
let tripAsked = null;
window.pathFinder?.onOpenTrip?.((id) => {
  if (state) openTripById(id).catch(report);
  else tripAsked = id;
});

// Where the Mac app's Go menu asked for, held while the page is still loading.
let goWhenReady = null;
const goTo = (where) => {
  if (where === "search") { openFind(); return; }
  /** @type {HTMLElement} */ (document.querySelector(`nav button[data-view="${where}"]`))?.click();
};
// A key set from the Dock menu: the header, Settings and anything paused catch up.
window.pathFinder?.onKeyChanged?.(async () => {
  if (!state) return;
  try { await refresh(); renderAll(); } catch (err) { report(err); }
});

window.pathFinder?.onGo?.((where) => {
  if (!state) { goWhenReady = where; return; } // still loading: go there once it has
  goTo(where);
});

/**
 * When starting up goes wrong, say so.
 *
 * The splash is removed at the end of a successful start and nowhere else, so
 * anything thrown on the way left it sitting there for good: a window with a
 * world map in it and no way to tell whether the app was still thinking. It
 * happened once in the Mac app and there was nothing in any log to say why,
 * because an unhandled rejection in here goes nowhere.
 */
/**
 * Markers through the opening sequence.
 *
 * The Mac app logs whatever the window prints, so when a launch hangs - which
 * it does, now and then, and only inside Electron - the file says which of
 * these was the last one reached. Without them a hung start left nothing
 * behind at all: the window sat on the loading screen and no log anywhere had
 * a word to say about where it had got to.
 */
// Logged, and marked on the page's timeline so `scripts/perf.mjs` can say
// where the time to open goes.
const boot = (step) => { console.log(`[boot] ${step}`); try { performance.mark(`boot:${step}`); } catch {} };

let startupSettled = false;

function startupFailed(err) {
  if (startupSettled) return; // whichever gets here first wins
  startupSettled = true;
  console.error("[path-finder] couldn't start:", err);
  hideSplash();
  const main = document.querySelector("main") || document.body;
  clear(main);
  main.append(el("div", { class: "empty" },
    el("h2", { text: "Path Finder didn't finish starting" }),
    el("p", { class: "muted", text: err?.message || String(err) }),
    el("button", { class: "btn", text: "Try again", onclick: () => location.reload() })
  ));
}

(async () => {
  boot("script running");
  applyTheme(themeChoice());
  // A reload is not a launch. Where you were is kept for the life of the
  // window, so reloading in the middle of something comes back to it, and a
  // fresh start the next day does not. Coming back to the map, its world is
  // fetched now, alongside the state, rather than once the state is in.
  let last = null;
  try { last = sessionStorage.getItem("pf-view"); } catch {}
  // An address wins: a reload on a trip comes back to that trip.
  const asked = readAddress(location.hash);
  if (asked?.view === "trip") tripAsked = tripAsked || asked.tripId;
  else if (asked) last = asked.view;
  if (last === "map") warmMap();

  // Whatever goes wrong, something has to give way. An error is caught below
  // and shown; a promise that never settles is not caught by anything, and
  // that is the shape of the hang this is here for - the window sits on the
  // loading screen with nothing thrown and nothing to retry. After this long
  // it stops waiting and says so.
  const watchdog = setTimeout(() => {
    startupFailed(new Error("Starting up took too long and stopped partway. The app's own server may not have answered."));
  }, 15000);

  try {
    boot("asking for state");
    await refresh();
    boot("state in hand");
  } catch (err) {
    clearTimeout(watchdog);
    return startupFailed(err);
  }
  renderAll();
  resumeJobs();
  // What changed since this build was last opened, said once.
  api("/whats-new").then((got) => { if (got?.news?.length) showWhatsNew(got); }).catch(() => {});
  // The key is tried as the app opens; the header says if it was turned away.
  if (state.hasKey && (state.keyState === "unchecked" || state.later?.length)) {
    api("/settings/key/check", "POST")
      .then(({ keyState }) => { state.keyState = keyState; syncNav(); return keyState; })
      // Anything sent to be answered later and back while the app was shut
      // is landed now, and the screens drawn again if something came in.
      .then((keyState) => (keyState === "ok" && state.later?.length ? api("/later/collect", "POST") : null))
      .then((r) => (r?.landed?.length ? refresh().then(() => renderAll()) : null))
      .catch(() => {});
  }
  // Every launch begins on one question: where to next? The map, the feed and
  // the list are a tab away, but none of them is put in front of you first -
  // the map opened the app, pins and filters and tools before anything had
  // been asked. A first run gets its "Start here" card under the question,
  // and a reload goes back to where it was (read above).
  renderDescribe();
  const back = last && last !== "describe" && RETURNABLE.has(last)
    ? /** @type {HTMLElement} */ (document.querySelector(`nav button[data-view="${last}"]`))
    : null;
  // Straight there, rather than Describe and then a jump the tabs are seen to make.
  if (back) back.click();
  else show("describe");
  if (goWhenReady) { goTo(goWhenReady); goWhenReady = null; }
  watchForPhotos();
  watchForNudgeOpens();
  if (tripAsked) openTripById(tripAsked).catch(report);
  watchKeys();
  watchMapKeys();
  // Trips drawn once under the splash, which is up for a few hundred
  // milliseconds anyway. Its first showing cost 160-180 ms of the browser's
  // own first-time work (measured with scripts/perf.mjs on a store of 13
  // plans), against 28 ms every time after; the page's code was a few ms of it.
  // Only while the splash has that time to spare: on a cold launch, when the
  // state itself was slow to come, the same drawing took 0.84 s and held the
  // whole app back for it. Then the first visit to Trips pays instead.
  const firstSeen = performance.getEntriesByType("paint")[0]?.startTime ?? performance.now();
  if (SPLASH_HOLD - (performance.now() - firstSeen) > 250) await warmUnderSplash("trips");
  boot("rendered");
  clearTimeout(watchdog);
  startupSettled = true;
  // Lifted as soon as the app is ready underneath. It used to be held for
  // 700ms from here and then faded for half a second, over a screen that was
  // already finished; now the world is on it from the first frame, it only
  // stays long enough not to flash, counted from when it was first seen.
  setTimeout(() => {
    hideSplash();
    boot("open");
    // Once the app is up and nothing else is happening, so the Map tab opens
    // quickly. Safari has no idle callback; a moment's wait does the same there.
    if (window.requestIdleCallback) requestIdleCallback(() => warmMap(), { timeout: 3000 });
    else setTimeout(warmMap, 500);
  }, Math.max(0, SPLASH_HOLD - (performance.now() - firstSeen)));
})().catch(startupFailed);

// A failure should never leave the window looking fine and doing nothing.
//
// This used to only watch while the splash was up, so anything that fell over
// after the first paint - a save, a photo, a background fetch - failed
// silently and the screen simply did not change.
window.addEventListener("unhandledrejection", (e) => {
  if (document.querySelector("#splash")) return startupFailed(e.reason);
  console.error("[unhandled]", e.reason);
  report(e.reason?.message || "Something failed in the background.");
});

window.addEventListener("error", (e) => {
  if (document.querySelector("#splash")) return;
  console.error("[error]", e.error || e.message);
  report(e.error?.message || e.message || "Something went wrong.");
});

/** Assign openTrip from another module. */
export function setOpenTrip(value) {
  openTrip = value;
  // The trip's own address once it is known: show("trip") comes first, while
  // it is still loading, with no id to put in it.
  if (value?.id && document.querySelector("#view-trip.active")) {
    if (historyTrip === value.id) { followingHistory = true; remember("trip", value.id); followingHistory = false; }
    else remember("trip", value.id);
  }
}
