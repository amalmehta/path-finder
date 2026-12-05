// Everything on the map, gathered from wherever it is written down - trips,
// pins, the feed, the trip log, home - into the one list the screen draws.
import { load, storeGeneration } from "./store.js";
import { hasKey } from "./claude.js";
import { regionOf } from "./regions.js";
import { isCountry } from "./coarse.js";
import { placeMatch } from "./similar.js";
import { kmBetween } from "./course.js";
import { datasetCoordsForName } from "./offline.js";

import { validCoords, coordsOf, datasetCoords, tasteId, MONTH_NAMES } from "./kernel.js";
import { liveTrips } from "./trips.js";

function pastSubtitle(p) {
  const bits = ["Taken"];
  if (p.when) {
    const [y, m] = p.when.split("-");
    bits.push(`${MONTH_NAMES[Number(m) - 1]} ${y}`);
  }
  if (p.days) bits.push(`${p.days} day${p.days === 1 ? "" : "s"}`);
  if (p.rating) bits.push(`${p.rating}/5`);
  return bits.join(" · ");
}

/**
 * Everywhere already written down, and where it was written.
 *
 * The paste importer has always checked against this. A single pin never did,
 * so pinning Kyoto off the feed when a Kyoto trip was already planned made a
 * second Kyoto quietly, and the map slowly filled with pairs.
 */
export function everywhereKnown(s) {
  return [
    ...s.pins.map((p) => ({
      name: p.name,
      experience: s.experiences[`pin:${p.id}`] || "",
      what: p.kind === "been" ? "already somewhere you have been" : "already on your map",
    })),
    ...liveTrips(s).filter((t) => t.destination).map((t) => ({ name: t.destination, what: "a trip you have planned" })),
    ...s.pastTrips.map((t) => ({ name: t.destination, what: "already in your trip log" })),
    ...s.feed.cards.filter((c) => s.signals.some((x) => x.slug === c.slug && x.action === "saved"))
      .map((c) => ({ name: c.place || c.title || c.slug, what: "a place you saved from the feed" })),
  ].filter((e) => e.name);
}

/**
 * Places on the map that look like the same place twice.
 *
 * The check ran only when a pin was made, so pairs already there - "burney
 * falls" and "burney falls, CA" - sat side by side for good with nothing said.
 * Only places you added yourself are offered: they are the ones you can take
 * off. Each pair once, the one you added first named first.
 */
function lookalikes(pins) {
  const yours = pins.filter((p) => p.id.startsWith("pin:"));
  const others = pins.filter((p) => p.kind !== "stay" && p.kind !== "home");
  const pairs = [];
  const seen = new Set();
  for (const a of yours) {
    for (const b of others) {
      if (a.id === b.id || seen.has([a.id, b.id].sort().join("|"))) continue;
      const how = placeMatch(a.name, b.name);
      if (!how) continue;
      seen.add([a.id, b.id].sort().join("|"));
      pairs.push({ a: { id: a.id, name: a.name, kind: a.kind }, b: { id: b.id, name: b.name, kind: b.kind }, how });
    }
  }
  return pairs;
}

/**
 * The map for a route that only reads it - opening the Map tab, opening a
 * plan - kept until the store next changes. Assembling it is 40-60 ms on a
 * store of 47 pins and 13 plans, and was done again on every visit. Routes
 * that change something build their answer fresh with buildMap.
 */
let readCopy = { generation: -1, keyed: null, map: null };
export function mapForReading() {
  const gen = storeGeneration();
  const keyed = hasKey(); // said in the answer, and changed by the Keychain without a save
  if (readCopy.generation !== gen || readCopy.keyed !== keyed || !readCopy.map) {
    readCopy = { generation: gen, keyed, map: buildMap() };
  }
  return readCopy.map;
}

