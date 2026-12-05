// map: moved out of app.js, which it still shares state and helpers with.
import { el, $, clear, glide } from "./dom.js";
import { distance, unitsForLocale, shortName, plural, shortWhen, lines, kindOf, hasBeen, onBucketList, inView, bucketTally } from "./lib.js";
import { mountainLayer } from "./mountains.js";
import { acrossDateline } from "./dateline.js";
import { smoothWheelZoom } from "./smoothzoom.js";
import { announce, api, banner, focusPin, icon, monthLabel, notice, openPastForm, openTripById, pasteBox, pasteOpen, pdfButton, planFrom, refresh, renderAll, report, shareButton, show, spinner, beginTaste, startTrip, state, thisMonth } from "./app.js";
import { askInline, makePin } from "./pins.js";
import { SAME_PLACE_KM, course, courseOn, coursePanel, drawCourse, drawJourney, drawTripRoute, journeyOn, journeyStops, loadCourse, placeFilter, setCourseOn, setJourneyOn, setPlaceFilter } from "./course.js";
import { renderFirstRun, welcomeMark } from "./first-run.js";

// --- map --------------------------------------------------------------------

export const KINDS = {
  // Home sits above everything: it is the one pin you look for first.
  home: { label: "Home", color: "#5b8f7d", size: 22, shape: "home", z: 800 },
  // Things that happen rather than places that are. They sit above the places,
  // because a date beats a wish.
  event: { label: "Want to be at", color: "#b5566f", size: 13, shape: "event", z: 650 },
  saved: { label: "Pinned", color: "#d8a25a", size: 12, shape: "dot", z: 400 },
  trip: { label: "Trips", color: "#7fb08a", size: 16, shape: "ring", z: 600 },
  // Basecamps sit under everything, so the trip they belong to takes the click.
  stay: { label: "Where you'd sleep", color: "#b7d4bd", size: 8, shape: "small", z: -1000 },
  been: { label: "Been", color: "#8fa3c0", size: 12, shape: "dot", z: 200 },
  want: { label: "Want to go", color: "#c1736a", size: 12, shape: "dot", z: 300 },
};

// Colour groups a pin by part of the world; KINDS still decides its shape. Names
// must match server/regions.js - test/schemas.test.mjs checks they haven't drifted.
const REGIONS = {
  "Europe": "#3b7dd8",
  "Africa": "#c8641e",
  "Middle East": "#d8b41c",
  "South Asia": "#cc3d8a",
  "East Asia": "#e2483a",
  "Southeast Asia": "#0fa57c",
  "Oceania": "#7457e0",
  "North America": "#3c9a36",
  "Latin America": "#f5a10f",
  "Polar": "#17a6cc",
  "Elsewhere": "#76828f",
};
const regionColor = (p) => REGIONS[p.region] || REGIONS.Elsewhere;
export const hiddenRegions = new Set();
let layersOpen = false; // the list of layers, folded under one button over the map
// A pin you dropped and a card you saved are yours to take off the map. A trip,
// a basecamp inside one, a logged journey and a place from your taste profile
// all belong to something else, and are removed where that lives.
const removableFromMap = (p) => p.id.startsWith("pin:") || p.id.startsWith("card:");

const unplacedPicked = new Set(); // which of the unplaced pins are ticked

const LABEL_ZOOM = 4.5; // names show beside pins from here in
const CLOSE_ZOOM = 3.4; // zoomed further out than this, pins draw small so they stop merging
const STAY_LABEL_ZOOM = 6.5;
const DETAIL_ZOOM = 7; // street-level tiles take over from the drawn world here

export let map = null;
export let mapLayer = null;
// The course lives on its own layer: scrubbing redraws it many times a second
// and must not drag every pin and coastline through a repaint with it.
export let courseLayer = null;
export let mapMarkers = new Map();
export let mapData = null;
let pending = null; // an unplaced item waiting for a click on the map
let focusTrip = null; // a trip opened via "See on map"
let deferredFit = null; // pins to fit once the map has a real size
// --- how far, in the units you use ------------------------------------------
//
// Everything is kilometres underneath, because the maths is, and the store
// should not change meaning when somebody flips a switch. This is the only
// place that turns one into the other, and it remembers the choice per browser
// rather than in the store - it is about who is reading, not about the trip.
//
// The default is taken from the machine's own locale, so somebody in the
// United States is not told their weekend is 180 kilometres away.

export function unitChoice() {
  try {
    const saved = localStorage.getItem("path_finder.units");
    if (saved === "km" || saved === "mi") return saved;
  } catch {}
  return unitsForLocale(navigator.languages?.[0] || navigator.language || "");
}

export function setUnits(choice) {
  try { localStorage.setItem("path_finder.units", choice); } catch {}
  renderAll();
  // The map's popups are built once per pin and kept, so a popup that has
  // already been opened would go on saying kilometres after the switch. The
  // pins are redrawn so those cached nodes go with them.
  if (map) drawPins(false);
}

/** A distance in km, written the way the reader expects it. */
export const far = (km) => distance(km, unitChoice());

export const hiddenKinds = new Set();

// Everything, only where you have been, or only what is still to go.
let mapView = "all";
try { mapView = ["all", "been", "bucket"].includes(localStorage.getItem("pf-map-view")) ? localStorage.getItem("pf-map-view") : "all"; } catch {}
export const setMapView = (view) => {
  mapView = view;
  try { localStorage.setItem("pf-map-view", view); } catch {}
};

/**
 * The view actually in use. A remembered "Been" with nowhere ticked off yet
 * - or a bucket list with nothing left on it - would be an empty map with no
 * reason given, so it falls back to everything until there is something to show.
 */
let viewFor = { pins: null, view: null, use: "all" };
export function effectiveView() {
  const pins = mapData?.pins || null;
  if (viewFor.pins !== pins || viewFor.view !== mapView) {
    const t = bucketTally(pins || []);
    const has = mapView === "been" ? t.been : mapView === "bucket" ? t.toGo : 1;
    viewFor = { pins, view: mapView, use: has ? mapView : "all" };
  }
  return viewFor.use;
}

/** Is this pin drawn, given every filter that is on? One answer, used everywhere. */
export const pinShown = (p) => !hiddenKinds.has(p.kind) && !hiddenRegions.has(p.region) && inView(p, effectiveView());

/**
 * The drawing rules for a pin's kind.
 *
 * A store written by a newer version can hold kinds this one does not know,
 * and reaching straight into KINDS for one of those took down the whole map
 * with "Cannot destructure property 'size' of undefined" - everything, for
 * one unrecognised pin. An unknown kind draws as a plain want pin instead.
 */


// Set when the map view opens, so its pins drop in once. Every redraw after
// that - a filter, an edit, a focused trip - leaves them where they are.
let pinsArrive = false;
/** The map data and focus last drawn on a visit to the tab. */
let lastDrawn = { data: "", focus: null };

