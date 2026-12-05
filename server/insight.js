// A reading of the map itself. Every pin has coordinates, so the shape of
// someone's travel - how far north it leans, how spread out it is, whether the
// places they want sit further out than the places they've been - is arithmetic
// rather than interpretation. That part works without an API key; the writing
// on top of it is better with one.

const R = 6371; // km

const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Longitudes average badly across the dateline, so take the mean of the unit
// vectors and read the angle back off it.
function centroid(points) {
  if (!points.length) return null;
  let x = 0, y = 0, lat = 0;
  for (const p of points) {
    x += Math.cos(rad(p.lng));
    y += Math.sin(rad(p.lng));
    lat += p.lat;
  }
  return {
    lat: lat / points.length,
    lng: (Math.atan2(y / points.length, x / points.length) * 180) / Math.PI,
  };
}

function band(lat) {
  const a = Math.abs(lat);
  if (a < 23.5) return "tropics";
  if (a < 45) return "middle";
  if (a < 60) return "north"; // or deep south; the hemisphere counts say which
  return "far";
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (n) => Math.round(n);

// The furthest two pins. Capped because it's a pairwise sweep, and a map with
// hundreds of pins is just as well described by its first hundred.
function widestPair(points) {
  const list = points.slice(0, 120);
  let best = null;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const km = distanceKm(list[i], list[j]);
      if (!best || km > best.km) best = { km, a: list[i].name, b: list[j].name };
    }
  }
  return best;
}

export function pinStats(pins) {
  const placed = pins.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  // Basecamps are a plan's internal detail, not a place on someone's map.
  const points = placed.filter((p) => p.kind !== "stay");
  const been = points.filter((p) => p.kind === "been");
  const want = points.filter((p) => p.kind === "want" || p.kind === "saved");
  const trips = points.filter((p) => p.kind === "trip");

  const mid = centroid(points);
  const bands = {};
  for (const p of points) bands[band(p.lat)] = (bands[band(p.lat)] || 0) + 1;

  const byLat = [...points].sort((a, b) => b.lat - a.lat);
  const fromMid = mid
    ? [...points].map((p) => ({ name: p.name, km: round(distanceKm(mid, p)) })).sort((a, b) => b.km - a.km)
    : [];

  return {
    total: points.length,
    unplaced: pins.length - placed.length,
    counts: { been: been.length, want: want.length, trips: trips.length },
    hemispheres: {
      north: points.filter((p) => p.lat >= 0).length,
      south: points.filter((p) => p.lat < 0).length,
      east: points.filter((p) => p.lng >= 0).length,
      west: points.filter((p) => p.lng < 0).length,
    },
    bands,
    centroid: mid ? { lat: +mid.lat.toFixed(2), lng: +mid.lng.toFixed(2) } : null,
    meanLat: points.length ? +mean(points.map((p) => p.lat)).toFixed(1) : null,
    // How far the places they want sit from the places they've actually been.
    reachKm: been.length && want.length
      ? round(mean(want.map((w) => Math.min(...been.map((b) => distanceKm(w, b))))))
      : null,
    spreadKm: mid && points.length ? round(mean(fromMid.map((f) => f.km))) : null,
    widest: widestPair(points),
    northernmost: byLat[0]?.name || null,
    southernmost: byLat[byLat.length - 1]?.name || null,
    furthest: fromMid[0] || null,
    noted: pins.filter((p) => p.yourNote).map((p) => ({ name: p.name, kind: p.kind, note: p.yourNote })),
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The offline reading: arithmetic stated plainly, and honest that it is only that.
export function offlineInsight(stats) {
  const { counts, hemispheres, bands, total } = stats;
  const leaning = hemispheres.north >= hemispheres.south ? "northern" : "southern";
  // The count for the side it leans to - this always gave the northern count,
  // so two pins in New Zealand and one in London read "1 of 3 sit in the
  // southern hemisphere". And the mean keeps its side: with pins both sides of
  // the equator, a bare "7.7°" says nothing about which.
  const leaningCount = leaning === "northern" ? hemispheres.north : hemispheres.south;
  const meanAt = stats.meanLat === null ? "" : `${Math.abs(stats.meanLat)}°${stats.meanLat < 0 ? "S" : "N"}`;
  const far = (bands.north || 0) + (bands.far || 0);
  const warm = bands.tropics || 0;

  const headline =
    total === 0 ? "An empty map"
    : far > warm && far >= total / 2 ? "A map that leans cold"
    : warm > far && warm >= total / 2 ? "A map that leans warm"
    : counts.want > counts.been * 2 ? "More wanting than going"
    : "A map still finding its shape";

  // Three, chosen by what this particular map actually has to say.
  const observations = [
    {
      label: "The balance",
      detail: `${plural(counts.been, "place")} you've been, ${plural(counts.want, "place")} you want.`,
    },
  ];
  if (stats.meanLat !== null) {
    observations.push({
      label: "Where it sits",
      detail: `${leaningCount} of ${total} sit in the ${leaning} hemisphere, averaging ${meanAt}.`,
    });
  }
  if (stats.reachKm !== null) {
    observations.push({
      label: "Reach",
      detail: `What you want sits about ${stats.reachKm.toLocaleString("en-US")} km from anywhere you've been.`,
    });
  } else if (stats.widest) {
    observations.push({
      label: "The widest gap",
      detail: `${stats.widest.a} to ${stats.widest.b}: ${round(stats.widest.km).toLocaleString("en-US")} km.`,
    });
  }

  const reading =
    total === 0
      ? "Nothing is pinned yet. Save a few places and the map will have something to say."
      : `${plural(total, "pin")}, ${leaning}-leaning, averaging ${meanAt} of latitude. ` +
        (counts.been ? `You've been to ${counts.been}; ${counts.want} are still ahead of you.` : "None of them are places you've been yet.");

  return {
    offline: true,
    headline,
    reading,
    observations,
    blindSpot: stats.hemispheres.south === 0 && total > 2
      ? "Everything you've pinned is north of the equator."
      : stats.unplaced
        ? `${plural(stats.unplaced, "pin")} still ${stats.unplaced === 1 ? "has" : "have"} no coordinates, so nothing here counts ${stats.unplaced === 1 ? "it" : "them"}.`
        : "This is a count, not a reading. It can't tell you what you're avoiding.",
    nextMove: "", // the offline banner already says to add a key; no need to say it twice
    stats,
  };
}
