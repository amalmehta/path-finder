// course: moved out of app.js, which it still shares state and helpers with.
import { el, $, clear } from "./dom.js";
import { shortName, plural, shortWhen } from "./lib.js";
import { KINDS, courseLayer, far, mapData, mapLayer, renderMapChrome } from "./map.js";
import { api, icon, state } from "./app.js";

// --- the journey, drawn ------------------------------------------------------

export let journeyOn = false;
export let courseOn = false;
// What is typed into the place finder, kept across repaints.
export let placeFilter = "";

// Logged trips that have both a date and a place on the map, oldest first.
export function journeyStops() {
  return (mapData?.pins || [])
    .filter((p) => p.id.startsWith("past:") && p.when)
    .sort((a, b) => a.when.localeCompare(b.when));
}

// A gentle arc, so legs sharing a corridor don't lie on top of each other.
function arcPoints(from, to, bend = 0.16) {
  const control = [
    (from.lat + to.lat) / 2 + (to.lng - from.lng) * bend,
    (from.lng + to.lng) / 2 - (to.lat - from.lat) * bend,
  ];
  const points = [];
  for (let t = 0; t <= 1.0001; t += 0.04) {
    const u = 1 - t;
    points.push([
      u * u * from.lat + 2 * u * t * control[0] + t * t * to.lat,
      u * u * from.lng + 2 * u * t * control[1] + t * t * to.lng,
    ]);
  }
  return points;
}

// --- charting a course ------------------------------------------------------
//
// The ordering says which trips matter. It takes no view on the route, and
// sorting by date gives one that cannot actually be flown: three of its legs
// started before you were home from the leg before. So the course is searched
// on the server instead - beam search over the orders, costing every leg by
// distance, by how far the trip's character jumps, and by months spent waiting
// for a season to open - and drawn here.
//
// Two controls do the real work. Where you are leaving from changes the whole
// shape of the answer, and how many stops you want changes the question: all
// nine is "what order", four is "which four", and only the second of those
// leaves the search enough room for a trip's character to decide anything.

// Closer than this and the two stops are the same place, not a leg: both
// Lofoten plans hinge on Bodo, so they share a pin and "0 km" reads as a bug.
export const SAME_PLACE_KM = 5;

const COURSE_KEY = "path_finder.course";
export const course = { startId: null, stops: null, at: 0, playing: false };
let courseData = null;
let courseLoading = false;

try {
  const saved = JSON.parse(localStorage.getItem(COURSE_KEY) || "null");
  if (saved && typeof saved.startId === "string") course.startId = saved.startId;
  if (saved && Number.isFinite(saved.stops)) course.stops = saved.stops;
} catch {}

const saveCourse = () => {
  try {
    localStorage.setItem(COURSE_KEY, JSON.stringify({ startId: course.startId, stops: course.stops }));
  } catch {}
};

/** Re-run the search. Every control change lands here. */
export async function loadCourse() {
  courseLoading = true;
  try {
    const q = new URLSearchParams();
    if (course.startId) q.set("from", course.startId);
    if (course.stops) q.set("stops", String(course.stops));
    const data = await api(`/trips/course${q.toString() ? `?${q}` : ""}`);
    courseData = data;
    if (!course.stops) course.stops = data.course.maxStops;
    course.at = Math.min(course.at, courseLegs().length);
  } catch (err) {
    courseData = { error: err.message || "The course could not be worked out." };
  } finally {
    courseLoading = false;
  }
}

const courseLegs = () => courseData?.course?.legs || [];
const courseHead = () => courseData?.course?.head || null;