/** `arriveAt` is the delay, in ms, before this pin drops in; null for none. */
function pinIcon(p, active, arriveAt = null) {
  const { size, shape } = kindOf(KINDS, p);
  const color = regionColor(p);
  const arrive = Number.isFinite(arriveAt) ? ` pin-arrive" style="--c:${color};--pin-delay:${Math.round(arriveAt)}ms` : `" style="--c:${color}`;
  return L.divIcon({
    className: "pin-icon",
    // Only constants go into this markup; names and notes go into labels and popups as text.
    // Somewhere you have been carries a tick, whatever kind of pin it is.
    html: `<span class="pin pin-${shape}${hasBeen(p) && p.kind !== "home" ? " pin-visited" : ""}${active ? " active" : ""}${arrive}"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 2],
  });
}

function mapTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  return {
    land: v("--map-land"), coast: v("--map-coast"), border: v("--map-border"),
    grid: v("--map-grid"), shallow: v("--map-shallow"),
    ridge: v("--map-ridge"), ridgeHaze: v("--map-ridge-haze"),
    hills: [v("--map-hill-1"), v("--map-hill-2"), v("--map-hill-3")],
    snow: v("--map-snow"),
  };
}

function ensureMap() {
  if (map) {
    map.invalidateSize();
    return;
  }
  map = L.map("map", {
    zoomControl: false,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    // Replaced by a zoom that follows the wheel and trackpad a frame at a
    // time instead of in quarter-level steps; see public/smoothzoom.js.
    scrollWheelZoom: false,
    minZoom: 1.5,
    maxZoom: 18,
    maxBounds: [[-86, -200], [86, 200]],
    maxBoundsViscosity: 0.8,
  }).setView([30, 10], 2);

  map.addHandler("smoothWheelZoom", smoothWheelZoom(L));
  map.smoothWheelZoom.enable();

  L.control.zoom({ position: "bottomright" }).addTo(map);
  map.attributionControl.setPosition("bottomleft");
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('<a href="https://www.naturalearthdata.com/">Natural Earth</a>');

  // The world is drawn from Natural Earth outlines in the app's own colours. Real
  // street tiles take over only once you're zoomed in far enough to need them.
  map.createPane("basemap").style.zIndex = 250;
  map.createPane("detail").style.zIndex = 300;
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    pane: "detail",
    minZoom: DETAIL_ZOOM,
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  mapLayer = L.layerGroup().addTo(map);
  courseLayer = L.layerGroup().addTo(map);
  map.on("click", onMapClick);
  // The legend floats above every Leaflet pane, popups included, so it is
  // taken out of the way while one is open rather than overlapping it.
  const frame = () => document.querySelector(".map-frame");
  map.on("popupopen", () => frame()?.classList.add("popup-open"));
  map.on("popupclose", () => frame()?.classList.remove("popup-open"));
  map.on("zoomend", syncLabels);
  map.on("zoomend", syncRangeLabels);
  map.on("zoomend", () => syncWorldDetail().catch((err) => console.warn("[map] couldn't draw the world outline:", err)));

  // Leaflet caches its container size, so a view switch, window resize or a
  // resized host pane leaves it working from stale numbers. Re-measure on every
  // change, keep the world spanning the width, and run any fit put off while
  // the map had no size.
  new ResizeObserver(() => {
    map.invalidateSize();
    fillWidthMinZoom();
    if (deferredFit && hasRoomToFit()) {
      const pins = deferredFit;
      deferredFit = null;
      fitTo(pins);
    }
  }).observe($("#map"));

  syncLabels();
  loadBasemap();
}

let basemapLayers = [];

// The world comes in two weights. With the whole planet in frame the 1:110m
// outlines are as much as the screen can show; the 1:50m ones carry ten times
// the points, and Leaflet re-projects every point of every outline on every
// zoom - about 300,000 of them, a fifth of a second of a frozen page each
// time. So the fine one is only fetched and drawn once there is room for it.
const ATLAS = {
  coarse: "/vendor/world-atlas/countries-110m.json",
  fine: "/vendor/world-atlas/countries-50m.json",
};
const FINE_ZOOM = 3;
const atlases = {}; // each fetched once, reused on every redraw
export let world = null; // the outlines drawn for the current theme, by weight

export function redrawBasemap() {
  if (!map) return;
  for (const layer of basemapLayers) map.removeLayer(layer);
  basemapLayers = [];
  for (const layers of Object.values(world?.layers || {})) for (const layer of layers) map.removeLayer(layer);
  world = null;
  rangeLabels.length = 0; // they are basemap layers too, and were just dropped
  loadBasemap();
}

let mountainRanges = null;

/**
 * The mountains, as a haze under a ridge.
 *
 * Two strokes rather than one: a wide soft band for the mass of a range and a
 * thin line for the crest itself, which is what reads as high ground rather
 * than as a road. They sit in the basemap pane, so every pin stays on top of
 * them, and they never take a click.
 */
async function drawRanges(quiet, theme) {
  try {
    mountainRanges = mountainRanges || (await api("/ranges")).ranges;
  } catch {
    return; // the map is fine without them
  }
  // Mountains are stamped rather than filled: one peak drawn sharp, blurred,
  // shrunk, then laid down a thousand times and blurred again as a sheet. The
  // reasoning is in public/mountains.js. Polygons could not do the two things
  // that matter - light falling the same way on every summit, and a peak that
  // stays the size of a peak on screen instead of shrinking into the land.
  const mountains = mountainLayer(L, mountainRanges, theme);
  basemapLayers.push(mountains);
  mountains.addTo(map);

  // Names only once there is room for them. At world zoom thirty-two labels
  // are a thicket, and the shape of the ranges says enough on its own.
  for (const range of mountainRanges) {
    const mid = range.spine[Math.floor(range.spine.length / 2)];
    const label = L.marker(mid, {
      interactive: false,
      pane: "basemap",
      icon: L.divIcon({
        className: "",
        html: el("span", { class: "range-name", text: range.name }),
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
    });
    basemapLayers.push(label);
    rangeLabels.push(label);
  }
  syncRangeLabels();
}

// Shown from the zoom where a continent fills the frame, hidden above it.
const rangeLabels = [];
function syncRangeLabels() {
  if (!map) return;
  const show = map.getZoom() >= 4;
  for (const label of rangeLabels) {
    if (show && !map.hasLayer(label)) label.addTo(map);
    else if (!show && map.hasLayer(label)) map.removeLayer(label);
  }
}

/**
 * The canvas the drawn world goes on.
 *
 * One addition to Leaflet's: a layer can carry a coastal shelf - wide soft
 * strokes laid down before its own fill - so the coastline is projected and
 * clipped once and drawn four times, rather than kept as four layers that
 * each did all of that work for the same 70,000 points.
 */
// Made on first use rather than at load, so the rest of the app still runs if
// Leaflet itself didn't.
let BasemapCanvas = null;
const basemapCanvas = (options) => new (BasemapCanvas ||= L.Canvas.extend({
  _fillStroke(ctx, layer) {
    const shelf = layer.options.shelf;
    if (shelf) {
      ctx.save();
      ctx.strokeStyle = shelf.color;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      for (const [weight, opacity] of shelf.passes) {
        ctx.globalAlpha = opacity;
        ctx.lineWidth = weight;
        ctx.stroke();
      }
      ctx.restore();
    }
    L.Canvas.prototype._fillStroke.call(this, ctx, layer);
  },
}))(options);

async function loadBasemap() {
  if (!window.topojson) return; // detail tiles and pins still work without the drawn world
  try {
    const theme = mapTheme();
    // The renderer is a layer too: it has to go on redraw, or its canvas is orphaned.
    const renderer = basemapCanvas({ pane: "basemap", padding: 0.5 });
    basemapLayers.push(renderer);
    const quiet = { renderer, pane: "basemap", interactive: false };

    const graticule = [];
    for (let lng = -180; lng <= 180; lng += 30) graticule.push([[-85, lng], [85, lng]]);
    for (let lat = -60; lat <= 60; lat += 30) graticule.push([[lat, -180], [lat, 180]]);
    basemapLayers.push(L.polyline(graticule, { ...quiet, color: theme.grid, weight: 1 }).addTo(map));

    world = { theme, quiet, level: null, layers: {} };
    await syncWorldDetail();
    drawRanges(quiet, theme);
  } catch (err) {
    console.warn("[map] couldn't draw the world outline:", err);
  }
}

// Each weight's coasts and borders as GeoJSON, worked out once. Turning the
// atlas into shapes is most of the cost of drawing the world, and it is the
// same whatever the theme.
const shapes = {};
function worldShapes(level, atlas) {
  return shapes[level] ||= {
    coasts: acrossDateline(topojson.feature(atlas, atlas.objects.land)),
    borders: acrossDateline(topojson.mesh(atlas, atlas.objects.countries, (a, b) => a !== b)),
  };
}

/**
 * Get the world ready before the map is first opened.
 *
 * The app opens on a question, not the map, so there is a moment after launch
 * with nothing to do. Spent fetching the outlines and shaping them, it takes
 * the slowest part out of the first visit to the map.
 */
export function warmMap() {
  if (!window.topojson || shapes.coarse) return;
  (atlases.coarse ||= fetch(ATLAS.coarse).then((r) => r.json()))
    .then((atlas) => worldShapes("coarse", atlas))
    .catch(() => { delete atlases.coarse; }); // asked again when the map opens
}

/** The outlines of one weight of atlas, built but not yet on the map. */
function worldLayers(level, atlas, { theme, quiet }) {
  const { coasts, borders } = worldShapes(level, atlas);
  // A shelf of lighter water around every coast, drawn as a wide soft stroke
  // on the land outline before the land itself covers the inner half. It is
  // one extra pass and it is the difference between a map and a diagram.
  return [
    L.geoJSON(coasts, {
      ...quiet,
      style: {
        color: theme.coast, weight: 0.8, fillColor: theme.land, fillOpacity: 1,
        shelf: { color: theme.shallow, passes: [[11, 0.3], [6, 0.44], [2.5, 0.62]] },
      },
    }),
    L.geoJSON(borders, {
      ...quiet,
      style: { color: theme.border, weight: 0.6, fill: false },
    }),
  ];
}

/** Swap to the atlas this zoom calls for, fetching it the first time. */
async function syncWorldDetail() {
  const w = world;
  if (!w || !map) return;
  const level = map.getZoom() < FINE_ZOOM ? "coarse" : "fine";
  if (w.level === level) return;
  w.level = level;
  if (!w.layers[level]) {
    let atlas;
    try {
      atlas = await (atlases[level] ||= fetch(ATLAS[level]).then((r) => r.json()));
    } catch (err) {
      delete atlases[level];
      if (world === w && w.level === level) w.level = null; // asked again next zoom
      throw err;
    }
    // A zoom back the other way, or a theme change, while this was in flight.
    if (world !== w || w.level !== level) return;
    w.layers[level] ||= worldLayers(level, atlas, w);
  }
  for (const [name, layers] of Object.entries(w.layers)) {
    for (const layer of layers) {
      if (name === level) layer.addTo(map);
      else map.removeLayer(layer);
    }
  }
}

// The lowest zoom at which the drawn world still spans the map's full width.
function fillWidthMinZoom() {
  const width = map.getSize().x;
  if (width > 0) map.setMinZoom(Math.max(1, Math.ceil(Math.log2(width / 256) * 4) / 4));
}

function syncLabels() {
  const zoom = map.getZoom();
  const box = $("#map");
  box.classList.toggle("far-out", zoom < CLOSE_ZOOM);
  box.classList.toggle("labels-on", zoom >= LABEL_ZOOM);
  box.classList.toggle("stay-labels-on", zoom >= STAY_LABEL_ZOOM);
}

export function applyMap(data, fit = false) {
  mapData = data;
  renderMapChrome();
  drawPins(fit);
}

// Each pin carries a note of its own, kept against the pin's id rather than against
// whatever record drew it, so a trip, a basecamp and a saved card can all be annotated.
// --- been there, and what you did there ---------------------------------------
//
// A pin says you would like to go. These two say you went, and what happened
// when you did. They are the same question asked of a trip, a pasted place or
// a saved card, so both hang off the pin id rather than off any one of those.

function visitedBlock(p) {
  const box = el("div", { class: "pop-visit" });

  const draw = () => {
    clear(box);
    if (p.visited) {
      const when = monthLabel(p.visited.on);
      box.append(
        el("div", { class: "pop-been" },
          el("b", { text: when ? `Been · ${when}` : "Been" }),
          p.visited.note ? el("span", { class: "muted", text: p.visited.note }) : null
        ),
        el("button", {
          class: "btn ghost small",
          text: "Not been after all",
          onclick: async (e) => {
            e.target.disabled = true;
            const data = await api(`/pins/${encodeURIComponent(p.id)}/visited`, "DELETE");
            map.closePopup();
            applyMap(data);
          },
        })
      );
      return;
    }

    const open = el("button", { class: "btn ghost small", text: "I've been here" });
    open.addEventListener("click", () => {
      clear(box);
      const when = el("input", { type: "month", class: "pop-month", max: thisMonth(), "aria-label": "When" });
      const note = el("input", { type: "text", class: "pop-visit-note", placeholder: "Anything worth remembering (optional)", "aria-label": "Note" });
      const save = el("button", { class: "btn small", text: "Tick it off" });
      const err = el("div", { class: "pop-hint" });
      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          const data = await api(`/pins/${encodeURIComponent(p.id)}/visited`, "POST",
            { on: when.value, note: note.value });
          map.closePopup();
          applyMap(data);
        } catch (e) {
          clear(err);
          err.append(el("span", { class: "pop-bad", text: e.message }));
          save.disabled = false;
        }
      });
      box.append(
        el("div", { class: "pop-visit-form" },
          el("label", {}, el("span", { text: "When" }), when),
          note,
          el("div", { class: "row" }, save,
            el("button", { class: "btn ghost small", text: "Cancel", onclick: draw })
          ),
          err
        )
      );
      when.focus({ preventScroll: true });
    });
    box.append(open);
  };

  draw();
  return box;
}

/** Everything you have logged doing at this place, and a way to add to it. */
function logBlock(p) {
  const box = el("div", { class: "pop-logs" });

  const draw = () => {
    clear(box);
    const logs = [...(p.logs || [])].sort(
      (a, b) => (b.on || "").localeCompare(a.on || "") || (b.createdAt || "").localeCompare(a.createdAt || "")
    );

    if (logs.length) {
      box.append(el("h4", { text: logs.length === 1 ? "What you did here" : `What you did here · ${logs.length}` }));
      const list = el("ul", { class: "log-list" });
      for (const entry of logs) {
        list.append(el("li", {},
          el("div", { class: "log-head" },
            el("b", { text: entry.what }),
            entry.on ? el("span", { class: "muted", text: monthLabel(entry.on) }) : null
          ),
          entry.note ? el("div", { class: "log-note", text: entry.note }) : null,
          el("button", {
            class: "log-drop", text: "Remove", title: "Remove this entry",
            onclick: async () => {
              const data = await api(
                `/pins/${encodeURIComponent(p.id)}/logs/${encodeURIComponent(entry.id)}`, "DELETE");
              p.logs = p.logs.filter((x) => x.id !== entry.id);
              mapData = data;
              redrawKeepingPopup(p.id);
            },
          })
        ));
      }
      box.append(list);
    }

    const open = el("button", { class: "btn ghost small", text: logs.length ? "Log something else" : "Log an experience" });
    open.addEventListener("click", () => {
      const what = el("input", { type: "text", class: "pop-what", placeholder: "Dived the maelstrom on slack water", "aria-label": "What you did" });
      const when = el("input", { type: "month", class: "pop-month", max: thisMonth(), "aria-label": "When" });
      const note = el("textarea", { class: "pop-log-note", rows: 2, placeholder: "How it went (optional)", "aria-label": "How it went" });
      const save = el("button", { class: "btn small", text: "Log it" });
      const err = el("div", { class: "pop-hint" });

      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          const data = await api(`/pins/${encodeURIComponent(p.id)}/logs`, "POST",
            { what: what.value, on: when.value, note: note.value });
          // The popup stays open: logging one thing usually means logging two.
          // It said so and didn't - the redraw took the marker, and Leaflet
          // closes a marker's popup when the marker goes.
          p.logs = data.pins.find((x) => x.id === p.id)?.logs || p.logs;
          p.visited = data.pins.find((x) => x.id === p.id)?.visited || p.visited;
          mapData = data;
          redrawKeepingPopup(p.id);
        } catch (e) {
          clear(err);
          err.append(el("span", { class: "pop-bad", text: e.message }));
          save.disabled = false;
        }
      });

      open.replaceWith(el("div", { class: "pop-log-form" },
        what,
        el("label", {}, el("span", { text: "When" }), when),
        note,
        el("div", { class: "row" }, save,
          el("button", { class: "btn ghost small", text: "Cancel", onclick: draw })
        ),
        err
      ));
      what.focus({ preventScroll: true });
    });
    box.append(open);
  };

  draw();
  return box;
}

/**
 * What you came for, said once and changed whenever.
 *
 * Reads as a line until you click it, because most pins have nothing to say
 * here and an empty box on every popup is thirty empty boxes. "For the"
 * rather than "you want to", which only reads for half the vocabulary: "you
 * want to scuba diving" is not a sentence, and neither is "you want to
 * northern lights".
 */
/**
 * The half of an event that decides whether you go: when it is, and what you
 * have to have done by now.
 *
 * Laid out as rows rather than a paragraph, because every line here is a thing
 * you check rather than something you read.
 */
function eventDetail(p) {
  const e = p.event;
  if (!e) return null;

  const rows = el("dl", { class: "pop-event" });
  const row = (label, value) => {
    if (!value) return;
    rows.append(el("dt", { text: label }), el("dd", { text: value }));
  };

  row("When", [e.when, e.moves].filter(Boolean).join(" · "));
  row("How long", e.howLong);
  row("Getting in", e.gettingIn);
  row("Act by", e.actBy);

  const box = el("div", { class: "pop-event-box" });
  if (e.whatItIs) box.append(el("p", { class: "pop-event-what", text: e.whatItIs }));
  if (rows.children.length) box.append(rows);
  if (e.knowThis) box.append(el("p", { class: "pop-event-know" },
    el("b", { text: "Worth knowing · " }), e.knowThis));
  // What it is not sure of, said plainly rather than left to be discovered.
  if (e.unsure) box.append(el("p", { class: "pop-event-unsure" },
    el("b", { text: "Not certain · " }), e.unsure));
  return box;
}

function pinExperience(p) {
  const row = el("div", { class: "pop-wants-row" });

  const draw = () => {
    clear(row);
    if (!editingExperience.has(p.id)) {
      row.append(p.experience
        ? el("button", { class: "pop-wants", title: "Change what you came for",
            onclick: () => { editingExperience.add(p.id); draw(); } },
            el("span", { class: "pop-wants-label", text: "For the " }),
            el("b", { text: p.experience }))
        : el("button", { class: "pop-wants empty", text: "What do you want to do here?",
            onclick: () => { editingExperience.add(p.id); draw(); } }));
      return;
    }

    const box = el("input", {
      type: "text", class: "pop-wants-edit", maxlength: 80,
      placeholder: "scuba diving, northern lights…", value: p.experience || "",
    });
    const said = el("span", { class: "pop-saved" });
    const close = () => { editingExperience.delete(p.id); draw(); };

    const commit = async () => {
      const next = box.value.trim();
      if (next === (p.experience || "")) return close();
      said.textContent = "Saving…";
      try {
        mapData = await api("/pins/experience", "POST", { id: p.id, experience: next });
        p.experience = next;
        renderMapChrome(); // the list shows it too, and must not fall behind
        close();
      } catch (err) {
        said.textContent = err.message;
      }
    };

    box.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); commit(); }
      if (ev.key === "Escape") { ev.preventDefault(); close(); }
      // Leaflet reads single letters in a popup as map shortcuts.
      ev.stopPropagation();
    });

    row.append(box, el("div", { class: "pop-note-foot" },
      el("button", { class: "btn ghost", text: "Save", onclick: commit }),
      el("button", { class: "btn ghost", text: "Cancel", onclick: close }),
      said
    ));
    box.focus({ preventScroll: true });
    box.select();
  };

  draw();
  return row;
}

// Which popups have this field open. Keyed by pin, so opening one does not
// open it on the next pin you look at.
const editingExperience = new Set();

/**
 * Redraw the pins - a log can tick a place off, which changes its mark - and
 * open the same place's popup again, built from what was just saved.
 */
function redrawKeepingPopup(id) {
  drawPins(false);
  renderMapChrome();
  mapMarkers.get(id)?.openPopup();
}

function pinNote(p) {
  const box = el("textarea", { class: "pop-note-edit", rows: 2, placeholder: "Your note about this place", text: p.yourNote || "" });
  const save = el("button", { class: "btn ghost", text: "Save note", disabled: true });
  const said = el("span", { class: "pop-saved" });
  // Only a trip's notes can reach a shared link, so only they get the choice.
  const shareable = /^(trip|stay):/.test(p.id);
  const keep = shareable ? el("input", { type: "checkbox", checked: Boolean(p.notePrivate) }) : null;
  const dirty = () => box.value.trim() !== (p.yourNote || "") || (keep && box.value.trim() && keep.checked !== Boolean(p.notePrivate));

  const commit = async () => {
    if (!dirty()) return;
    save.disabled = true;
    save.textContent = "Saving…";
    try {
      const data = await api("/pins/note", "POST", { id: p.id, note: box.value, ...(keep ? { private: keep.checked } : {}) });
      p.yourNote = box.value.trim();
      p.notePrivate = Boolean(keep?.checked && p.yourNote);
      // Keep the map's own copy current without redrawing, which would shut the popup.
      mapData = data;
      renderMapChrome();
      said.textContent = p.yourNote ? "Saved" : "Note removed";
    } catch (err) {
      said.textContent = err.message;
    }
    save.textContent = "Save note";
    save.disabled = !dirty();
  };

  box.addEventListener("input", () => { save.disabled = !dirty(); said.textContent = ""; });
  keep?.addEventListener("change", () => { save.disabled = !dirty(); said.textContent = ""; });
  box.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); commit(); }
  });
  save.addEventListener("click", commit);
  // Otherwise Leaflet reads typing in the popup as map shortcuts.
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);

  return el("div", { class: "pop-note-row" }, box,
    keep && el("label", { class: "pop-note-private", title: "Kept off the trip's shared link" }, keep, " Private — not on a shared link"),
    el("div", { class: "pop-note-foot" }, save, said));
}

// A line like "a photo safari in Africa" can't be placed, so rather than leaving it
// waiting forever, offer real places that would satisfy it and let one be taken.
async function offerSuggestions(p, button, row) {
  row.querySelector(".suggestions")?.remove();
  button.disabled = true;
  const was = button.textContent;
  button.textContent = "Thinking…";

  try {
    const { suggestions, reading, offline } = await api("/map/suggest", "POST", { id: p.id });
    const box = el("div", { class: "suggestions" });

    if (!suggestions.length) {
      box.append(el("p", { class: "muted", text: offline
        ? "Offline, suggestions come from a built-in list of thirty places and none of them fit this. Add an API key, or place it by hand."
        : "Nothing concrete came back for that. Try rewording it, or place it by hand." }));
    } else {
      if (offline) box.append(el("p", { class: "muted", text: "Offline: these are matched from a built-in list of thirty places, not chosen for you." }));
      else if (reading) box.append(el("p", { class: "muted", text: reading }));

      for (const s of suggestions) {
        const pick = el("button", { class: "suggestion" },
          el("b", { text: s.country ? `${s.name} · ${s.country}` : s.name }),
          el("span", { text: s.why })
        );
        pick.addEventListener("click", async () => {
          pick.disabled = true;
          try {
            applyMap(await api("/pins/resolve", "POST", { id: p.id, name: s.name, lat: s.lat, lng: s.lng }), true);
          } catch (err) {
            box.append(banner(err.message, "error"));
            pick.disabled = false;
          }
        });
        box.append(pick);
      }
    }
    row.append(box);
  } catch (err) {
    row.append(el("div", { class: "suggestions" }, banner(err.message, "error")));
  }

  button.disabled = false;
  button.textContent = was;
}

// Ask for places in your own words. Answers come back split: some within reach of
// somewhere you already want, some on ground you have shown no sign of knowing.
let askResults = null;

// What is half-typed in the map's boxes, kept as it is typed. Those boxes are
// rebuilt whenever anything on the map changes - a legend toggle, a note, a
// dragged pin - and took what you were in the middle of typing with them.
export const typed = {};
export function keepTyping(field, key) {
  if (typed[key] !== undefined) field.value = typed[key];
  field.addEventListener("input", () => { typed[key] = field.value; });
  return field;
}

function renderAsk() {
  const host = clear($("#map-ask"));
  const field = keepTyping(el("input", {
    type: "text", class: "ask-field",
    placeholder: "Ask for places — \u201csuper beautiful coastal hikes\u201d, \u201csomewhere warm in February\u201d",
    value: askResults?.query || "",
  }), "ask");
  const go = el("button", { class: "btn", text: "Find places" });
  const row = el("div", { class: "ask-row" }, field, go);

  const run = async () => {
    const query = field.value.trim();
    if (!query) { field.focus(); return; }
    go.disabled = true;
    field.disabled = true;
    const waiting = spinner("Looking…");
    row.after(waiting);
    try {
      askResults = await api("/map/explore", "POST", { query });
      delete typed.ask;
      renderAsk();
      return;
    } catch (err) {
      waiting.replaceWith(banner(err.message, "error"));
    }
    go.disabled = false;
    field.disabled = false;
  };
  go.addEventListener("click", run);
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });

  host.append(el("div", { class: "ask-head" }, el("h2", { text: "Ask for places" })), row);
  if (!askResults) return;

  if (askResults.reading) host.append(el("p", { class: "muted ask-reading", text: askResults.reading }));

  const near = askResults.places.filter((p) => p.tie === "near");
  const fresh = askResults.places.filter((p) => p.tie !== "near");

  const group = (title, list, note) => {
    if (!list.length) return;
    host.append(el("h3", { class: "ask-group", text: title }), el("p", { class: "muted ask-note", text: note }));
    for (const place of list) {
      const pin = el("button", { class: "btn ghost", text: "Add to bucket list" });
      pin.addEventListener("click", async () => {
        pin.disabled = true;
        pin.textContent = "Adding…";
        try {
          const out = await makePin(
            {
              name: place.name, kind: "want", lat: place.lat, lng: place.lng,
              note: `Found by asking for "${askResults.query}".`,
            },
            (q) => askInline(host, q),
          );
          if (!out.made) {
            pin.textContent = "Add to bucket list";
            pin.disabled = false;
            return;
          }
          applyMap(out.map, false);
          pin.textContent = "Pinned";
        } catch (err) {
          pin.textContent = "Add to bucket list";
          pin.disabled = false;
          host.append(banner(err.message, "error"));
        }
      });
      host.append(el("div", { class: "ask-hit" },
        el("div", { class: "ask-hit-head" },
          el("b", { text: place.country ? `${place.name} · ${place.country}` : place.name }),
          place.anchor ? el("span", { class: "ask-anchor", text: `${far(place.km)} from ${place.anchor}` }) : null
        ),
        el("p", { text: place.why }),
        pin
      ));
    }
  };

  group("Within reach of somewhere you already want", near, "A place you have already chosen makes these cheaper and likelier.");
  group("Fresh ground", fresh, "Nothing on your map is close to these.");
}

// What the pins add up to, read as one picture rather than one at a time.
function renderInsight() {
  const host = clear($("#map-insight"));
  const ins = mapData.insight;
  const counted = mapData.pins.filter((p) => p.kind !== "stay").length;

  const build = el("button", { class: ins ? "btn ghost" : "btn", text: ins ? "Read it again" : "Read my map" });
  build.addEventListener("click", async () => {
    build.disabled = true;
    build.textContent = "Reading…";
    try {
      const { insight } = await api("/map/insight", "POST");
      mapData.insight = insight;
      renderInsight();
      return;
    } catch (err) {
      // "error", which is styled and read out; "bad" was neither. One at a
      // time: each retry used to add another under the last.
      const shown = banner(err.message, "error");
      shown.classList.add("insight-error");
      const before = host.querySelector(".insight-error");
      if (before) before.replaceWith(shown);
      else host.append(shown);
    }
    build.disabled = false;
    build.textContent = ins ? "Read it again" : "Read my map";
  });

  host.append(el("div", { class: "row insight-head" }, el("h2", { text: "What the map says" }), build));

  if (!ins) {
    host.append(el("p", {
      class: "muted",
      text: counted
        ? `${counted} pins are on the map. Read them as one picture instead of one at a time.`
        : "Pin some places and the map will have something to say about them.",
    }));
    return;
  }

  // Read top to bottom in the order it is meant to be taken in: the one thing,
  // what backs it up, what's missing, then what to do about it.
  const card = el("div", { class: "insight" });
  card.append(
    el("h3", { class: "insight-headline", text: ins.headline }),
    el("p", { class: "insight-reading", text: ins.reading })
  );

  // One row each, label beside the line, so the eye runs down the labels
  // instead of across three columns. The blind spot is one more thing the map
  // shows, only by its absence, so it sits in the same list in a quieter voice.
  const points = el("dl", { class: "insight-points" });
  // Readings made before the panel was trimmed still carry five; show three.
  for (const o of (ins.observations || []).slice(0, 3)) {
    points.append(el("div", {}, el("dt", { text: o.label }), el("dd", { text: o.detail })));
  }
  if (ins.blindSpot) {
    points.append(el("div", { class: "insight-gap" }, el("dt", { text: "Blind spot" }), el("dd", { text: ins.blindSpot })));
  }
  if (points.childElementCount) card.append(points);

  if (ins.nextMove) {
    card.append(el("div", { class: "insight-next" }, el("b", { text: "Next move" }), el("p", { text: ins.nextMove })));
  }

  // A map that has grown since the reading was made shouldn't pretend otherwise.
  const from = ins.stats?.total;
  if (from !== undefined && from !== counted) {
    card.append(el("p", { class: "pop-hint", text: `Read from ${from} pins. There are ${counted} now.` }));
  }
  host.append(card);
}

// A photograph at full size, over everything. Escape or the backdrop closes it;
// the arrow keys walk the rest of the set.
function openShot(photos, start) {
  let at = start;

  const img = el("img", { class: "shot-img", alt: "" });
  const caption = el("div", { class: "shot-cap" });
  const counter = el("div", { class: "shot-count" });
  const prev = el("button", { class: "shot-nav prev", type: "button", "aria-label": "Previous photo", text: "‹" });
  const next = el("button", { class: "shot-nav next", type: "button", "aria-label": "Next photo", text: "›" });
  const close = el("button", { class: "shot-close", type: "button", "aria-label": "Close", text: "×" });
  const backdrop = el("div", { class: "shot", role: "dialog", "aria-modal": "true", "aria-label": "Photograph" },
    close, prev,
    el("div", { class: "shot-box" }, img, el("div", { class: "shot-bar" }, caption, counter)),
    next
  );

  const show = () => {
    const photo = photos[at];
    img.src = `/api/photos/${photo.id}`;
    img.alt = photo.caption || photo.place || "";
    caption.textContent = [photo.caption, photo.credit && `photo ${photo.credit}`, photo.license].filter(Boolean).join(" · ");
    counter.textContent = photos.length > 1 ? `${at + 1} / ${photos.length}` : "";
  };
  const move = (by) => { at = (at + by + photos.length) % photos.length; show(); };
  const before = /** @type {HTMLElement | null} */ (document.activeElement);
  const shut = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey, true);
    before?.focus?.();
  };
  // Captured, so Escape closes the picture and nothing else: the app's own
  // Escape handler would otherwise also dismiss the newest notice.
  function onKey(e) {
    if (e.key === "Escape") { e.stopPropagation(); shut(); }
    else if (e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowLeft") move(-1);
    else if (e.key === "Tab") {
      // A modal keeps Tab inside it.
      const stops = [close, prev, next].filter((b) => !b.hidden);
      const i = stops.indexOf(/** @type {any} */ (document.activeElement));
      e.preventDefault();
      stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    }
  }

  prev.hidden = next.hidden = photos.length < 2;
  prev.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  close.addEventListener("click", shut);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) shut(); });
  document.addEventListener("keydown", onKey, true);

  show();
  document.body.append(backdrop);
  close.focus();
}

// Leaflet rebuilds a function-bound popup every time it opens, so the answer is
// held per pin: reopening a pin costs nothing and asks the server nothing.
const shotsByPin = new Map();

// Photographs of what the place is known for, fetched when the popup actually
// opens rather than for every pin on the map.
function pinShots(p) {
  const strip = el("div", { class: "pop-shots" }, el("div", { class: "pop-shots-wait", text: "Looking for pictures…" }));
  const credit = el("div", { class: "pop-shot-credit" });
  const wrap = el("div", { class: "pop-shots-wrap" }, strip, credit);
  L.DomEvent.disableClickPropagation(wrap);

  if (!shotsByPin.has(p.id)) shotsByPin.set(p.id, api("/map/photos", "POST", { id: p.id }));
  shotsByPin
    .get(p.id)
    .then(({ photos }) => {
      clear(strip);
      if (!photos.length) return wrap.remove();
      const say = (ph) => {
        credit.textContent = [ph.caption, ph.credit && `photo ${ph.credit}`, ph.license].filter(Boolean).join(" · ");
      };
      photos.forEach((ph, i) => {
        const shot = el("button", { class: "pop-shot", type: "button", title: ph.caption || p.name },
          el("img", { src: `/api/photos/${ph.id}?w=480`, alt: ph.caption || p.name, loading: "lazy", decoding: "async" }));
        shot.addEventListener("mouseenter", () => say(ph));
        shot.addEventListener("click", () => openShot(photos, i));
        strip.append(shot);
      });
      say(photos[0]);
    })
    .catch(() => {
      shotsByPin.delete(p.id); // a failed look shouldn't be remembered as "none"
      wrap.remove();
    });

  return wrap;
}

// A pin named after a whole country is somewhere to choose within, not somewhere
// to go. This offers the places inside it and replaces the country with the ones
// you pick — several pins out of one, rather than a rename.
async function breakApart(p, button, node) {
  node.querySelector(".pop-split")?.remove();
  button.disabled = true;
  button.textContent = "Looking inside…";

  const box = el("div", { class: "pop-split" });
  try {
    const { suggestions, reading, offline } = await api("/map/suggest", "POST", { id: p.id, count: 6 });
    if (!suggestions.length) {
      box.append(el("p", { class: "muted", text: offline
        ? "Offline, there is nothing in the built-in list for this one. Add an API key, or drop pins by hand."
        : "Nothing concrete came back. Try dropping the places by hand." }));
    } else {
      if (reading) box.append(el("p", { class: "muted", text: reading }));
      const picked = new Set();
      const go = el("button", { class: "btn", text: "Pick some places", disabled: true });

      for (const place of suggestions) {
        const tick = el("input", { type: "checkbox", class: "tick" });
        tick.addEventListener("change", () => {
          if (tick.checked) picked.add(place);
          else picked.delete(place);
          go.disabled = picked.size === 0;
          go.textContent = picked.size
            ? `Replace ${p.name} with ${picked.size} ${picked.size === 1 ? "place" : "places"}`
            : "Pick some places";
        });
        box.append(el("label", { class: "pop-split-row" }, tick,
          el("span", {}, el("b", { text: place.country ? `${place.name} · ${place.country}` : place.name }),
            el("i", { text: place.why }))));
      }

      go.addEventListener("click", async () => {
        go.disabled = true;
        go.textContent = "Splitting…";
        try {
          map.closePopup();
          applyMap(await api("/pins/split", "POST", { id: p.id, places: [...picked] }), true);
        } catch (err) {
          box.append(banner(err.message, "error"));
          go.disabled = false;
        }
      });
      box.append(go);
    }
  } catch (err) {
    box.append(banner(err.message, "error"));
  }

  node.append(box);
  button.disabled = false;
  button.textContent = "Break into places";
}

// --- something you want to be at ---------------------------------------------
//
// A place waits for you; Coachella does not. Naming one of these puts it on
// the map with the half that actually decides whether you go: when it runs,
// how you get in, and what you need to have done by now.

function eventBox() {
  const box = el("div", { class: "box eventbox" });
  const field = keepTyping(el("input", {
    type: "text", class: "event-input",
    placeholder: "Coachella, Burning Man, Carnival in Brazil…",
  }), "event");
  const said = el("div");

  const add = el("button", { class: "btn", text: "Look it up" });
  const go = async () => {
    // Enter reaches here as well as the button, so a second Enter while the
    // first lookup is out would otherwise pay for it twice.
    if (add.disabled) return;
    const text = field.value.trim();
    if (!text) return;
    add.disabled = true;
    add.textContent = "Looking it up…";
    clear(said);
    said.append(el("p", { class: "muted", text: `Finding out when ${text} runs and how you get in.` }));
    try {
      const out = await api("/events", "POST", { text });
      field.value = "";
      delete typed.event;
      clear(said);
      applyMap(out, true);
      // Said where it will be seen: applyMap rebuilds this box, and the line
      // went into the old one, which was no longer on the page.
      notice(`${out.added} is on the map. Open its pin for the dates.`);
    } catch (err) {
      clear(said);
      said.append(banner(err.message, "error"));
    }
    add.disabled = false;
    add.textContent = "Look it up";
  };
  add.addEventListener("click", go);
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });

  box.append(
    el("div", { class: "course-head" }, el("h3", { text: "Something you want to be at" })),
    el("p", { class: "muted", style: "margin:8px 0 0", text: "A festival, a race, an eclipse. We'll look up when it happens." }),
    el("div", { class: "row", style: "margin-top:12px" }, field, add),
    said
  );
  return box;
}

// --- which three to actually book ---------------------------------------------
//
// The ordering puts planned trips in sequence. This is the step before that:
// thirty-odd places typed into a list in a burst, and no sense of which is
// worth turning into a trip. Three, with a reason each, and a way to start.

function nextUpBox() {
  const box = el("div", { class: "box nextup" });
  const body = el("div");
  const n = (state.nextUp?.picks || []).length;

  const ask = el("button", {
    class: n ? "btn ghost" : "btn",
    text: n ? "Think again" : "Pick three",
  });
  ask.addEventListener("click", async () => {
    ask.disabled = true;
    ask.textContent = "Reading the list…";
    clear(body);
    body.append(el("p", { class: "muted", text: "Going through everywhere you said you wanted to go." }));
    try {
      const { nextUp } = await api("/places/next", "POST", {});
      state.nextUp = nextUp;
      draw();
    } catch (err) {
      clear(body);
      body.append(banner(err.message, "error"));
    }
    ask.disabled = false;
    ask.textContent = state.nextUp?.picks?.length ? "Think again" : "Pick three";
  });

  const draw = () => {
    clear(body);
    const up = state.nextUp;
    if (!up?.picks?.length) {
      body.append(el("p", { class: "muted", text: "The three places on your list most worth planning next." }));
      return;
    }

    if (up.reading) body.append(el("p", { class: "nextup-read", text: up.reading }));

    const list = el("ol", { class: "nextup-list" });
    for (const pick of up.picks) {
      const go = el("button", { class: "btn ghost small", text: "Plan this trip" });
      go.addEventListener("click", async () => {
        go.disabled = true;
        go.textContent = "Starting…";
        try {
          await startTripFor(pick.name);
        } catch (err) {
          go.disabled = false;
          go.textContent = "Plan this trip";
          list.append(banner(err.message, "error"));
        }
      });

      list.append(el("li", {},
        el("div", { class: "nextup-head" },
          el("b", { text: pick.name }),
          pick.when ? el("span", { class: "nextup-when", text: pick.when }) : null
        ),
        pick.why ? el("p", { class: "nextup-why", text: pick.why }) : null,
        pick.pairsWith
          ? el("p", { class: "nextup-pair", text: `Could go with ${pick.pairsWith}.` })
          : null,
        go
      ));
    }
    body.append(list);

    if (up.holdOff) {
      body.append(el("p", { class: "nextup-hold" },
        el("b", { text: "Not yet · " }), up.holdOff));
    }
  };

  draw();
  box.append(
    el("div", { class: "course-head" },
      el("h3", { text: "Where to go next" }),
      state.nextUp?.at
        ? el("span", { class: "course-total", text: `asked ${shortWhen(state.nextUp.at.slice(0, 7))}` })
        : null
    ),
    body,
    el("div", { class: "row", style: "margin-top:12px" }, ask)
  );
  return box;
}

/** Start planning a place that is only a pin so far. */
async function startTripFor(destination) {
  await planFrom({ destination });
}

// --- taking it back ----------------------------------------------------------
//
// Removing a place is one click, and now one right-click. It also takes the
// visit and everything logged there, which is too much to lose to a slip with
// no way back. The server keeps the last one; this is the way to ask for it.

// Said the way every other change with a way back is said: a message with
// Undo on it. It had its own bar at the bottom of the window, in the same
// place the messages appear, unannounced and looking like neither. Only the
// latest can be put back, so a newer one takes the older one's place.
let lastUndo = null;

export function offerUndo(what, where = "/pins/undelete") {
  lastUndo?.remove();
  lastUndo = notice(`Removed ${shortName(what)}.`, { actions: [["Undo", async () => {
    try {
      const back = await api(where, "POST", {});
      // A pin comes back with a map; a trip comes back with a list.
      if (back.pins) applyMap(back);
      else { await refresh(); renderAll(); }
      announce(`Put ${shortName(what)} back.`);
    } catch (err) {
      notice(err.message || "That could not be put back.", { kind: "error" });
    }
  }]] });
}

// --- right-click a place ------------------------------------------------------
//
// Getting rid of somewhere you no longer want to go meant flying the map to it,
// waiting, and finding Remove at the bottom of its popup. The list is where you
// are already looking when you decide, so the list is where it should happen.

export let openMenu = null;

export function closeMenu() {
  openMenu?.remove();
  openMenu = null;
}

// Anything that moves the page out from under the menu dismisses it, which is
// what every other context menu on the machine does.
document.addEventListener("click", closeMenu);
document.addEventListener("scroll", closeMenu, true);
window.addEventListener("resize", closeMenu);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

// The layers list shuts like a menu: Escape, or a click anywhere off it. The
// path is read rather than the target, which a toggle inside has already
// redrawn out of the page by the time the click gets here.
const shutLayers = () => { layersOpen = false; renderMapChrome(); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && layersOpen) shutLayers(); });
document.addEventListener("click", (e) => {
  if (layersOpen && !e.composedPath().some((n) => /** @type {HTMLElement} */ (n).classList?.contains("layers"))) shutLayers();
});

/** A small menu at the pointer. Items are [label, onPick] or a muted string. */
function showMenu(x, y, items) {
  closeMenu();
  const menu = el("div", { class: "ctx" });
  for (const item of items) {
    if (typeof item === "string") {
      menu.append(el("div", { class: "ctx-note", text: item }));
      continue;
    }
    const [label, pick, danger] = item;
    menu.append(el("button", {
      class: danger ? "ctx-item danger" : "ctx-item",
      text: label,
      onclick: (e) => { e.stopPropagation(); closeMenu(); pick(); },
    }));
  }
  // Placed after measuring, so a menu opened near an edge stays on screen.
  menu.style.visibility = "hidden";
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, window.innerWidth - box.width - 8)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - box.height - 8)}px`;
  menu.style.visibility = "";
  openMenu = menu;
}

// Only two kinds of pin are yours to delete: one you dropped or pasted, and a
// place you saved off the feed. The rest belong to a trip or to your taste, and
// the menu says so rather than offering a button that would be refused.
const canDelete = (p) => p.id.startsWith("pin:") || p.id.startsWith("card:");

function placeMenu(event, p) {
  event.preventDefault();
  const saved = p.id.startsWith("card:");

  if (!canDelete(p) && p.kind !== "home") {
    showMenu(event.clientX, event.clientY, [
      [`Make ${shortName(p.name)} home`, async () => {
        applyMap(await api("/home", "POST", { pinId: p.id }));
      }],
      p.id.startsWith("trip:") || p.id.startsWith("stay:")
        ? "Part of a trip — delete the trip to remove it"
        : "This one came from your taste, not the map",
    ]);
    return;
  }

  const items = [];
  if (p.kind === "home") {
    items.push(["Not home any more", async () => {
      applyMap(await api("/home", "DELETE"));
    }]);
    showMenu(event.clientX, event.clientY, items);
    return;
  }
  items.push([`Make ${shortName(p.name)} home`, async () => {
    applyMap(await api("/home", "POST", { pinId: p.id }));
  }]);

  showMenu(event.clientX, event.clientY, [
    ...items,
    [saved ? `Unpin ${shortName(p.name)}` : `Remove ${shortName(p.name)}`, async () => {
      try {
        applyMap(await api(`/pins/${encodeURIComponent(p.id)}`, "DELETE"));
        offerUndo(p.name);
      } catch (err) {
        showMenu(event.clientX, event.clientY, [err.message || "That could not be removed."]);
      }
    }, true],
  ]);
}

/**
 * Seal a popup's contents against the map underneath it.
 *
 * Leaflet guards popups already, but it does it by deciding, when a click
 * reaches the map, whether that click came from inside one - and it decides by
 * walking up from the clicked element looking for the popup.
 *
 * Which fails the moment a handler rebuilds the popup it lives in. "I've been
 * here" empties the box and draws a form in its place, so by the time the map
 * gets the click the button that was tapped is detached: the walk goes up an
 * orphaned fragment, finds nothing, and the map decides the click was its own.
 * Then it offers to drop a pin, having just thrown away the thing you tapped.
 *
 * On a mouse that is a nuisance. On a phone it made every button in a popup
 * useless, because almost all of them redraw.
 *
 * So the click is stopped at the popup rather than judged at the map. Leaflet
 * deliberately leaves `click` alone in disableClickPropagation - this is the
 * missing half, and it does not care whether anything is still attached.
 */
function sealPopup(node) {
  L.DomEvent.disableClickPropagation(node);
  L.DomEvent.disableScrollPropagation(node);
  L.DomEvent.on(node, "click", L.DomEvent.stopPropagation);
  return node;
}

function popupNode(p) {
  const kind = kindOf(KINDS, p);
  const node = el("div", { class: "pop" },
    pinShots(p),
    el("div", { class: "pop-kind", style: `--c:${regionColor(p)}` }, el("i"),
      p.region ? `${p.region} · ${kind.label}` : kind.label),
    el("div", { class: "pop-name", text: p.name }),
    p.subtitle && el("div", { class: "pop-sub", text: p.subtitle }),
    p.note && el("div", { class: "pop-note", text: p.note }),
    pinExperience(p),
    eventDetail(p),
    Number.isFinite(p.fromHome)
      ? el("div", { class: "pop-from-home", text:
          p.fromHome < SAME_PLACE_KM
            ? "Where you set out from"
            : `${far(p.fromHome)} from home` })
      : null,
    // Whether you have been is the first thing you want to say about a place
    // and the first thing you want to read, so it sits above the note editor
    // rather than under it where the popup's scroll was hiding it.
    p.kind === "stay" ? null : visitedBlock(p),
    p.kind === "stay" ? null : logBlock(p),
    pinNote(p)
  );

  const actions = el("div", { class: "pop-actions" });
  // A whole country isn't a destination yet; offer the places inside it.
  if (p.coarse) {
    actions.append(el("button", {
      text: "Break into places",
      onclick: (e) => breakApart(p, e.target, node),
    }));
  }
  if (p.tripId) actions.append(el("button", { text: "Open trip", onclick: () => openTripById(p.tripId) }));
  // A planned trip with somewhere to sleep has a route worth walking through.
  if (p.tripId && mapData.pins.filter((x) => x.kind === "stay" && x.tripId === p.tripId).length > 1) {
    actions.append(el("button", {
      text: focusTrip === p.tripId ? "Draw it again" : "Draw the route",
      onclick: () => {
        focusTrip = p.tripId;
        map.closePopup();
        renderMapChrome();
        drawPins(true); // fits to the trip, so the route opens on the map
      },
    }));
  }
  if (p.kind === "saved") {
    actions.append(
      el("button", {
        text: "Plan this trip",
        onclick: (e) => {
          // Twenty quiet seconds invited a second click, and each one started
          // its own trip and its own paid interview.
          const btn = e.currentTarget;
          if (btn.disabled) return;
          btn.disabled = true;
          btn.textContent = "Starting…";
          startTrip(p.slug).catch((err) => {
            btn.disabled = false;
            btn.textContent = "Plan this trip";
            node.append(el("div", { class: "pop-hint", text: err.message }));
          });
        },
      }),
      el("button", {
        text: "Unpin",
        onclick: async () => {
          const { signals } = await api("/feed/signal", "POST", { slug: p.slug, action: "cleared" });
          state.signals = signals;
          map.closePopup();
          applyMap(await api("/map"));
        },
      })
    );
  }
  // A place you added yourself could only be removed from here. Planning it
  // meant hoping "Pick three" chose it; a typo in its name was there for good.
  if (p.id.startsWith("pin:") && (p.kind === "want" || p.kind === "event") && !p.visited) {
    actions.append(el("button", {
      text: "Plan this trip",
      onclick: (e) => {
        const btn = e.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = "Starting…";
        startTripFor(p.name).catch((err) => {
          btn.disabled = false;
          btn.textContent = "Plan this trip";
          node.append(el("div", { class: "pop-hint", text: err.message }));
        });
      },
    }));
  }
  if (p.id.startsWith("pin:")) {
    actions.append(el("button", {
      text: "Rename",
      onclick: () => {
        const nameEl = node.querySelector(".pop-name");
        if (!nameEl || nameEl.querySelector("input")) return;
        const input = el("input", { class: "pop-rename", value: p.name, maxlength: "160", "aria-label": "Name" });
        let done = false;
        const finish = async (keep) => {
          if (done) return;
          done = true;
          const next = input.value.trim();
          if (!keep || !next || next === p.name) { nameEl.textContent = p.name; return; }
          try {
            const data = await api(`/pins/${encodeURIComponent(p.id)}/name`, "POST", { name: next });
            p.name = next;
            nameEl.textContent = next;
            applyMap(data);
            mapMarkers.get(p.id)?.openPopup(); // redrawing closed it
            announce(`Renamed to ${next}.`);
          } catch (err) {
            nameEl.textContent = p.name;
            node.append(el("div", { class: "pop-hint", text: err.message }));
          }
        };
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); finish(true); }
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
        });
        input.addEventListener("blur", () => finish(true));
        clear(nameEl).append(input);
        input.focus();
        input.select();
      },
    }));
    actions.append(el("button", {
      text: "Remove",
      onclick: async () => {
        map.closePopup();
        applyMap(await api(`/pins/${encodeURIComponent(p.id)}`, "DELETE"));
        offerUndo(p.name);
      },
    }));
  }
  if (actions.childElementCount) node.append(actions);

  node.append(el("div", {
    class: "pop-hint",
    text: p.fromTaste ? "From the places you listed on the Taste screen." : "Drag the pin if it's in the wrong place.",
  }));

  return sealPopup(node);
}

