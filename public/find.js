// find: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el } from "./dom.js";
import { kindOf, plural, shortName } from "./lib.js";
import { KINDS, closeMenu, map, mapData, openMenu, pinShown, renderMap } from "./map.js";
import { openFolds, renderSettings } from "./settings.js";
import { announce, dismissNewestNotice } from "./notices.js";
import { renderFeed } from "./feed.js";
import { openTripById, renderTrips } from "./trips.js";
import { TASTE_STEPS, renderProfile, renderTaste, setLearningFilter, startTasteSurvey } from "./profile.js";
import { api, focusPin, show, state, tripName } from "./app.js";

// --- finding anything --------------------------------------------------------
//
// There are ten itineraries in here, each a few hundred lines of plan, plus
// forty-eight pins, the notes against them and everything logged about trips
// already taken. Until now the only way to find any of it was to remember
// where it was: the map sidebar filtered pin names and nothing else searched
// at all.
//
// Everything is already in `state` and `mapData`, so this needs no server and
// no index - it reads what is in front of it, which also means it can never
// be stale.

const FOUND_LIMIT = 40;

/** Every searchable thing, flattened, with where it goes when you pick it. */
function searchable() {
  const out = [];
  const add = (kind, label, detail, go, extra = "") =>
    out.push({ kind, label, detail, go, hay: `${label} ${detail} ${extra}`.toLowerCase() });

  for (const t of state.trips || []) {
    if (t.archivedAt) continue;
    add("Trip", tripName(t), [t.destination, t.headline].filter(Boolean).join(" · "), () => openTripById(t.id), t.tripLength || "");
  }
  for (const t of state.trips || []) {
    if (!t.archivedAt) continue;
    add("Archived", tripName(t), [t.destination, t.headline].filter(Boolean).join(" · "), () => openTripById(t.id));
  }
  for (const t of state.pastTrips || []) {
    add("Been", t.destination, [t.when, t.notes].filter(Boolean).join(" · "), () => { renderTrips(); show("trips"); });
  }
  for (const p of mapData?.pins || []) {
    if (p.kind === "home") continue;
    // Everything written against a pin: your own note, what you want to do
    // there, whatever the card said, and anything logged after going. This is
    // most of what is worth finding and none of it was findable.
    const yours = p.yourNote || p.note || "";
    const logged = (p.logs || []).map((l) => `${l.what || ""} ${l.notes || ""}`).join(" ");
    add(kindOf(KINDS, p).label || "Pin", p.name, p.experience || yours || p.subtitle || "", () => {
      show("map");
      if (map) focusPin(p.id);
      else renderMap().then(() => focusPin(p.id));
    }, `${yours} ${p.subtitle || ""} ${p.region || ""} ${logged}`);
  }
  for (const p of mapData?.unplaced || []) {
    add("Unplaced", p.name, "Not on the map yet", () => { show("map"); renderMap(); });
  }
  for (const c of state.feed?.cards || []) {
    // Cards are called `name`; this looked for fields they don't have, so a
    // card came up as its slug - "tasiilaq-sermilik-fjord".
    add("Feed", c.name || c.slug, [c.region, c.country].filter(Boolean).join(", ") || c.oneLiner || "",
      () => { show("feed"); renderFeed(); },
      [c.oneLiner, c.whyYou, ...(c.activities || []), ...(c.vibeTags || [])].filter(Boolean).join(" "));
  }

  // Everything else it holds. "Search everything" found nothing for what it
  // remembers, what you said you love, or any setting - "calendar", "key",
  // "backup" all came back empty.
  for (const l of state.cache?.learnings || []) {
    add("Remembered", l.text, l.source || "", () => {
      setLearningFilter(l.text.slice(0, 40));
      renderProfile();
      show("profile");
    });
  }
  const taste = state.profile?.taste || {};
  for (const [kind, label] of [["music", "Music"], ["film", "Film"], ["books", "Books"], ["activities", "What you do"], ["places", "Places"]]) {
    for (const item of taste[kind] || []) {
      add("Taste", item, label, () => { startTasteSurvey({ step: TASTE_STEPS.length }); renderTaste(); show("taste"); });
    }
  }
  const openSetting = (title) => () => { openFolds.add(title); renderSettings(); show("settings"); };
  for (const [title, words] of [
    ["What this has cost", "spend money cost tokens price bill usage"],
    ["Your data", "backup save copy restore export import archive file erase reset delete everything storage"],
    ["API key", "key anthropic api offline keychain"],
    ["Distances", "miles kilometres km units distance"],
    ["Appearance", "theme dark light colours appearance"],
    ["Your calendar", "calendar ics ical subscribe away busy"],
  ]) add("Settings", title, "", openSetting(title), words);
  return out;
}

