// Routes for the map: pins and places, home, events, photos of places, and
// what the map can suggest, explain and find.
import { randomUUID } from "node:crypto";
import { load, save } from "../store.js";
import { structured, hasKey } from "../claude.js";
import { LOCATE_SCHEMA, INSIGHT_SCHEMA, SUGGEST_SCHEMA, EXPLORE_SCHEMA, PHOTO_PLACE_SCHEMA, EVENT_SCHEMA } from "../schemas.js";
import * as P from "../prompts.js";
import { fetchPlacePhotos, photoBytes, photoSized } from "../photos.js";
import { routeSvg } from "../mapsvg.js";
import { mapDocument } from "../export.js";
import { pinStats, offlineInsight, distanceKm } from "../insight.js";
import { rangeShapes } from "../ranges.js";
import { today } from "../calendar.js";
import { isCountry } from "../coarse.js";
import { parsePlaceList, parsePlaceFile, tidyName } from "../places.js";
import { findClash, placeMatch } from "../similar.js";
import { offlineSuggestions, datasetCoordsForName } from "../offline.js";

import { Raw, HttpError, clean, clamp, validCoords, MONTH, thisMonth, sortedPastTrips, undoSlot } from "../kernel.js";
import { everywhereKnown, buildMap, mapForReading, REGION_COLOURS } from "../map.js";