/**
 * A pin's name, beside it.
 *
 * Leaflet places a tooltip by measuring it, and it measures each one straight
 * after putting it on the page, so every label forced the whole page to be laid
 * out again: about 280ms of a frozen window for fifty-odd pins as the map
 * opened. These only ever sit to the right of their pin, so the stylesheet
 * centres them on it (translate: 0 -50%) and nothing needs measuring.
 */
let PinLabel = null;
const pinLabel = (options) => new (PinLabel ||= L.Tooltip.extend({
  _setPosition(pos) {
    L.DomUtil.addClass(this._container, "leaflet-tooltip-right");
    L.DomUtil.setPosition(this._container, pos.add(L.point(this.options.offset)).add(this._getAnchor()));
  },
}))(options);

export function drawPins(fit) {
  // The map is drawn the first time it is opened, not at launch, so a pin
  // placed from elsewhere before then waits for renderMap to fetch it.
  if (!mapLayer) return;
  mapLayer.clearLayers();
  mapMarkers = new Map();
  const visible = mapData.pins.filter(pinShown);

  // The route between a trip's basecamps, drawn under the pins.
  const stays = new Map();
  for (const p of visible) {
    if (p.kind !== "stay") continue;
    if (!stays.has(p.tripId)) stays.set(p.tripId, []);
    stays.get(p.tripId).push(p);
  }
  for (const [tripId, list] of stays) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.order - b.order);
    if (tripId === focusTrip) {
      drawTripRoute(list);
      continue;
    }
    L.polyline(list.map((p) => [p.lat, p.lng]), {
      color: KINDS.trip.color,
      weight: 2,
      opacity: 0.6,
      dashArray: "1 7",
      lineCap: "round",
      interactive: false,
    }).addTo(mapLayer);
  }

  if (journeyOn) drawJourney();
  if (courseOn) drawCourse();
  else courseLayer?.clearLayers(); // hiding it has to take the drawing with it

  // As the map opens the pins drop in one after another, west to east, the
  // whole run held to about 0.7s however many there are.
  const arriving = pinsArrive && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  pinsArrive = false;
  const arrivalOrder = arriving
    ? new Map([...visible].sort((a, b) => a.lng - b.lng).map((p, i) => [p.id, i]))
    : null;
  const arrivalGap = Math.min(45, 700 / Math.max(1, visible.length));

  for (const p of visible) {
    const { size, z } = kindOf(KINDS, p);
    const arriveAt = arriving ? arrivalOrder.get(p.id) * arrivalGap : null;
    const marker = L.marker([p.lat, p.lng], {
      icon: pinIcon(p, Boolean(focusTrip) && p.tripId === focusTrip, arriveAt),
      draggable: true,
      riseOnHover: true,
      alt: p.name,
      zIndexOffset: z,
    });
    // Built on first open rather than for all fifty-odd pins up front, and then
    // kept. Leaflet calls a content function again every time it re-lays out a
    // popup - which a page scroll is enough to cause - and rebuilding the node
    // threw away any half-filled form inside it. One node per marker survives
    // that; the markers themselves are rebuilt whenever the data changes.
    let popNode = null;
    // Taller than it was: a place can now carry a visit and a list of what you
    // did there, and 300px put all of that below the fold.
    // A popup had no way out: the only thing that dismissed one was clicking
    // the map, and clicking the map offers to drop a pin, so closing it always
    // left a form you had not asked for.
    marker.bindPopup(() => (popNode ||= popupNode(p)), { closeButton: true, maxWidth: 300, maxHeight: 460 });
    marker.bindTooltip(pinLabel({
      permanent: true,
      direction: "right",
      offset: [size / 2 + 6, 0],
      opacity: 1,
      className: p.kind === "stay" ? "pin-label stay-label" : "pin-label",
    }).setContent(el("span", { text: p.name })));
    // Labels hide when zoomed out; hovering a pin still shows its name.
    marker.on("mouseover", () => marker.getTooltip()?.getElement()?.classList.add("hover"));
    marker.on("mouseout", () => marker.getTooltip()?.getElement()?.classList.remove("hover"));
    marker.on("dragend", async () => {
      const { lat, lng } = marker.getLatLng().wrap();
      applyMap(await api("/pins/move", "POST", { id: p.id, lat, lng }));
    });
    marker.addTo(mapLayer);
    // Its name follows it in, once the pin has landed.
    if (arriving) {
      const tip = marker.getTooltip()?.getElement();
      tip?.style.setProperty("--pin-delay", `${Math.round(arriveAt)}ms`);
      tip?.classList.add("pin-label-arrive");
    }
    mapMarkers.set(p.id, marker);
  }

  syncLabels();
  if (fit) fitTo(visible);
}