/**
 * Inside the itineraries too.
 *
 * This is where most of the writing actually is - the reason to search at all
 * - and the page only holds a summary of each plan, so the server reads the
 * plans themselves: the days, the bases, what to book. Asked for once typing
 * pauses; the rest of the results don't wait for it.
 */
async function searchDeep(term) {
  const { found } = await api(`/search?q=${encodeURIComponent(term)}`);
  return found.map((f) => ({
    kind: f.archived ? "Archived plan" : "In a plan",
    label: f.title,
    detail: `${f.where}: ${f.snippet}`,
    go: () => openAtDay(f.tripId, f.where),
  }));
}

/**
 * The trip, opened at the day the match is in, rather than at its top with
 * the day left to be found again by scrolling. Marked for a moment, and given
 * focus so the keyboard is there too.
 */
async function openAtDay(tripId, where) {
  await openTripById(tripId);
  const n = /^Day (\d+)/.exec(String(where))?.[1];
  // A match in their own note or a question they asked opens there too:
  // the note under the facts, or the questions, unfolded.
  const mine = where === "Your note" ? document.querySelector("#trip-body .plan-note")
    : where === "You asked" ? document.querySelector("#trip-body details.ask") : null;
  if (mine instanceof HTMLDetailsElement) mine.open = true;
  const day = n ? document.getElementById(`day-${n}`) : mine;
  if (!(day instanceof HTMLElement)) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  day.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  day.tabIndex = -1;
  day.focus({ preventScroll: true });
  day.classList.add("found");
  setTimeout(() => day.classList.remove("found"), 2400);
}

let findOpen = false;

export function openFind() {
  if (findOpen || !state) return; // nothing to search until the state arrives
  findOpen = true;
  // Taken here, after the guard: a second ⌘K would otherwise remember the
  // search field itself, and closing would return focus to nothing.
  lastFocus = document.activeElement;

  const field = el("input", {
    type: "search", class: "find-field", placeholder: "Find a trip, a place, a note…",
    autocomplete: "off", spellcheck: "false", "aria-label": "Search everything",
    // Focus stays in the field while the arrows move through the results, so
    // the field says which one is picked; a screen reader reads it out.
    role: "combobox", "aria-autocomplete": "list", "aria-controls": "find-list", "aria-expanded": "false",
  });
  const list = el("div", { class: "find-list", role: "listbox", id: "find-list", "aria-label": "Results" });
  const pickedIs = () => {
    if (rows[picked]) field.setAttribute("aria-activedescendant", `find-row-${picked}`);
    else field.removeAttribute("aria-activedescendant");
    field.setAttribute("aria-expanded", String(rows.length > 0));
  };
  const count = el("p", { class: "find-count muted", "aria-live": "polite" });
  const sheet = el("div", { class: "find", role: "dialog", "aria-modal": "true", "aria-label": "Search" },
    el("div", { class: "find-box" }, field, count, list));

  let picked = 0;
  let rows = [];
  // What the plans themselves said, for the term it was asked about.
  let deep = { term: "", rows: /** @type {any[]} */ ([]), asking: false };
  let deepTimer = 0;

  const askDeep = (term) => {
    clearTimeout(deepTimer);
    if (term.length < 3 || deep.term === term) return;
    deep = { term, rows: [], asking: true };
    deepTimer = window.setTimeout(async () => {
      try {
        const found = await searchDeep(term);
        if (deep.term !== term || !findOpen) return;
        deep = { term, rows: found, asking: false };
      } catch {
        if (deep.term === term) deep = { term, rows: [], asking: false };
      }
      if (field.value.trim().toLowerCase() === term) draw();
    }, 250);
  };

  const draw = () => {
    const term = field.value.trim().toLowerCase();
    clear(list);
    if (!term) {
      rows = [];
      count.textContent = "Trips, places, notes, what you've logged, and inside every plan.";
      pickedIs();
      return;
    }

    askDeep(term);
    const inPlans = deep.term === term ? deep.rows : [];
    // Lines from inside the plans straight after the trips themselves: put
    // last, forty feed cards that mention the word pushed them off the end.
    const local = searchable().filter((r) => r.hay.includes(term));
    const trips = local.filter((r) => r.kind === "Trip" || r.kind === "Archived");
    rows = [...trips, ...inPlans, ...local.filter((r) => !trips.includes(r))].slice(0, FOUND_LIMIT);
    picked = 0;

    const reading = deep.term === term && deep.asking && term.length >= 3;
    count.textContent = rows.length
      ? `${plural(rows.length, "match", "matches")}${rows.length === FOUND_LIMIT ? ", showing the first" : ""}${reading ? ". Reading the plans…" : ""}`
      : reading ? "Reading the plans…" : "Nothing matches that.";

    rows.forEach((row, i) => {
      const node = el("button", {
        class: i === picked ? "find-row is-picked" : "find-row",
        role: "option", "aria-selected": String(i === picked), id: `find-row-${i}`, tabIndex: -1,
      },
        el("span", { class: "find-kind", text: row.kind }),
        el("span", { class: "find-label", text: row.label }),
        row.detail ? el("span", { class: "find-detail", text: row.detail }) : null,
      );
      node.addEventListener("click", () => { closeFind(); row.go(); });
      list.append(node);
    });
    pickedIs();
  };

  const move = (by) => {
    if (!rows.length) return;
    picked = (picked + by + rows.length) % rows.length;
    [...list.children].forEach((n, i) => {
      n.classList.toggle("is-picked", i === picked);
      n.setAttribute("aria-selected", String(i === picked));
    });
    list.children[picked]?.scrollIntoView({ block: "nearest" });
    pickedIs();
  };

  field.addEventListener("input", draw);
  field.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" && rows[picked]) { e.preventDefault(); closeFind(); rows[picked].go(); }
    // Stopped here, or the same Escape goes on to dismiss a notice behind it.
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFind(); }
  });
  sheet.addEventListener("click", (e) => { if (e.target === sheet) closeFind(); });

  document.body.append(sheet);
  draw();
  field.focus();
}

