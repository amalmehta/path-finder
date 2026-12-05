// Shared by the map in the browser and the map that gets exported, so the two
// cannot drift apart. The server sends each lump of high ground as a centre
// and a handful of radii rather than a finished polygon - a tenth of the bytes
// - and both ends grow the same shape out of it with this.

/** Degrees of longitude shrink toward the poles. */
const squeeze = (lat) => Math.max(0.2, Math.cos((lat * Math.PI) / 180));

/**
 * One lump of ground as a closed ring.
 *
 * `scale` below 1 gives the higher ground inside the same lump, which is how
 * a massif gets its shoulders: the same shape drawn smaller, two or three
 * times over, reads as something rising rather than a flat patch.
 */
export function massifRing(blob, scale = 1) {
  const [lat, lng] = blob.c;
  const n = blob.r.length;
  // Massifs run along their range rather than east to west, so the long axis
  // is turned to follow it. Without this a range trending north-east came out
  // as a string of beads instead of a chain of ridges.
  const cos = Math.cos(blob.a || 0);
  const sin = Math.sin(blob.a || 0);
  const ring = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    const d = blob.r[k] * scale;
    // Barely out of round. Drawing these long was what made a range read as
    // streaks: a summit seen from above is a lump, not a smear. A volcano is
    // rounder still, because from above that is exactly what one is.
    const along = blob.cone ? 1.02 : 1.12;
    const across = blob.cone ? 0.98 : 0.88;
    const x = Math.cos(t) * d * along;
    const y = Math.sin(t) * d * across;
    ring.push([
      round(lat + (x * sin + y * cos)),
      round(lng + (x * cos - y * sin) / squeeze(lat)),
    ]);
  }
  return ring;
}

/**
 * Every peak of every range at one height, ready for a multi-polygon.
 *
 * `only` narrows it to the summits worth recognising, which get one extra
 * pale pass on top of the rest.
 */
export function massifRings(ranges, scale, only = null, every = 1) {
  const out = [];
  for (const range of ranges) {
    range.massifs.forEach((blob, i) => {
      if (only === "capped" && !blob.cap) return;
      // Every nth, for the coarse pass that has to read from a long way out.
      if (every > 1 && i % every) return;
      out.push(massifRing(blob, scale));
    });
  }
  return out;
}

const round = (n) => Math.round(n * 1000) / 1000;