// Fitting bounds into a container smaller than its padding maxes out the zoom.
function hasRoomToFit() {
  const { x, y } = map.getSize();
  return x > 200 && y > 200;
}

function fitTo(pins) {
  map.invalidateSize();
  if (!hasRoomToFit()) {
    deferredFit = pins;
    return;
  }
  fillWidthMinZoom();
  const focused = focusTrip ? pins.filter((p) => p.tripId === focusTrip) : [];
  const target = focused.length ? focused : pins;
  if (!target.length) return map.setView([30, 10], map.getMinZoom());
  if (target.length === 1) return map.setView([target[0].lat, target[0].lng], focused.length ? 8 : 5);
  map.fitBounds(L.latLngBounds(target.map((p) => [p.lat, p.lng])), {
    paddingTopLeft: [60, 80], // clear of the legend
    paddingBottomRight: [60, 60],
    maxZoom: 9,
  });
}

async function onMapClick(e) {
  const { lat, lng } = e.latlng.wrap();

  if (pending) {
    const target = pending;
    pending = null;
    applyMap(await api("/pins/move", "POST", { id: target.id, lat, lng }));
    return;
  }

  const name = el("input", { type: "text", placeholder: "What's here?", "aria-label": "Place name" });
  const note = el("input", { type: "text", placeholder: "Note (optional)", "aria-label": "Note" });
  let kind = "want";
  const kinds = el("div", { class: "choices", role: "group", "aria-label": "Kind of pin" });
  for (const k of ["want", "been"]) {
    const b = el("button", { class: k === kind ? "on" : "", text: KINDS[k].label, "aria-pressed": String(k === kind) });
    b.addEventListener("click", () => {
      kind = k;
      for (const other of kinds.children) {
        other.classList.toggle("on", other === b);
        other.setAttribute("aria-pressed", String(other === b));
      }
    });
    kinds.append(b);
  }
  // Taking something away is "Remove" everywhere it can be undone, and
  // putting a place on the map is "Add": it was Pin it, Drop pin and Add to
  // bucket list for one act, and Delete, Remove and Forget for the other.
  const drop = el("button", { class: "btn", text: "Add to the map" });
  const form = el("div", { class: "pop pop-form" },
    el("div", { class: "pop-kind", text: `${lat.toFixed(3)}, ${lng.toFixed(3)}` }),
    name, kinds, note, drop
  );
  // Leaflet's keyboard handler would otherwise read "+" and "-" typed here as zoom.
  L.DomEvent.on(form, "keydown", L.DomEvent.stopPropagation);

  const popup = L.popup({ closeButton: false, maxWidth: 260 }).setLatLng(e.latlng).setContent(sealPopup(form)).openOn(map);
  setTimeout(() => name.focus(), 50);

  const submit = async () => {
    if (drop.disabled) return; // Enter twice is one pin, not two requests racing the duplicate check
    if (!name.value.trim()) return name.focus();
    drop.disabled = true;
    try {
      const out = await makePin(
        { name: name.value, note: note.value, kind, lat, lng },
        (q) => askInline(form, q),
      );
      if (!out.made) { drop.disabled = false; return; }
      map.closePopup(popup);
      applyMap(out.map);
    } catch (err) {
      drop.disabled = false;
      // One line saying what went wrong, not a new one per attempt.
      const hint = form.querySelector(".pop-hint") || form.appendChild(el("div", { class: "pop-hint", role: "alert" }));
      hint.textContent = err.message;
    }
  };
  drop.addEventListener("click", submit);
  for (const input of [name, note]) input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") submit(); });
}