function closeFind() {
  findOpen = false;
  $(".find")?.remove();
  // Back where they were, rather than at the top of the document.
  lastFocus?.focus?.();
}

let lastFocus = null;

/**
 * The keyboard, across the whole app.
 *
 * Search on the shortcut every other app uses, and Escape as a consistent way
 * out of whatever is on top. Ignored while something is being typed into, so
 * a slash in a note stays a slash.
 */
export function watchKeys() {
  document.addEventListener("keydown", (e) => {
    const typing = /** @type {HTMLElement} */ (e.target)?.tagName === "INPUT" || /** @type {HTMLElement} */ (e.target)?.tagName === "TEXTAREA" || /** @type {HTMLElement} */ (e.target)?.isContentEditable;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openFind();
      return;
    }
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      openFind();
      return;
    }
    if (e.key === "Escape") {
      if (findOpen) return closeFind();
      if (openMenu) return closeMenu();
      if (dismissNewestNotice()) return;
    }
  });
}

/**
 * The map, by keyboard.
 *
 * Leaflet gives the container focus and arrow-key panning, and that is all:
 * the pins themselves are unreachable, so everything you can only do from a
 * popup - the note, the experience, making somewhere home, deleting it - was
 * mouse-only. This walks the pins in the order they are listed.
 */
export function watchMapKeys() {
  const frame = $(".map-frame");
  if (!frame) return;
  let at = -1;

  frame.addEventListener("keydown", (e) => {
    const order = (mapData?.pins || []).filter((p) => Number.isFinite(p.lat) && pinShown(p));
    if (!order.length) return;

    if (e.key === "]" || (e.key === "Tab" && e.altKey && !e.shiftKey)) {
      e.preventDefault();
      at = (at + 1) % order.length;
    } else if (e.key === "[" || (e.key === "Tab" && e.altKey && e.shiftKey)) {
      e.preventDefault();
      at = (at - 1 + order.length) % order.length;
    } else {
      return;
    }

    const p = order[at];
    focusPin(p.id);
    announce(`${shortName(p.name)}. ${at + 1} of ${order.length}.`);
  });
}