const routes = {

  // Photographs of what a pinned place is known for. Wikipedia needs no API key,
  // so this works whether or not one is set, and the answer is kept per place.
  "POST /api/map/photos": async (body) => {
    const s = load();
    const id = clean(body.id, 200);
    const pin = buildMap().pins.find((p) => p.id === id);
    if (!pin) throw new HttpError(404, "No such pin", "NO_PIN");

    const key = pin.name.trim().toLowerCase();
    const held = s.placePhotos[key];
    // A place that came back empty is remembered too, so it isn't asked again.
    if (held) return { photos: held.photos, place: pin.name, cached: true };

    let photos = [];
    try {
      photos = await fetchPlacePhotos(pin.name, 3);
    } catch (err) {
      throw new HttpError(502, `Couldn't reach Wikipedia for pictures: ${err.message}`, "NO_PHOTOS");
    }
    s.placePhotos[key] = { photos, at: new Date().toISOString() };
    save();
    return { photos, place: pin.name, cached: false };
  },

  // The map as one sendable file. Same colours the app uses, so it looks like
  // the thing you were looking at when you decided to send it.
  "GET /api/map/export.html": (_body, _params, query) => {
    const s = load();
    const { pins } = buildMap();
    // Basecamps are a plan's internal detail, not a place someone else needs.
    const shown = pins.filter((p) => p.kind !== "stay");
    if (!shown.length) throw new HttpError(400, "Nothing pinned yet, so there's no map to send.", "NO_PINS");

    const byRegion = new Map();
    for (const p of shown) byRegion.set(p.region || "Elsewhere", (byRegion.get(p.region || "Elsewhere") || 0) + 1);

    const svg = routeSvg(
      shown.map((p) => ({ lat: p.lat, lng: p.lng, color: REGION_COLOURS[p.region] || REGION_COLOURS.Elsewhere })),
      { width: 1200, height: 660, line: false, numbered: false, radius: 5 }
    );

    const trips = shown.filter((p) => p.kind === "trip").length;
    const been = shown.filter((p) => p.kind === "been").length;
    const want = shown.length - trips - been;
    const counts = {
      line: [
        trips ? `${trips} trip${trips === 1 ? "" : "s"} planned` : null,
        want ? `${want} to go` : null,
        been ? `${been} been` : null,
      ].filter(Boolean).join(" · "),
    };

    const groups = [...byRegion.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({ label, count, color: REGION_COLOURS[label] || REGION_COLOURS.Elsewhere }));

    return new Raw(mapDocument({ svg, groups, counts, insight: s.mapInsight }), {
      contentType: "text/html; charset=utf-8",
      // ?preview opens it in place instead of downloading, so you can see what
      // the other person will get before you send it.
      filename: query?.preview ? null : "where-im-going.html",
    });
  },

  // ?w=480, 960 or 1600 for a copy that size, made once (photoSized).
  "GET /api/photos/:id": async (_body, { id }, query) => {
    const found = query?.w ? await photoSized(id, Number(query.w)) : photoBytes(id);
    if (!found) throw new HttpError(404, "No such photo", "NO_PHOTO");
    return new Raw(found.buffer, { contentType: found.contentType, cacheControl: "private, max-age=86400" });
  },

  // A pasted list of places: somewhere they want to go, or somewhere they've been.
  "POST /api/places/import": (body) => {
    const s = load();
    const target = body.target === "been" ? "been" : "want";
    // A file chosen rather than text pasted: read for its coordinates too. A
    // file that is none of the kinds known is read as a pasted list.
    const fromFile = body.file && typeof body.file.text === "string" ? parsePlaceFile(body.file.text) : null;
    const places = fromFile || parsePlaceList(body.file?.text ?? body.text);
    if (!places.length) throw new HttpError(400, body.file
      ? "No places could be read from that file. It takes Google Maps saved places (.json), My Maps (.kml), or a sheet (.csv) with a name or title column."
      : "Paste some places - one per line, or separated by commas.", "NO_PLACES");

    // Everywhere already written down, and where it was written, so the
    // question can name it. Pasting "Kyoto" when a Kyoto trip is planned used
    // to go through: only hand-dropped pins were ever compared against.
    const known = everywhereKnown(s);

    // Names the person has looked at and said add anyway, and whether they
    // have seen the question at all. Without the second flag, allowing one
    // clash and skipping another would just ask again about the one skipped,
    // round and round - the answer "no, leave that one out" has to be an
    // answer rather than silence.
    const allowed = new Set((Array.isArray(body.allow) ? body.allow : []).map(String));
    const confirmed = body.confirmed === true;

    // Wanting to dive somewhere you have already walked is not a duplicate, so
    // two entries for one place are only a clash when they are after the same
    // thing. Silence on either side counts as the same thing.
    const sameWish = (a, b) => {
      const x = (a || "").trim().toLowerCase();
      const y = (b || "").trim().toLowerCase();
      return !x || !y || x === y;
    };

    const clashes = [];
    const fresh = [];
    for (const place of places) {
      const { name, experience } = place;
      if (allowed.has(name)) { fresh.push(place); continue; }
      // Against what is on file, and against what is higher up this same
      // paste - a list pasted twice clashes with itself.
      const onFile = findClash(name, known);
      const earlier = fresh.find((f) => placeMatch(name, f.name) && sameWish(experience, f.experience));
      const clash = (onFile && sameWish(experience, onFile.experience) ? onFile : null)
        || (earlier ? { name: earlier.name, what: "listed twice in what you pasted", how: "identical" } : null);
      if (clash) clashes.push({ name, match: clash.name, what: clash.what, how: clash.how });
      else fresh.push(place);
    }

    // Nothing is written until the clashes have been put to them. The answer
    // comes back here: `allow` for the ones to add regardless, `confirmed` to
    // say the rest were seen and are meant to be left out.
    if (clashes.length && !confirmed) {
      return { needsConfirm: true, target, clashes, fresh: fresh.map((f) => f.name), ...buildMap() };
    }

    // Everything here has either been checked against what is on file, or
    // been looked at and allowed. There is no silent skip left to do - that
    // was the old behaviour and it is what let two Faroe Islands onto the map.
    const now = new Date().toISOString();
    const added = fresh.length;

    let placed = 0;
    for (const place of fresh) {
      const { name, experience } = place;
      const { note = "", lat = null, lng = null } = /** @type {any} */ (place); // only a file carries these
      if (target === "been") {
        // Just the place; the rest of the log entry can be filled in later.
        // What you did there belongs in the log, which already has a field for it.
        s.pastTrips.push({
          id: randomUUID(), destination: name, when: null, days: null, rating: null,
          with: null, wouldReturn: null, loved: experience || "", didntWork: "", notes: note || "",
          plannedTripId: null, createdAt: now,
        });
      } else {
        const id = randomUUID();
        // Where the file said it is, when it said: placed now rather than by
        // a name lookup that might pick the other Springfield.
        const at = validCoords(lat, lng) ? { lat: Number(lat), lng: Number(lng) } : null;
        s.pins.push({ id, name, kind: "want", note: "", lat: at?.lat ?? null, lng: at?.lng ?? null, createdAt: now });
        if (at) placed++;
        if (experience) s.experiences[`pin:${id}`] = experience;
        if (note) s.notes[`pin:${id}`] = note;
      }
    }

    save();
    const map = buildMap();
    return { target, added, placed, fromFile: Boolean(fromFile), pastTrips: sortedPastTrips(s), ...map };
  },

  // Mountains, so the land has somewhere to be high. Static, so it is fetched
  // once and cached by the browser like the coastline is.
  // --- somewhere to set out from -------------------------------------------
  //
  // The course asked where you were leaving from every single time, and the
  // picks reasoned about flights "from home" without ever being told where
  // that was. One place to say it.

  "POST /api/home": async (body) => {
    const s = load();

    // Either promote somewhere already on the map, or give it outright.
    if (body.pinId) {
      const pin = buildMap().pins.find((p) => p.id === body.pinId);
      if (!pin) throw new HttpError(404, "No such place", "NO_PIN");
      s.home = { name: pin.name, lat: pin.lat, lng: pin.lng, at: new Date().toISOString() };
    } else {
      const name = clean(body.name, 160);
      if (!name) throw new HttpError(400, "Where is home?", "NO_NAME");

      // Coordinates if they were given - the map click path sends them. Failing
      // that, the name is looked up, because the only other way to set a home
      // base was to right-click a pin, and on a first run there are no pins to
      // right-click. The built-in list first; it is free and instant and covers
      // most of the places people answer this with.
      let at = validCoords(body.lat, body.lng)
        ? { lat: Number(body.lat), lng: Number(body.lng) }
        : datasetCoordsForName(name);

      if (!at && hasKey()) at = await placeByName(name);

      if (!at) {
        throw new HttpError(
          400,
          hasKey()
            ? `Couldn't place ${name}. Try a nearby city, or click the spot on the map and make that home.`
            : `Couldn't place ${name} from the built-in list. Add an API key, try a larger nearby city, or click the spot on the map and make that home.`,
          "NO_COORDS"
        );
      }
      s.home = { name, lat: at.lat, lng: at.lng, at: new Date().toISOString() };
    }
    save();
    return { home: s.home, ...buildMap() };
  },

  "DELETE /api/home": () => {
    const s = load();
    if (!s.home) throw new HttpError(404, "No home is set.", "NO_HOME");
    s.home = null;
    save();
    return { home: null, ...buildMap() };
  },

  "GET /api/ranges": () => ({ ranges: rangeShapes() }),

  "GET /api/map": () => mapForReading(),

  "POST /api/pins": (body) => {
    const s = load();
    const name = clean(body.name, 160);
    if (!name) throw new HttpError(400, "Give the pin a name", "NO_NAME");

    // Is this already somewhere? The paste importer has always asked; this
    // route never did, so the same place arriving twice - once off the feed,
    // once off a photograph - made two pins and said nothing.
    //
    // Answered rather than refused: wanting to dive somewhere you have walked
    // is a real second entry, so the answer comes back for a person to settle
    // and `allow` carries their decision.
    if (body.allow !== true) {
      const clash = findClash(name, everywhereKnown(s));
      if (clash) {
        return { needsConfirm: true, clash: { name, match: clash.name, what: clash.what, how: clash.how } };
      }
    }
    // Coordinates are optional: a pin can wait on the map's unplaced list.
    const given = body.lat !== undefined && body.lat !== null && body.lat !== "";
    const { lat, lng } = given ? readCoords(body) : { lat: null, lng: null };
    const id = randomUUID();
    s.pins.push({
      id,
      name,
      kind: body.kind === "been" ? "been" : "want",
      lat,
      lng,
      createdAt: new Date().toISOString(),
    });
    const note = clean(body.note, 400);
    if (note) s.notes[`pin:${id}`] = note;
    save();
    return buildMap();
  },

  // Moves a hand-dropped pin, or overrides where a generated one sits. Also how
  // an unplaced item gets placed by hand.
  // Undo, for the slip that follows a one-click delete.
  /** Call a place you dropped something else - a typo, a better name. */
  "POST /api/pins/:id/name": (body, { id }) => {
    const s = load();
    const pin = handPin(s, id);
    if (!pin) throw new HttpError(404, "Only places you added yourself can be renamed here.", "NO_PIN");
    const name = clean(body?.name, 160);
    if (!name) throw new HttpError(400, "Give it a name.", "NO_NAME");
    pin.name = name;
    save();
    return buildMap();
  },

  /** Every all-lowercase name you typed, written as a name. Says how many. */
  "POST /api/pins/tidy-names": () => {
    const s = load();
    let changed = 0;
    for (const pin of s.pins) {
      const tidy = tidyName(pin.name);
      if (tidy !== pin.name) { pin.name = tidy; changed++; }
    }
    if (changed) save();
    return { changed, ...buildMap() };
  },

  "POST /api/pins/undelete": () => {
    const s = load();
    const slot = undoSlot();
    const lastDeleted = slot.place;
    if (!lastDeleted) throw new HttpError(404, "There is nothing to put back.", "NOTHING_TO_UNDO");

    const { id, pin, note, experience, event, geo, visit, logs, signals } = lastDeleted;
    if (pin) s.pins.push(pin); // with its own id, so notes and visits still find it
    if (signals) s.signals.push(...signals);
    if (note !== undefined) s.notes[id] = note;
    if (experience !== undefined) s.experiences[id] = experience;
    if (event !== undefined) s.eventInfo[id] = event;
    if (geo !== undefined) s.geo[id] = geo;
    if (visit !== undefined) s.visits[id] = visit;
    if (logs !== undefined) s.logs[id] = logs;

    const name = pin?.name || null;
    slot.place = null; // one step back, not a history
    save();
    return { restored: true, name, ...buildMap() };
  },

  "POST /api/pins/move": (body) => {
    const s = load();
    const id = clean(body.id, 200);
    const { lat, lng } = readCoords(body);
    if (id.startsWith("pin:")) {
      const pin = s.pins.find((p) => `pin:${p.id}` === id);
      if (!pin) throw new HttpError(404, "No such pin", "NO_PIN");
      Object.assign(pin, { lat, lng });
    } else if (/^(card|trip|stay|taste|past):/.test(id)) {
      s.geo[id] = { lat, lng, source: "manual" };
    } else {
      throw new HttpError(400, "Unknown pin", "NO_PIN");
    }
    save();
    return buildMap();
  },

  // A note of your own on any pin: a trip, a basecamp, a place you saved or dropped
  // by hand. Kept by pin id like coordinates are, so it survives the pin being rebuilt.
  "POST /api/pins/note": (body) => {
    const s = load();
    const id = clean(body.id, 200);
    if (!/^(pin|card|trip|stay|taste|past):/.test(id)) throw new HttpError(400, "Unknown pin", "NO_PIN");
    const note = clean(body.note, 400);
    if (note) s.notes[id] = note;
    else delete s.notes[id]; // clearing the box removes the note rather than storing ""
    // Private means kept off a shared link. Left as it was when not said, and
    // forgotten with the note it was about.
    if (!note || body.private === false) delete s.privateNotes[id];
    else if (body.private === true) s.privateNotes[id] = true;
    save();
    return buildMap();
  },

  // --- things that happen rather than places that are ------------------------
  //
  // A place waits for you. Coachella does not: it runs two weekends a year,
  // the tickets went in November, and Carnival moves with Lent. So these go on
  // the map like anything else - they are pins, which is why deleting, undo,
  // home and the lists all work on them already - and carry the half that
  // actually decides whether you go, which is the calendar.

  "POST /api/events": async (body) => {
    const s = load();
    const text = clean(body.text, 160);
    if (!text) throw new HttpError(400, "What do you want to be at?", "NO_TEXT");

    if (!hasKey())
      throw new HttpError(400, "Add an API key in Settings and this can look the dates up.", "NO_KEY");

    const found = await structured({
      what: "event",
      effort: "medium",
      system: P.EVENT_SYSTEM,
      user: P.eventPrompt({ text, today: today() }),
      schema: EVENT_SCHEMA,
      maxTokens: 2000,
    });

    const name = clean(found.name, 160) || text;
    const id = randomUUID();
    s.pins.push({
      id, name, kind: "event", note: "",
      lat: validCoords(found.lat, found.lng) ? Number(found.lat) : null,
      lng: validCoords(found.lat, found.lng) ? Number(found.lng) : null,
      createdAt: new Date().toISOString(),
    });

    // Everything the model is sure enough to say, kept beside the pin.
    s.eventInfo[`pin:${id}`] = {
      place: clean(found.place, 160),
      when: clean(found.when, 120),
      moves: clean(found.moves, 160),
      howLong: clean(found.howLong, 120),
      gettingIn: clean(found.gettingIn, 500),
      actBy: clean(found.actBy, 120),
      whatItIs: clean(found.whatItIs, 500),
      knowThis: clean(found.knowThis, 400),
      unsure: clean(found.unsure, 300),
      at: new Date().toISOString(),
    };
    save();
    return { added: name, ...buildMap() };
  },

  "POST /api/pins/experience": (body) => {
    const s = load();
    const id = clean(body.id, 200);
    if (!/^(pin|card|trip|stay|taste|past):/.test(id)) throw new HttpError(400, "Unknown pin", "NO_PIN");
    const experience = clean(body.experience, 80);
    if (experience) s.experiences[id] = experience;
    else delete s.experiences[id]; // emptying the box means there is nothing you came for
    save();
    return buildMap();
  },

  // "A photo safari in Africa" can't be put on a map. Rather than leaving it in the
  // waiting list forever, offer real places that would satisfy it.
  "POST /api/map/suggest": async (body) => {
    const s = load();
    const id = clean(body.id, 200);
    const map = buildMap();
    const pin = [...map.unplaced, ...map.pins].find((p) => p.id === id);
    if (!pin) throw new HttpError(404, "No such pin", "NO_PIN");
    const want = clamp(Number(body.count) || 3, 3, 8);

    // Nowhere already on the map, so a suggestion is always somewhere new.
    const already = map.pins.map((p) => p.name);
    const made = hasKey()
      ? await structured({
      what: "suggest",
          system: P.SUGGEST_SYSTEM,
          user: P.suggestPrompt({
            text: pin.name,
            taste: s.profile.taste,
            derived: s.profile.derived,
            already,
            count: want,
            // Splitting a country: every answer has to be inside it, not next door.
            within: isCountry(pin.name) ? pin.name : "",
          }),
          schema: SUGGEST_SCHEMA,
          maxTokens: 6000,
          effort: "low",
        })
      : { reading: "", suggestions: offlineSuggestions({ text: pin.name, exclude: already }), offline: true };

    // Coordinates go straight into a map, so nothing unusable gets through.
    const suggestions = (made.suggestions || [])
      .filter((x) => validCoords(x.lat, x.lng))
      .slice(0, want)
      .map((x) => ({
        name: clean(x.name, 120),
        country: clean(x.country, 80),
        lat: x.lat,
        lng: x.lng,
        why: clean(x.why, 300),
      }))
      .filter((x) => x.name);

    return { suggestions, reading: clean(made.reading, 300), offline: !hasKey(), place: pin.name };
  },

  // Taking one of those: the pin lands there and takes the real name, with what you
  // actually wrote kept as its note so the wording isn't lost.
  "POST /api/pins/resolve": (body) => {
    const s = load();
    const id = clean(body.id, 200);
    const { lat, lng } = readCoords(body);
    const name = clean(body.name, 160);

    if (id.startsWith("pin:")) {
      const pin = s.pins.find((p) => `pin:${p.id}` === id);
      if (!pin) throw new HttpError(404, "No such pin", "NO_PIN");
      if (name && name !== pin.name) {
        if (!s.notes[id]) s.notes[id] = `You wrote: ${pin.name}`;
        pin.name = name;
      }
      Object.assign(pin, { lat, lng });
    } else if (/^(card|trip|stay|taste|past):/.test(id)) {
      s.geo[id] = { lat, lng, source: "manual" }; // a generated pin keeps the name it was given
    } else {
      throw new HttpError(400, "Unknown pin", "NO_PIN");
    }
    save();
    return buildMap();
  },

  "POST /api/pins/split": (body) => {
    const s = load();
    const id = clean(body.id, 200);
    const pin = buildMap().pins.find((p) => p.id === id);
    if (!pin) throw new HttpError(404, "No such pin", "NO_PIN");

    const places = (Array.isArray(body.places) ? body.places : [])
      .map((x) => ({ name: clean(x.name, 160), lat: Number(x.lat), lng: Number(x.lng) }))
      .filter((x) => x.name && validCoords(x.lat, x.lng))
      .slice(0, 8);
    if (!places.length) throw new HttpError(400, "Pick at least one place inside it", "NO_PLACES");

    const carried = s.notes[id] || "";
    const kind = pin.kind === "been" ? "been" : "want";
    for (const place of places) {
      const made = randomUUID();
      s.pins.push({ id: made, name: place.name, kind, lat: place.lat, lng: place.lng, createdAt: new Date().toISOString() });
      // Each piece remembers the coarse pin it came out of.
      s.notes[`pin:${made}`] = carried ? `${carried} (from ${pin.name})` : `From your ${pin.name} pin.`;
    }

    // The country itself goes: it has been replaced by the places inside it.
    if (id.startsWith("pin:")) {
      const raw = id.replace(/^pin:/, "");
      s.pins = s.pins.filter((p) => p.id !== raw);
    }
    delete s.notes[id];
    delete s.geo[id];
    save();
    return { ...buildMap(), split: places.length };
  },

  // Taking something off the map. Only the two kinds that are yours to remove
  // from here: a pin you dropped, and a card you saved. Everything else on the
  // map stands for a trip, a basecamp inside one, a logged journey or your taste
  // profile, and is removed where it actually lives rather than behind its back.
  // --- been there, and what you did -----------------------------------------
  //
  // A pin already answers "would I like to go". These answer the two questions
  // that come after it: did you, and what happened. Both hang off the pin id
  // rather than the pin, so a trip, a pasted place and a saved card can all be
  // ticked off without three kinds of record.

  "POST /api/pins/:id/visited": (body, { id }) => {
    const s = load();
    if (!pinExists(id)) throw new HttpError(404, "No such place", "NO_PIN");

    const on = String(body.on ?? "").trim();
    if (on && !MONTH.test(on)) throw new HttpError(400, "When should be a month, like 2024-05", "BAD_WHEN");
    if (on && on > thisMonth())
      throw new HttpError(400, "That month hasn't happened yet. Tick it off once you've been.", "BAD_WHEN");

    const existing = s.visits[id];
    s.visits[id] = {
      on: on || null,
      note: clean(body.note, 500),
      at: existing?.at || new Date().toISOString(),
    };
    // A pasted pin carries its own colour, so somewhere you have been should
    // stop being drawn as somewhere you want to go.
    markBeen(handPin(s, id), true);
    save();
    return buildMap();
  },

  "DELETE /api/pins/:id/visited": (_body, { id }) => {
    const s = load();
    if (!s.visits[id]) throw new HttpError(404, "That place isn't ticked off", "NOT_VISITED");
    delete s.visits[id];
    markBeen(handPin(s, id), false);
    save();
    return buildMap();
  },

  "POST /api/pins/:id/logs": (body, { id }) => {
    const s = load();
    if (!pinExists(id)) throw new HttpError(404, "No such place", "NO_PIN");

    const what = clean(body.what, 200);
    if (!what) throw new HttpError(400, "What did you do there?", "NO_WHAT");
    const on = String(body.on ?? "").trim();
    if (on && !MONTH.test(on)) throw new HttpError(400, "When should be a month, like 2024-05", "BAD_WHEN");
    if (on && on > thisMonth())
      throw new HttpError(400, "That month hasn't happened yet.", "BAD_WHEN");

    const entry = {
      id: randomUUID(),
      what,
      on: on || null,
      note: clean(body.note, 1000),
      createdAt: new Date().toISOString(),
    };
    (s.logs[id] ||= []).push(entry);
    // Logging something you did somewhere is saying you have been, so the two
    // never disagree - the alternative is a place with a dive logged against it
    // that still shows as somewhere you want to go.
    if (!s.visits[id]) {
      s.visits[id] = { on: entry.on, note: "", at: entry.createdAt };
      markBeen(handPin(s, id), true);
    }
    save();
    return buildMap();
  },

  "DELETE /api/pins/:id/logs/:logId": (_body, { id, logId }) => {
    const s = load();
    const list = s.logs[id] || [];
    const before = list.length;
    s.logs[id] = list.filter((x) => x.id !== logId);
    if (s.logs[id].length === before) throw new HttpError(404, "No such entry", "NO_LOG");
    if (!s.logs[id].length) delete s.logs[id];
    save();
    return buildMap();
  },

  "DELETE /api/pins/:id": (_body, { id }) => {
    // Everything keyed by a pin id goes with the pin. Visits and logs were
    // being left behind, which is a slow leak and, worse, means re-adding a
    // place you deleted brings back a visit you thought you had erased.
    const s = load();

    if (id.startsWith("card:")) {
      const slug = id.slice("card:".length);
      const before = s.signals.length;
      // Only the save is dropped. The card stays in the feed, so this is undone
      // by pinning it again rather than being gone for good.
      s.signals = s.signals.filter((x) => !(x.slug === slug && x.action === "saved"));
      if (s.signals.length === before) throw new HttpError(404, "That isn't a saved place", "NO_PIN");
      forgetPlace(s, id);
      undoSlot().place.signals = [{ slug, action: "saved", at: new Date().toISOString() }];
      save();
      return buildMap();
    }

    if (!id.startsWith("pin:"))
      throw new HttpError(400, "That one belongs to a trip, a logged journey or your taste — remove it there.", "NOT_YOURS");

    const raw = id.slice("pin:".length);
    const gone = s.pins.find((p) => p.id === raw);
    if (!gone) throw new HttpError(404, "No such pin", "NO_PIN");
    s.pins = s.pins.filter((p) => p.id !== raw);
    forgetPlace(s, id, gone);
    save();
    return buildMap();
  },

  // Ask for places in plain words. Half the answers sit near somewhere already
  // pinned, half are new ground, so the map both deepens and widens.
  /**
   * Where was this photograph taken?
   *
   * The picture arrives already shrunk, by the browser, to something the model
   * reads just as well and that fits in a request - and a photo whose own EXIF
   * said where it was taken never gets here at all, because the browser read
   * that itself and had no reason to send anything.
   *
   * Nothing is pinned by this route. It answers, and the answer is offered;
   * the pin is made by POST /api/pins like any other, once somebody has looked
   * at the guess and agreed with it. A model that is confidently wrong about a
   * photograph should cost a glance, not a wrong pin on your map.
   */
  "POST /api/map/photo": async (body) => {
    if (!hasKey())
      throw new HttpError(400, "Reading a photograph needs an API key. A photo with GPS in it is still placed without one.", "NO_KEY");

    const image = readImage(body.image);
    const s = load();

    const made = await structured({
      what: "photo",
      system: P.PHOTO_SYSTEM,
      user: [
        { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
        { type: "text", text: P.photoPrompt({
          hint: clean(body.hint, 300),
          home: s.home?.name || "",
          // Somewhere already on the map is a likely subject, and naming it
          // back is better than a near-miss a few valleys away.
          places: buildMap().pins.filter((p) => p.kind !== "stay").slice(0, 40).map((p) => p.name),
        }) },
      ],
      schema: PHOTO_PLACE_SCHEMA,
      maxTokens: 2000,
      effort: "high", // the whole job is the looking
    });

    const ok = Boolean(made.placed) && made.confidence !== "unknown" && validCoords(made.lat, made.lng);
    return {
      placed: ok,
      name: ok ? clean(made.name, 160) : "",
      lat: ok ? made.lat : null,
      lng: ok ? made.lng : null,
      confidence: ok ? made.confidence : "unknown",
      what: clean(made.what, 400),
      how: clean(made.how, 600),
      source: "model",
      alternatives: ok
        ? (made.alternatives || [])
            .filter((a) => validCoords(a.lat, a.lng))
            .slice(0, 3)
            .map((a) => ({ name: clean(a.name, 160), lat: a.lat, lng: a.lng, why: clean(a.why, 300) }))
        : [],
    };
  },

  "POST /api/map/explore": async (body) => {
    const s = load();
    const query = clean(body.query, 400);
    if (query.length < 3) throw new HttpError(400, "Say what kind of places you're after.", "NO_QUERY");
    if (!hasKey())
      throw new HttpError(400, "Asking for places needs an API key — offline there is only the built-in list of thirty.", "NO_KEY");

    const map = buildMap();
    const mine = map.pins.filter((p) => p.kind !== "stay");
    const made = await structured({
      what: "explore",
      system: P.EXPLORE_SYSTEM,
      user: P.explorePrompt({ query, taste: s.profile.taste, derived: s.profile.derived, pins: mine.slice(0, 60) }),
      schema: EXPLORE_SCHEMA,
      maxTokens: 6000,
      effort: "low",
    });

    const placed = mine.filter((p) => Number.isFinite(p.lat));
    const places = (made.places || [])
      .filter((x) => validCoords(x.lat, x.lng))
      .slice(0, 6)
      .map((x) => {
        // Check the "near" claim against the map rather than taking its word.
        let nearest = null;
        for (const p of placed) {
          const km = Math.round(distanceKm({ lat: x.lat, lng: x.lng }, p));
          if (!nearest || km < nearest.km) nearest = { name: p.name, km };
        }
        return {
          name: clean(x.name, 140),
          country: clean(x.country, 80),
          lat: x.lat,
          lng: x.lng,
          why: clean(x.why, 400),
          // A claim of nearness only stands if something really is within a day's reach.
          tie: x.tie === "near" && nearest && nearest.km <= 400 ? "near" : "fresh",
          anchor: nearest && nearest.km <= 400 ? nearest.name : "",
          km: nearest ? nearest.km : null,
        };
      })
      .filter((x) => x.name);

    return { places, reading: clean(made.reading, 300), query };
  },

  "POST /api/map/insight": async () => {
    const s = load();
    const { pins } = buildMap();
    if (!pins.length)
      throw new HttpError(400, "Pin some places first - there's no map to read yet.", "NO_PINS");

    const stats = pinStats(pins);
    const insight = hasKey()
      ? {
          ...(await structured({
      what: "insight",
            system: P.INSIGHT_SYSTEM,
            user: P.insightPrompt({
              stats,
              // Basecamps are a plan's detail rather than a place, but one you bothered
              // to annotate is evidence, so it goes in.
              pins: pins.filter((p) => p.kind !== "stay" || p.yourNote).slice(0, 120),
              taste: s.profile.taste,
              derived: s.profile.derived,
            }),
            schema: INSIGHT_SCHEMA,
            maxTokens: 8000,
          })),
          stats,
        }
      : offlineInsight(stats);

    // Three is the whole point of the panel: a glance, not a reading list.
    insight.observations = (insight.observations || []).slice(0, 3);
    s.mapInsight = { ...insight, at: new Date().toISOString() };
    save();
    return { insight: s.mapInsight };
  },

  "POST /api/map/locate": async (body) => {
    if (!hasKey())
      throw new HttpError(400, "Placing pins automatically needs an API key. You can still place each one by hand.", "NO_KEY");
    const s = load();
    // A list of ids narrows it to the ones that were ticked; without one, all of them.
    const picked = Array.isArray(body?.ids) ? new Set(body.ids.map((id) => clean(id, 200))) : null;
    const batch = buildMap()
      .unplaced.filter((p) => !picked || picked.has(p.id))
      .slice(0, 40);
    if (!batch.length) return { ...buildMap(), located: 0, unknown: [] };

    const tripsById = new Map(s.trips.map((t) => [t.id, t]));
    const items = batch.map((p) => {
      const trip = p.tripId ? tripsById.get(p.tripId) : null;
      const card = trip?.card || s.feed.cards.find((c) => c.slug === p.slug);
      const context =
        p.kind === "stay" ? `somewhere to stay on a trip to ${trip?.destination}`
        : p.id.startsWith("past:") ? "a trip this traveller has taken"
        : p.fromTaste ? "a place this traveller has been, described in their own words"
        : card ? [card.region, card.country].filter(Boolean).join(", ")
        : "";
      return { id: p.id, name: p.name, context };
    });

    const { places } = await structured({
      what: "locate",
      system: P.LOCATE_SYSTEM,
      user: P.locatePrompt(items),
      schema: LOCATE_SCHEMA,
      maxTokens: 4000,
      effort: "low", // a lookup, not a judgement call
    });

    const wanted = new Set(items.map((i) => i.id));
    let located = 0;
    for (const pl of places || []) {
      if (!wanted.has(pl.id) || pl.confidence === "unknown" || !validCoords(pl.lat, pl.lng)) continue;
      s.geo[pl.id] = { lat: pl.lat, lng: pl.lng, source: "model", confidence: pl.confidence };
      located++;
    }
    save();

    const after = buildMap();
    const still = new Set(after.unplaced.map((p) => p.id));
    return { ...after, located, unknown: batch.filter((p) => still.has(p.id)).map((p) => p.name) };
  },
};

export default routes;

/**
 * Where is this one place? Asked of the model, one name, no context.
 *
 * The batch version above is for a map full of unplaced pins. This is for the
 * single name somebody typed, and it returns null rather than throwing so the
 * caller can say something more useful than a lookup failure.
 */
async function placeByName(name) {
  try {
    const { places } = await structured({
      what: "locate",
      system: P.LOCATE_SYSTEM,
      user: P.locatePrompt([{ id: "one", name }]),
      schema: LOCATE_SCHEMA,
      maxTokens: 500,
      effort: "low",
    });
    const found = (places || []).find((p) => p.confidence !== "unknown" && validCoords(p.lat, p.lng));
    return found ? { lat: found.lat, lng: found.lng } : null;
  } catch {
    return null;
  }
}

// What the browser sent as a picture, checked before it is paid to look at.
//
// Only the three types the Messages API takes, and a ceiling on the size: the
// browser shrinks every photo before sending, so anything far over it is a
// mistake or somebody poking at the route, and either way it is cheaper to
// refuse than to forward.
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 1_200_000; // comfortably inside the 2MB body limit once base64'd

function readImage(value) {
  const m = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(value || ""));
  if (!m) throw new HttpError(400, "That wasn't an image.", "NO_IMAGE");

  const [, mediaType, body] = m;
  if (!IMAGE_TYPES.includes(mediaType))
    throw new HttpError(400, `Can't read ${mediaType.replace("image/", "")} pictures — JPEG, PNG or WebP.`, "BAD_IMAGE_TYPE");

  const data = body.replace(/\s+/g, "");
  const bytes = Math.floor((data.length * 3) / 4);
  if (bytes < 100) throw new HttpError(400, "That image was empty.", "NO_IMAGE");
  if (bytes > MAX_IMAGE_BYTES)
    throw new HttpError(413, "That picture is too big to send. Try a smaller one.", "IMAGE_TOO_BIG");

  return { mediaType, data };
}