export function renderMapChrome() {
  $("#map").classList.toggle("placing", Boolean(pending));

  const legend = clear($("#map-legend"));

  // Where you have been, and where you are still going, as a way of looking
  // at the whole map - not as two more kinds to toggle among the others.
  const beenTally = bucketTally(mapData.pins);
  if (beenTally.been || beenTally.toGo) {
    const views = el("div", { class: "map-views", role: "group", "aria-label": "Show" });
    for (const [view, label, n] of [["all", "Everything", null], ["been", "Been", beenTally.been], ["bucket", "Bucket list", beenTally.toGo]]) {
      // A view with nothing in it is left out rather than shown greyed with a 0.
      if (n === 0) continue;
      const on = effectiveView() === view;
      const b = el("button", { type: "button", class: on ? "on" : "", "aria-pressed": String(on) },
        label, n === null ? null : el("span", { text: String(n) }));
      b.addEventListener("click", () => {
        setMapView(view);
        renderMapChrome();
        drawPins(false);
      });
      views.append(b);
    }
    legend.append(views);
  }

  // The kinds, the regions and the journey are layers: switched on and off now
  // and then, and read as a key the rest of the time. In a row of their own
  // they ran to two lines over the top of the map, so they fold under one button.
  const layers = el("div", { class: "layers-menu", role: "group", "aria-label": "Layers" });
  let hidden = 0;
  const row = (label, n, swatch, off, onclick, title) => {
    const b = el("button", { type: "button", class: off ? "off" : "", "aria-pressed": String(!off), title },
      el("i", { class: "tick", "aria-hidden": "true" }), swatch, label, n === null ? null : el("span", { text: String(n) }));
    b.addEventListener("click", onclick);
    layers.append(b);
  };
  const redraw = () => { renderMapChrome(); drawPins(false); };

  const counts = {};
  for (const p of mapData.pins) counts[p.kind] = (counts[p.kind] || 0) + 1;
  for (const [k, def] of Object.entries(KINDS)) {
    if (!counts[k]) continue;
    const off = hiddenKinds.has(k);
    if (off) hidden++;
    row(def.label, counts[k], el("i", { class: `key key-${def.shape}` }), off, () => {
      if (hiddenKinds.has(k)) hiddenKinds.delete(k);
      else hiddenKinds.add(k);
      redraw();
    }, `${off ? "Show" : "Hide"} ${def.label.toLowerCase()}`);
  }
  // Colour groups by part of the world, so the regions on the map get their own list.
  const byRegion = {};
  for (const p of mapData.pins) {
    if (p.kind === "stay" || !p.region) continue; // basecamps sit inside a trip's own colour
    byRegion[p.region] = (byRegion[p.region] || 0) + 1;
  }
  const regions = Object.keys(byRegion).sort((a, b) => byRegion[b] - byRegion[a]);
  if (regions.length > 1) {
    layers.append(el("div", { class: "layers-head", text: "Regions" }));
    for (const name of regions) {
      const off = hiddenRegions.has(name);
      if (off) hidden++;
      row(name, byRegion[name], el("i", { style: `background:${REGIONS[name] || REGIONS.Elsewhere}` }), off, () => {
        if (hiddenRegions.has(name)) hiddenRegions.delete(name);
        else hiddenRegions.add(name);
        redraw();
      }, `${off ? "Show" : "Hide"} ${name}`);
    }
  }
  const stops = journeyStops();
  if (stops.length >= 2) {
    layers.append(el("div", { class: "layers-head", text: "Journey" }));
    row(`Draw my journey · ${stops.length} stops`, null, null, !journeyOn, () => { setJourneyOn(!journeyOn); redraw(); });
  }
  if (hidden) {
    layers.append(el("button", { type: "button", class: "clear-focus", text: "Show every layer", onclick: () => {
      hiddenKinds.clear();
      hiddenRegions.clear();
      redraw();
    } }));
  }

  if (layers.childElementCount) {
    const open = el("button", { type: "button", class: "layers-toggle", "aria-expanded": String(layersOpen) },
      "Layers", hidden ? el("span", { text: `${hidden} hidden` }) : null, el("i", { class: "caret", "aria-hidden": "true" }));
    open.addEventListener("click", () => { layersOpen = !layersOpen; renderMapChrome(); });
    legend.append(el("div", { class: "layers" }, open, layersOpen ? layers : null));
  }

  if (focusTrip) {
    legend.append(el("button", {
      type: "button",
      class: "clear-focus",
      text: "Show everything",
      onclick: () => { focusTrip = null; renderMapChrome(); drawPins(true); },
    }));
  }
  legend.hidden = !legend.childElementCount;

  const bannerSlot = clear($("#map-banner"));
  if (pending) {
    bannerSlot.append(el("div", { class: "banner warn" },
      "Click the map where ", el("b", { text: pending.name }), " belongs. ",
      el("button", { class: "btn ghost", text: "Cancel", style: "font-size:12px;padding:2px 10px;margin-left:6px",
        onclick: () => { pending = null; renderMapChrome(); } })
    ));
  }

  $("#map-hint").hidden = mapData.pins.some((p) => p.kind !== "home");
  // Folded, the tools still say when something in them needs you.
  const waiting = (mapData.unplaced || []).length;
  $("#map-tools > summary .muted").textContent = waiting
    ? ` · ${plural(waiting, "place", "places")} not on the map yet`
    : " · find places, read your map, events, what to book next";

  renderAsk();
  renderInsight();

  const side = clear($("#map-side"));

  // Things that happen rather than places that are.
  side.append(eventBox());

  // Thirty-four places you want to go, and this is the thing to read first.
  if (mapData.pins.some((p) => p.kind === "want")) side.append(nextUpBox());

  side.append(el("div", { class: "row", style: "margin-bottom:14px" },
    el("button", {
      class: "btn ghost",
      text: pasteOpen.want ? "Close the list" : "Paste places you want to go",
      onclick: () => { pasteOpen.want = !pasteOpen.want; renderMapChrome(); },
    }),
    // The map had no way out of the app at all. One file, no network, no script:
    // it opens anywhere and shows the same colours it does here.
    mapData.pins.some((p) => p.kind !== "stay")
      ? shareButton("/api/map/export.html", "where-im-going.html", "Share the map")
      : null,
    mapData.pins.some((p) => p.kind !== "stay")
      ? pdfButton("/api/map/export.html?preview=1", "where-im-going.pdf", { landscape: true, label: "Map as PDF" })
      : null,
    // The course is a drawing on the map, so its switch belongs with the map.
    (state.tripOrder?.ranked || []).length > 1
      ? el("button", {
          class: courseOn ? "btn" : "btn ghost",
          text: courseOn ? "Hide the course" : "Chart a course",
          onclick: async () => {
            setCourseOn(!courseOn);
            if (!courseOn) { renderMapChrome(); drawPins(false); return; }
            course.at = 0;
            // Show the panel saying it is working before the search returns,
            // rather than leaving the button looking dead.
            renderMapChrome();
            await loadCourse();
            renderMapChrome();
            drawPins(false);
          },
        })
      : null
  ));

  if (courseOn) side.append(coursePanel());
  if (pasteOpen.want) {
    // The import answers with the new map, but fetch it fresh so nothing drifts.
    side.append(pasteBox("want", async () => { pasteOpen.want = false; applyMap(await api("/map"), true); }));
  }

  if (mapData.unplaced.length) {
    const box = el("div", { class: "box" }, el("h3", { text: `Not on the map yet · ${mapData.unplaced.length}` }));
    const here = mapData.unplaced.map((p) => p.id);
    // Anything pinned since the last render starts ticked, and a pin that has been
    // placed in the meantime stops counting.
    for (const id of here) if (!unplacedPicked.has(id)) unplacedPicked.add(id);
    for (const id of [...unplacedPicked]) if (!here.includes(id)) unplacedPicked.delete(id);

    const rows = [];
    const locate = mapData.hasKey ? el("button", { class: "btn ghost" }) : null;
    const all = el("input", { type: "checkbox", class: "tick" });

    const sync = () => {
      const n = unplacedPicked.size;
      all.checked = n === here.length;
      all.indeterminate = n > 0 && n < here.length;
      for (const { id, box: tick } of rows) tick.checked = unplacedPicked.has(id);
      if (locate) {
        locate.disabled = n === 0;
        locate.textContent = n === 0 ? "Nothing ticked" : n === here.length ? "Place them automatically" : `Place ${n} automatically`;
      }
    };

    all.addEventListener("change", () => {
      if (all.checked) here.forEach((id) => unplacedPicked.add(id));
      else unplacedPicked.clear();
      sync();
    });

    if (locate) box.append(el("label", { class: "tick-all" }, all, el("span", { text: "Select all" })));

    if (locate) {
      locate.addEventListener("click", async () => {
        const ids = [...unplacedPicked];
        locate.disabled = true;
        locate.textContent = "Placing…";
        try {
          const res = await api("/map/locate", "POST", { ids });
          applyMap(res, true);
          if (res.unknown.length)
            $("#map-banner").append(banner(`Couldn't place ${res.unknown.join(", ")} — too vague. Place those by hand.`, "warn"));
        } catch (err) {
          sync();
          box.append(banner(err.message, "error"));
        }
      });
      box.append(el("div", { class: "row", style: "margin-bottom:10px" }, locate));
    }

    for (const p of mapData.unplaced) {
      const tick = el("input", { type: "checkbox", class: "tick" });
      tick.addEventListener("change", () => {
        if (tick.checked) unplacedPicked.add(p.id);
        else unplacedPicked.delete(p.id);
        sync();
      });
      rows.push({ id: p.id, box: tick });
      const row = el("div", { class: "kv unplaced-row" },
        locate && el("label", { class: "tick-wrap" }, tick),
        el("span", { style: "flex:1" },
          el("b", { text: p.name }),
          el("span", { text: p.experience || p.subtitle || kindOf(KINDS, p).label })),
        el("button", {
          class: "btn ghost", text: "Suggest somewhere", style: "font-size:11px;padding:2px 8px",
          onclick: (e) => offerSuggestions(p, e.target, row),
        }),
        el("button", {
          class: "btn ghost", text: "Place by hand", style: "font-size:11px;padding:2px 8px",
          onclick: () => {
            pending = p;
            renderMapChrome();
            $("#map").scrollIntoView({ behavior: glide(), block: "center" });
          },
        }),
        // Somewhere you have no intention of placing shouldn't sit here forever
        // being offered suggestions. Only the two kinds that are yours to remove
        // from the map: the same rule the pin popup already follows.
        removableFromMap(p) && el("button", {
          class: "btn danger", text: "Remove", style: "font-size:11px;padding:2px 8px",
          onclick: async (e) => {
            e.target.disabled = true;
            try {
              unplacedPicked.delete(p.id);
              applyMap(await api(`/pins/${encodeURIComponent(p.id)}`, "DELETE"));
            } catch (err) {
              e.target.disabled = false;
              row.append(banner(err.message, "error"));
            }
          },
        })
      );
      box.append(row);
    }
    sync();
    side.append(box);
  }

  if (!mapData.pins.length && !mapData.unplaced.length) {
    const blank = el("div", { class: "empty" },
      el("p", { text: state.profile.derived
        ? "Nothing on the map yet. Pin destinations from the feed, plan a trip, log one you've taken, or click anywhere on the map."
        : "Nothing on the map yet. Tell it what you love and it starts recommending places — or click anywhere on the map to drop a pin yourself." })
    );
    // Unless the "Start here" card is up, which is already saying this and
    // saying it better; two of the same button is worse than one.
    if (!state.profile.derived && welcomeMark() !== "open") {
      blank.append(el("button", { class: "btn", text: "Start with your taste", onclick: beginTaste }));
    }
    side.append(blank);
    return;
  }

  // Your places first: what you are looking for is somewhere you put on the
  // map, and finding it meant scrolling past six other boxes to a search box
  // at the bottom. Search, then anything to tidy, then the bucket list, then
  // everywhere else - and only after them, the tools for adding more.
  const groups = el("div", { class: "pin-groups" });
  const bucket = el("div");
  const hunt = el("input", {
    type: "search", class: "pin-hunt", placeholder: "Find a place, or something in a note…",
    value: placeFilter, autocomplete: "off", spellcheck: "false",
  });
  const tally = el("span", { class: "pin-hunt-tally muted" });

  const draw = () => {
    clear(groups);
    const needle = placeFilter.trim().toLowerCase();
    let shown = 0, total = 0;

    clear(bucket);
    const list = bucketBox(needle);
    if (list) bucket.append(list.box);
    shown += list?.shown || 0;
    total += list?.total || 0;

    for (const [k, def] of Object.entries(KINDS)) {
      if (k === "stay") continue; // shown on the map beside their trip
      // What is on the bucket list is listed there, once.
      const all = mapData.pins.filter((p) => p.kind === k && !onBucketList(p));
      total += all.length;
      const members = all.filter((p) => placeMatches(p, needle));
      if (!members.length) continue;
      shown += members.length;
      group(k, def, members);
    }

    clear(tally);
    if (needle) {
      tally.textContent = shown
        ? `${shown} of ${total}`
        : "nothing by that name, or in a note";
    }
  };

  function group(k, def, members) {
    const box = el("div", { class: "pin-group" }, el("h3", { text: def.label }));
    for (const p of members) {
      const been = p.visited ? monthLabel(p.visited.on) : "";
      const logs = p.logs?.length || 0;
      const row = el("div", { class: "pin-row" },
        el("i", { style: `background:${regionColor(p)}` }),
        el("span", { class: "name", text: p.name }),
        // One line under the name, whatever it has to say: been, when, and how
        // much you logged there. The grid places two columns, so these share a
        // single cell rather than spilling into the one holding the dot.
        el("div", { class: "pin-meta" },
          p.visited
            ? el("span", { class: "pin-been", text: been ? `Been · ${been}` : "Been" })
            : pinSaying(p),
          logs ? el("span", { class: "pin-logs", text: `${logs} logged` }) : null
        )
      );
      // Right-click, or long-press on a touchscreen, to get rid of it.
      row.addEventListener("contextmenu", (e) => placeMenu(e, p));
      row.addEventListener("click", () => focusPin(p.id));
      box.append(row);
    }
    groups.append(box);
  }

  hunt.addEventListener("input", () => { setPlaceFilter(hunt.value); draw(); });
  // Escape clears it rather than leaving you to select and delete.
  hunt.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { setPlaceFilter(""); hunt.value = ""; draw(); }
  });
  draw();

  side.prepend(
    el("label", { class: "pin-hunt-row" }, hunt, tally),
    tidyBox() || "",
    bucket,
    groups
  );
}