// Everything up to `at` is travelled; the rest is still ahead, and drawn as such.
export function drawCourse() {
  courseLayer?.clearLayers();
  const legs = courseLegs();
  if (!legs.length) return;
  const at = Math.max(0, Math.min(course.at, legs.length));

  legs.forEach((leg, i) => {
    const done = i < at;
    const line = L.polyline(arcPoints(leg.from, leg.to, 0.14), {
      className: done ? "journey-leg course-leg" : "course-leg ahead",
      color: leg.slipped ? "#c1736a" : leg.permits ? KINDS.saved.color : KINDS.trip.color,
      weight: done ? 2.8 : 1.6,
      opacity: done ? 0.95 : 0.3,
      dashArray: done ? null : "2 6",
      interactive: false,
    }).addTo(courseLayer);

    if (!done) return;
    const path = line.getElement();
    if (!path) return;
    path.style.setProperty("--leg-length", path.getTotalLength());
    path.style.animationDelay = `${i * 0.1}s`;
  });

  // A numbered badge on every stop you have reached. When there is no start pin
  // the course opens on a trip, so that trip is stop one rather than "home".
  const head = courseHead();
  const start = courseData?.course?.start;
  const stops = [legs[0].from, ...legs.map((l) => l.to)];
  stops.forEach((stop, i) => {
    if (i > at) return;
    const home = i === 0 && !!start;
    const on = i === 0 ? head?.on : stops[i].on ?? legs[i - 1]?.on;
    const badge = el("span", { class: `course-stop${i === at ? " now" : ""}${home ? " home" : ""}` },
      el("b", { text: home ? "home" : String(home ? i : i + (start ? 0 : 1)) }),
      on ? el("i", { text: shortWhen(on) }) : null
    );
    // Leaflet takes an element here, so place names stay text and are never
    // parsed as markup - the same rule the rest of this file follows.
    L.marker([stop.lat, stop.lng], {
      interactive: false,
      zIndexOffset: 900,
      icon: L.divIcon({ className: "", html: badge, iconSize: [0, 0], iconAnchor: [-11, 10] }),
    }).addTo(courseLayer);
  });
}



// How far a trip's character moves across a leg, in words. The search works in
// a 0-1 number; showing that number would be pretending it means more than it
// does, but the bands it falls into are real.
const vibeWord = (gap) =>
  gap < 0.08 ? "much the same trip"
  : gap < 0.16 ? "a close relative"
  : gap < 0.26 ? "a change of character"
  : "a different kind of trip entirely";