export function buildMap() {
  const s = load();
  const pins = [];
  const unplaced = [];

  const add = (pin, ...candidates) => {
    pin.yourNote = s.notes[pin.id] || ""; // a note you wrote, on any pin, whatever made it
    pin.notePrivate = Boolean(s.privateNotes[pin.id]);
    pin.experience = s.experiences[pin.id] || ""; // what you want to do there, on any pin too
    pin.event = s.eventInfo[pin.id] || null; // and when it is a thing that happens, when and how to be there
    pin.visited = s.visits[pin.id] || null; // null until you say you have been
    pin.logs = s.logs[pin.id] || [];
    pin.coarse = isCountry(pin.name); // a whole country is somewhere to choose within, not to go
    const g = s.geo[pin.id];
    const pos =
      (g?.source === "manual" && coordsOf(g)) ||
      candidates.map(coordsOf).find(Boolean) ||
      coordsOf(g);
    if (pos) {
      const home = s.home && validCoords(s.home.lat, s.home.lng) ? s.home : null;
      pins.push({
        ...pin, ...pos,
        region: regionOf(pos.lat, pos.lng),
        moved: g?.source === "manual",
        // How far you would be going. Null when there is no home set, which
        // is different from zero.
        fromHome: home && pin.id !== "home" ? kmBetween(home, pos) : null,
      });
    }
    else unplaced.push(pin);
  };

  if (s.home && validCoords(s.home.lat, s.home.lng)) {
    add({
      id: "home",
      kind: "home",
      name: s.home.name,
      subtitle: "Where you set out from",
      note: "",
    }, s.home);
  }

  const tripSlugs = new Set();
  const tripNames = new Set();
  for (const t of liveTrips(s)) {
    if (!t.destination) continue; // a described trip whose plan hasn't chosen where yet
    if (t.slug) tripSlugs.add(t.slug);
    tripNames.add(t.destination.toLowerCase());
    const camps = t.itinerary?.basecamps || [];
    add(
      {
        id: `trip:${t.id}`,
        kind: "trip",
        name: t.destination,
        tripId: t.id,
        slug: t.slug,
        subtitle:
          t.status === "planned" ? `Planned · ${t.itinerary.tripLength} days`
          : t.status === "ready" ? "Interview done, not built yet"
          : "Interview in progress",
        note: t.itinerary?.headline || t.card?.oneLiner || "",
      },
      t.slug && s.geo[`card:${t.slug}`], // a drag made while it was only pinned carries over
      t.card,
      datasetCoords(t.slug),
      camps[0]
    );
    camps.forEach((b, i) =>
      add(
        {
          id: `stay:${t.id}:${i}`,
          kind: "stay",
          name: b.name,
          tripId: t.id,
          order: i,
          nights: b.nights, // the route badge counts them out along the way
          subtitle: `${b.nights} night${b.nights === 1 ? "" : "s"} · ${t.destination}`,
          note: b.whyHere || "",
        },
        b
      )
    );
  }

  const cards = new Map(s.feed.cards.map((c) => [c.slug, c]));
  for (const sig of s.signals) {
    if (sig.action !== "saved") continue;
    const c = cards.get(sig.slug);
    // Once a pinned destination has a trip - planned from its card, or described and landing on the
    // same place - the trip pin stands for it rather than two pins stacking on one spot.
    if (!c || tripSlugs.has(c.slug) || tripNames.has(c.name.toLowerCase())) continue;
    add(
      {
        id: `card:${c.slug}`,
        kind: "saved",
        name: c.name,
        slug: c.slug,
        subtitle: [c.region, c.country].filter(Boolean).join(" · "),
        note: c.oneLiner || "",
      },
      c,
      datasetCoords(c.slug)
    );
  }

  for (const p of s.pins) {
    add(
      {
        id: `pin:${p.id}`, kind: p.kind, name: p.name,
        // An event is somewhere you want to BE, on a date, which is a
        // different sentence from wanting to go somewhere.
        subtitle: p.kind === "been" ? "Been" : p.kind === "event" ? "Want to be at" : "Want to go",
        note: "",
      },
      p,
      datasetCoordsForName(p.name)
    );
  }

  for (const p of s.pastTrips) {
    const planned = p.plannedTripId ? s.trips.find((t) => t.id === p.plannedTripId) : null;
    add(
      {
        id: `past:${p.id}`, kind: "been", name: p.destination, tripId: planned?.id,
        subtitle: pastSubtitle(p), note: p.loved || "",
        when: p.when, rating: p.rating, // the map draws the journey in date order
      },
      planned?.itinerary?.basecamps?.[0], // a logged trip that was planned here sits where the plan did
      planned?.card,
      datasetCoordsForName(p.destination)
    );
  }

  for (const text of s.profile.taste.places || []) {
    add({ id: tasteId(text), kind: "been", name: text, subtitle: "From your taste profile", note: "", fromTaste: true });
  }

  return { pins, unplaced, hasKey: hasKey(), insight: s.mapInsight || null, lookalikes: lookalikes(pins) };
}

// The same colours public/app.js paints pins with, so an exported map looks like
// the one on screen. test/schemas.test.mjs already guards the names against
// server/regions.js; this guards the palette against the app.
export const REGION_COLOURS = {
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