/** Does a place answer to what was typed - its name, your note, or what you want to do there? */
const placeMatches = (p, needle) =>
  !needle || [p.name, p.yourNote, p.experience].some((x) => String(x || "").toLowerCase().includes(needle));

/**
 * The line under a place's name. Your own note was the one thing never shown:
 * a place you dropped yourself has no subtitle, so the line was blank and the
 * note sat at the bottom of its popup.
 */
function pinSaying(p) {
  if (p.experience) return el("span", { class: "pin-wants", text: p.experience });
  if (p.yourNote) return el("span", { class: "pin-note", text: p.yourNote });
  return el("span", { class: "muted", text: p.subtitle || "" });
}

// Pairs you have said are two different places, so they are not offered again.
const keptApart = new Set((() => { try { return JSON.parse(localStorage.getItem("pf-kept-apart") || "[]"); } catch { return []; } })());
const keepApart = (key) => {
  keptApart.add(key);
  try { localStorage.setItem("pf-kept-apart", JSON.stringify([...keptApart])); } catch {}
};

/**
 * Things worth tidying, said once, only when there are any: names typed all
 * in lowercase, and places that look like the same place twice.
 */
function tidyBox() {
  const lower = mapData.pins.filter((p) => p.id.startsWith("pin:") && p.name.split(",").some((part) => /[a-z]/.test(part) && part === part.toLowerCase()));
  const pairs = (mapData.lookalikes || []).filter((x) => !keptApart.has(`${x.a.id}|${x.b.id}`));
  if (!lower.length && !pairs.length) return null;

  const box = el("div", { class: "box tidy" });
  if (lower.length) {
    const fix = el("button", { class: "btn ghost small", text: "Tidy capitals" });
    fix.addEventListener("click", async () => {
      fix.disabled = true;
      try {
        const out = await api("/pins/tidy-names", "POST");
        announce(`Tidied ${plural(out.changed, "name", "names")}.`);
        applyMap(out);
      } catch (err) { fix.disabled = false; report(err); }
    });
    box.append(el("div", { class: "tidy-row" },
      el("span", { text: `${plural(lower.length, "place is", "places are")} written in lowercase — “${lower[0].name}”${lower.length > 1 ? " and more" : ""}.` }),
      fix));
  }
  for (const x of pairs) {
    // Either can go when both are yours; which is the better name is yours to say.
    const remove = (pin) => {
      const b = el("button", { class: "btn ghost small", text: `Remove “${pin.name}”` });
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          applyMap(await api(`/pins/${encodeURIComponent(pin.id)}`, "DELETE"));
          offerUndo(pin.name);
        } catch (err) { b.disabled = false; report(err); }
      });
      return b;
    };
    const keep = el("button", { class: "linklike", text: "They're different" });
    keep.addEventListener("click", () => { keepApart(`${x.a.id}|${x.b.id}`); renderMapChrome(); });
    box.append(el("div", { class: "tidy-row" },
      el("span", { text: `“${x.a.name}” looks like “${x.b.name}”${x.b.kind === "trip" ? ", a trip you're planning" : ""}.` }),
      remove(x.a), x.b.id.startsWith("pin:") ? remove(x.b) : null, keep));
  }
  return box;
}