export function coursePanel() {
  const box = el("div", { class: "box course" });

  if (courseData?.error) {
    box.append(el("h3", { text: "Chart a course" }), el("p", { class: "muted", text: courseData.error }));
    return box;
  }
  if (!courseData) {
    box.append(el("h3", { text: "Chart a course" }), el("p", { class: "muted", text: "Working out the route…" }));
    return box;
  }

  const legs = courseLegs();
  const c = courseData.course;
  const head = courseHead();
  if (!legs.length) {
    box.append(
      el("h3", { text: "Chart a course" }),
      el("p", { class: "muted", text: "Not enough placed trips with seasons to find a route through." })
    );
    return box;
  }

  // Where you are leaving from.
  const pick = el("select", { class: "course-start" });
  pick.append(el("option", { value: "", text: state.home ? `Home — ${state.home.name}` : "Wherever the route likes best" }));
  for (const p of courseData.starts || []) {
    const opt = el("option", { value: p.id, text: p.name });
    if (p.id === course.startId) opt.selected = true;
    pick.append(opt);
  }
  pick.addEventListener("change", async () => {
    course.startId = pick.value || null;
    course.at = 0;
    saveCourse();
    await loadCourse();
    renderMapChrome();
  });

  // How many stops. This is the control that turns "what order" into "which
  // ones", so it gets its own line and a live count.
  const maxStops = c.maxStops || legs.length + 1;
  const sizeOut = el("b", { text: String(course.stops || maxStops) });
  const size = el("input", {
    type: "range", min: "2", max: String(maxStops), step: "1", class: "course-size",
  });
  size.value = String(course.stops || maxStops);
  size.addEventListener("input", () => { sizeOut.textContent = size.value; });
  size.addEventListener("change", async () => {
    course.stops = Number(size.value);
    course.at = 0;
    saveCourse();
    await loadCourse();
    renderMapChrome();
  });

  const readout = el("div", { class: "course-read" });
  const scrub = el("input", {
    type: "range", min: "0", max: String(legs.length), step: "1", class: "course-scrub",
  });
  scrub.value = String(Math.min(course.at, legs.length));

  const draw = () => {
    course.at = Number(scrub.value);
    clear(readout);
    const arrived = course.at > 0;
    const leg = legs[Math.max(0, course.at - 1)];
    const openingName = c.start?.name || head?.name;
    const openingOn = head?.on;

    readout.append(
      el("div", { class: "course-where" },
        el("b", { text: arrived ? leg.to.name : (c.start ? `Leaving ${openingName}` : openingName) }),
        arrived ? el("span", { text: shortWhen(leg.on) })
                : (openingOn ? el("span", { text: shortWhen(openingOn) }) : null)
      ),
      el("div", { class: "course-nums" },
        arrived
          ? (leg.km < SAME_PLACE_KM
              ? el("span", { text: "same place as the last stop" })
              : el("span", {}, el("b", { text: far(leg.km) }), " this leg"))
          : null,
        arrived ? el("span", {}, el("b", { text: far(leg.runningKm) }), " so far") : null,
        arrived && leg.waitDays > 0
          ? el("span", {}, el("b", { text: String(leg.waitDays) }), " days at home first")
          : null,
        arrived && leg.vibeGap !== null
          ? el("span", { class: "course-vibe", text: vibeWord(leg.vibeGap) })
          : null,
        arrived && leg.permits
          ? el("span", { class: "course-flag", text: plural(leg.permits, "permit", "permits") })
          : null,
        arrived && leg.slipped ? el("span", { class: "course-flag late", text: "a year out" }) : null
      )
    );
    drawCourse();
  };

  scrub.addEventListener("input", draw);

  // Walk it. Each step waits long enough for the leg to finish drawing itself.
  const play = el("button", { class: "btn ghost", text: "Walk it" });
  play.addEventListener("click", () => {
    if (course.playing) { course.playing = false; play.textContent = "Walk it"; return; }
    course.playing = true;
    play.textContent = "Stop";
    if (Number(scrub.value) >= legs.length) scrub.value = "0";
    const step = () => {
      if (!course.playing) return;
      if (Number(scrub.value) >= legs.length) { course.playing = false; play.textContent = "Walk it"; return; }
      scrub.value = String(Number(scrub.value) + 1);
      draw();
      setTimeout(step, 900);
    };
    step();
  });

  const span = c.from && c.until
    ? `${shortWhen(c.from)} – ${shortWhen(c.until)}`
    : "";

  box.append(
    el("div", { class: "course-head" },
      el("h3", { text: "Chart a course" }),
      el("span", { class: "course-total",
        text: `${plural(legs.length, "leg", "legs")} · ${far(c.totalKm)}${span ? ` · ${span}` : ""}` })
    ),
    el("label", { class: "course-from" }, el("span", { text: "Where are you starting from" }), pick),
    el("label", { class: "course-from" },
      el("span", {}, "How many stops — ", sizeOut, ` of ${maxStops}`),
      size
    ),
    // Two range inputs in a row otherwise read as one control in two halves.
    // The one above changes the course; this one only walks along it.
    el("div", { class: "course-scrub-label", text: "Walk along it" }),
    scrub,
    readout,
    el("div", { class: "row", style: "margin-top:10px" },
      play,
      el("button", { class: "btn ghost", text: "Back to the start", onclick: () => { scrub.value = "0"; draw(); } })
    ),
    workingPanel(c)
  );
  draw();
  return box;
}

/**
 * How it found the path.
 *
 * The search costed every stop that was still open at each step, so it can say
 * what it took, what it turned down, and which of distance, character or
 * waiting actually separated them. A step it ranked second is reported as
 * exactly that rather than dressed up as a win.
 */
