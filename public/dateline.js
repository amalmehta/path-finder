// Shared by the map in the browser and the loading screen the server draws
// into the page, so the world on the splash is the same world the map shows.

// Leaflet draws the world flat, so a coastline crossing the 180° meridian - the far
// east of Russia - would streak a band across the whole map. Make each ring
// continuous in longitude, then repeat it on the far side where it spills over.
export function acrossDateline(geojson) {
  const geometries =
    geojson.type === "FeatureCollection" ? geojson.features.map((f) => f.geometry)
    : geojson.type === "Feature" ? [geojson.geometry]
    : [geojson];

  const unwrap = (line) => {
    const out = [line[0]];
    for (let i = 1; i < line.length; i++) {
      let lng = line[i][0];
      const prev = out[i - 1][0];
      while (lng - prev > 180) lng -= 360;
      while (lng - prev < -180) lng += 360;
      out.push([lng, line[i][1]]);
    }
    return out;
  };
  const shift = (lines, by) => lines.map((line) => line.map(([lng, lat]) => [lng + by, lat]));

  const polygons = [];
  const lines = [];
  for (const g of geometries) {
    const isLine = g.type === "LineString" || g.type === "MultiLineString";
    const parts =
      g.type === "Polygon" ? [g.coordinates]
      : g.type === "MultiPolygon" ? g.coordinates
      : g.type === "LineString" ? [[g.coordinates]]
      : g.type === "MultiLineString" ? g.coordinates.map((line) => [line])
      : [];
    for (const part of parts) {
      const copies = [part];
      // Antarctica wraps the pole and is already cut at 180°; leave it be.
      if (!part[0].some(([, lat]) => lat < -80)) {
        const fixed = part.map(unwrap);
        let min = Infinity;
        let max = -Infinity;
        for (const [lng] of fixed[0]) {
          if (lng < min) min = lng;
          if (lng > max) max = lng;
        }
        copies[0] = fixed;
        if (max > 180) copies.push(shift(fixed, -360));
        if (min < -180) copies.push(shift(fixed, 360));
      }
      for (const copy of copies) {
        if (isLine) lines.push(...copy);
        else polygons.push(copy);
      }
    }
  }

  return {
    type: "FeatureCollection",
    features: [
      polygons.length && { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: polygons } },
      lines.length && { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } },
    ].filter(Boolean),
  };
}