/**
 * The bucket list: everywhere still to go, to be ticked off.
 *
 * Ticking one off says you have been - the same record as "I've been here" in
 * its popup, without a month, which can be added there later. It leaves the
 * list and gets its tick on the map; the line above says so, with a way back.
 * The name goes to the place on the map, and your note sits under it.
 */
let lastTicked = null;
function bucketBox(needle = "") {
  const all = mapData.pins.filter(onBucketList).sort((a, b) => a.name.localeCompare(b.name));
  const pins = all.filter((p) => placeMatches(p, needle));
  const { been, toGo } = bucketTally(mapData.pins);
  if (!been && !toGo) return null;
  if (needle && !pins.length) return { box: null, shown: 0, total: all.length };

  const box = el("div", { class: "bucket" });
  const total = been + toGo;
  box.append(el("div", { class: "bucket-head" },
    el("h3", { text: "Bucket list" }),
    // "Been to 0 places" over an empty bar is a scoreboard reading nil. Until
    // there is one, it is a list of where to go.
    el("span", { class: "muted", text: been
      ? `Been to ${plural(been, "place", "places")} · ${plural(toGo, "place", "places")} to go`
      : `${plural(toGo, "place", "places")} to go · tick one off once you've been` })));
  if (been) {
    box.append(el("div", { class: "bucket-bar", role: "img", "aria-label": `${been} of ${total} been` },
      el("i", { style: `width:${Math.round((been / total) * 100)}%` })));
  }

  const said = el("p", { class: "bucket-said muted" });
  if (lastTicked) {
    const { id, name } = lastTicked;
    said.append(`Ticked off ${name}. `, el("button", { class: "linklike", text: "Undo", onclick: async () => {
      lastTicked = null;
      try { applyMap(await api(`/pins/${encodeURIComponent(id)}/visited`, "DELETE")); }
      catch (err) { report(err); }
    } }),
    // Somewhere ticked off is a trip taken, and the trip log is what every
    // recommendation reads - but nothing led from one to the other, so
    // "Taken" stayed empty however much of the list was done.
    " · ", el("button", { class: "linklike", text: "Log how it went", onclick: () => {
      lastTicked = null;
      openPastForm({ destination: name });
    } }));
  }
  box.append(said);

  if (!all.length) {
    box.append(el("p", { class: "muted", text: "Nothing left on it. Pin somewhere new and it starts again." }));
    return { box, shown: 0, total: 0 };
  }

  const SHORT = 12;
  const list = el("ul", { class: "bucket-list" });
  const drawList = (showAll) => {
    clear(list);
    for (const p of showAll || needle ? pins : pins.slice(0, SHORT)) {
      const tick = el("input", { type: "checkbox", "aria-label": `Been to ${p.name}` });
      tick.addEventListener("change", async () => {
        tick.disabled = true;
        try {
          const data = await api(`/pins/${encodeURIComponent(p.id)}/visited`, "POST", {});
          lastTicked = { id: p.id, name: p.name };
          announce(`Ticked off ${p.name}.`);
          applyMap(data);
        } catch (err) {
          tick.checked = false;
          tick.disabled = false;
          report(err);
        }
      });
      const note = p.yourNote || p.experience;
      list.append(el("li", {},
        tick,
        el("i", { class: "bucket-dot", style: `background:${regionColor(p)}` }),
        el("div", { class: "bucket-what" },
          el("button", { class: "bucket-name", text: p.name, title: "Show it on the map", onclick: () => focusPin(p.id) }),
          note ? el("span", { class: "bucket-note", text: note }) : null),
        el("span", { class: "muted bucket-kind", text: kindOf(KINDS, p).label })));
    }
    if (!showAll && !needle && pins.length > SHORT) {
      list.append(el("li", {}, el("button", { class: "linklike", text: `Show all ${pins.length}`, onclick: () => drawList(true) })));
    }
  };
  drawList(false);
  box.append(list);
  return { box, shown: pins.length, total: all.length };
}

export async function renderMap() {
  renderFirstRun();
  if (!window.L) {
    clear($("#map-banner")).append(banner("The map library didn't load. Run npm install, then restart the server.", "error"));
    return;
  }
  ensureMap();
  try {
    const data = await api("/map");
    // Coming back to a map that has not changed - same pins, same trip in
    // focus - leaves it as it was, where it was. Every visit used to rebuild
    // every marker and fit the view again: 130 ms a switch on a store of 47
    // pins and 13 plans, and the place you had zoomed to was lost.
    const said = JSON.stringify(data);
    if (said === lastDrawn.data && focusTrip === lastDrawn.focus && mapData) return;
    lastDrawn = { data: said, focus: focusTrip };
    pinsArrive = true;
    applyMap(data, true);
  } catch (err) {
    clear($("#map-banner")).append(banner(err.message, "error"));
  }
}

$("#map-fit").addEventListener("click", () => {
  if (!map || !mapData) return;
  focusTrip = null;
  renderMapChrome();
  drawPins(true);
});


/** Assign focusTrip from another module. */
export function setFocusTrip(value) { focusTrip = value; }