function workingPanel(c) {
  if (!c.steps?.length) return null;
  const box = el("details", { class: "course-working" });
  const st = c.stats;
  box.append(el("summary", { text: "How it found this" }));

  if (st) {
    box.append(el("p", { class: "muted course-stats", text:
      `Costed ${plural(st.examined, "candidate leg", "candidate legs")} out of `
      + `${st.orders.toLocaleString("en-US")} possible orders, keeping the best ${st.beam} part-routes at each step. `
      + (st.dateOrderClashes
          ? `Taking them soonest-first instead is ${far(st.dateOrderKm)}, and not a schedule you could keep: `
            + `${plural(st.dateOrderClashes, "leg starts", "legs start")} before you are home from the one before.`
          : `Taking them soonest-first instead is ${far(st.dateOrderKm)}.`)
    }));
  }

  const list = el("ol", { class: "course-steps" });
  for (const step of c.steps) {
    const why = el("div", { class: "course-why" });
    if (step.opening) {
      why.append(el("span", { text: "Opens the course" }));
    } else if (step.onlyOption) {
      why.append(el("span", { text: "The only season still open at this point" }));
    } else if (step.runnerUp) {
      why.append(
        el("span", {}, "Beat ", el("i", { text: shortName(step.runnerUp.name) }), ` on ${step.runnerUp.decidedBy}`)
      );
    }
    if (step.passedOver) {
      why.append(el("span", { class: "course-passed" },
        "Took it over ", el("i", { text: shortName(step.passedOver.name) }),
        `, which was cheaper here on ${step.passedOver.decidedBy} but costs more later`));
    }
    list.append(el("li", {},
      el("div", { class: "course-step-head" },
        el("b", { text: shortName(step.name) }),
        el("span", { class: "muted", text: shortWhen(step.on) })
      ),
      el("div", { class: "course-step-nums muted", text:
        [step.km ? far(step.km) : null,
         step.waitDays ? `${step.waitDays} days waiting` : null,
         step.vibeGap === null ? null : vibeWord(step.vibeGap),
         `${step.considered === 1 ? "no other option" : `${step.considered} open, ranked ${step.rank}`}`,
        ].filter(Boolean).join(" · ") }),
      why
    ));
  }
  box.append(list);
  return box;
}


export function drawJourney() {
  const stops = journeyStops();
  if (stops.length < 2) return;

  stops.slice(1).forEach((stop, i) => {
    const leg = L.polyline(arcPoints(stops[i], stop), {
      className: "journey-leg",
      color: KINDS.been.color,
      weight: 2.2,
      opacity: 0.95,
      interactive: false,
    }).addTo(mapLayer);

    // Each leg draws itself in turn, so the route reads as a sequence.
    const path = leg.getElement();
    if (!path) return;
    const length = path.getTotalLength();
    path.style.setProperty("--leg-length", length);
    path.style.animationDelay = `${i * 0.35}s`;
  });

  for (const [i, stop] of [stops[0], stops.at(-1)].entries()) {
    L.marker([stop.lat, stop.lng], {
      interactive: false,
      icon: L.divIcon({
        className: "",
        html: `<span class="journey-year">${i ? "" : "from "}${escapeYear(stop.when)}</span>`,
        iconSize: [0, 0],
        iconAnchor: [-10, 22],
      }),
    }).addTo(mapLayer);
  }
}

// The route of one planned trip, drawn as a sequence rather than a shape: each leg
// arcs in after the one before it, and every stop is numbered in the order you'd
// actually travel it. Only the focused trip gets this; the rest stay a quiet dash.
export function drawTripRoute(stops) {
  stops.slice(1).forEach((stop, i) => {
    const leg = L.polyline(arcPoints(stops[i], stop, 0.12), {
      className: "journey-leg trip-leg",
      color: KINDS.trip.color,
      weight: 2.6,
      opacity: 0.95,
      interactive: false,
    }).addTo(mapLayer);

    const path = leg.getElement();
    if (!path) return;
    path.style.setProperty("--leg-length", path.getTotalLength());
    path.style.animationDelay = `${i * 0.32}s`;
  });

  stops.forEach((stop, i) => {
    // Leaflet takes an element here, so the nights count goes in as text, not markup.
    const badge = el("span", { class: "trip-stop" },
      el("b", { text: String(i + 1) }),
      stop.nights ? el("i", { text: `${stop.nights} night${stop.nights === 1 ? "" : "s"}` }) : null
    );
    badge.style.animationDelay = `${i * 0.32 + 0.15}s`;
    L.marker([stop.lat, stop.lng], {
      interactive: false,
      // Above the pin, and in the same pane as the name labels: the marker pane sits
      // under them, which left the badges hidden behind the names.
      pane: "tooltipPane",
      icon: L.divIcon({ className: "", html: badge, iconSize: [0, 0], iconAnchor: [11, 28] }),
    }).addTo(mapLayer);
  });
}

const escapeYear = (when) => String(when || "").slice(0, 4).replace(/[^0-9]/g, "");


/** Assign journeyOn from another module. */
export function setJourneyOn(value) { journeyOn = value; }

/** Assign courseOn from another module. */
export function setCourseOn(value) { courseOn = value; }

/** Assign placeFilter from another module. */
export function setPlaceFilter(value) { placeFilter = value; }