// Everything that belongs on the map, assembled fresh from the store on every
// request so it can't drift from the feed and trips it comes from. A position
// is taken from, in order: a hand-drag, the item's own coordinates, the
// offline dataset, and last, the locate call.
/**
 * Drop everything the store keeps against a pin id, keeping a copy.
 *
 * One copy, the last one, so a delete can be taken back. Removing somewhere
 * is a single click and now a single right-click, and it took the visit and
 * everything logged against it too - too much to lose to a slip with no way
 * back. Not persisted: undo is for the next few seconds, not next week.
 */
function forgetPlace(s, id, pin = null) {
  undoSlot().place = {
    id, pin,
    note: s.notes[id],
    experience: s.experiences[id],
    event: s.eventInfo[id],
    geo: s.geo[id],
    visit: s.visits[id],
    logs: s.logs[id],
    signals: null,
    at: Date.now(),
  };
  delete s.notes[id];
  delete s.experiences[id];
  delete s.eventInfo[id];
  delete s.geo[id];
  delete s.visits[id];
  delete s.logs[id];
}

/** Is this the id of a place on the map at all - placed or not? */
function pinExists(id) {
  const m = buildMap();
  return m.pins.some((p) => p.id === id) || m.unplaced.some((p) => p.id === id);
}

/**
 * The hand-dropped pin behind this id, if that is what it is.
 *
 * Only these carry their own kind; a trip pin's colour comes from the trip and
 * a saved pin's from the feed, so there is nothing to flip on those.
 */
const handPin = (s, id) =>
  id.startsWith("pin:") ? s.pins.find((p) => `pin:${p.id}` === id) || null : null;

/**
 * Recolour a hand-dropped pin for having been, or not.
 *
 * Only "want" and "been" swap. An event stays an event - the visit record is
 * what says you went - because turning it into "been" and then, on unticking,
 * into "want" lost its dates and took it out of everything that plans around
 * events.
 */
function markBeen(hand, been) {
  if (!hand) return;
  if (been && hand.kind === "want") hand.kind = "been";
  if (!been && hand.kind === "been") hand.kind = "want";
}

function readCoords(body) {
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!validCoords(lat, lng)) throw new HttpError(400, "Those aren't usable coordinates", "BAD_COORDS");
  return { lat, lng };
}
