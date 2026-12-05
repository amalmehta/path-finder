// Reading a file of places, and keeping where each one is.
import assert from "node:assert/strict";
import { parsePlaceFile, coordsFromUrl } from "../server/places.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("Google's saved places: the name under location, the point as longitude then latitude", () => {
  const file = JSON.stringify({ type: "FeatureCollection", features: [
    { type: "Feature", geometry: { type: "Point", coordinates: [135.7681, 35.0116] },
      properties: { location: { name: "Kyoto Station", address: "Kyoto" }, Comment: "Arrive here" } },
    { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] },
      properties: { location: { name: "Somewhere unplaced" }, google_maps_url: "https://maps.google.com/?q=64.1466,-21.9426" } },
  ] });
  const out = parsePlaceFile(file);
  assert.deepEqual(out[0], { name: "Kyoto Station", note: "Arrive here", lat: 35.0116, lng: 135.7681, experience: "" });
  assert.deepEqual([out[1].lat, out[1].lng], [64.1466, -21.9426], "0,0 is no place; the link says where");
});

test("a My Maps layer in KML, with CDATA and entities", () => {
  const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark><name>Gjógv &amp; the gorge</name><description><![CDATA[<b>Go</b> early]]></description>
      <Point><coordinates>-6.9411,62.3251,0</coordinates></Point></Placemark>
    <Placemark><name>No point here</name></Placemark></Document></kml>`;
  const out = parsePlaceFile(kml);
  assert.equal(out[0].name, "Gjógv & the gorge");
  assert.equal(out[0].note, "Go early");
  assert.deepEqual([out[0].lat, out[0].lng], [62.3251, -6.9411]);
  assert.equal(out[1].lat, null);
});

test("a Google saved list as CSV: coordinates out of the link, quotes respected", () => {
  const csv = `Title,Note,URL\n"Café, the good one","Try the ""kanelbulle""",https://www.google.com/maps/place/x/@59.3293,18.0686,17z\nLofoten,,https://www.google.com/maps/search/68.2,13.6`;
  const out = parsePlaceFile(csv);
  assert.equal(out[0].name, "Café, the good one");
  assert.equal(out[0].note, 'Try the "kanelbulle"');
  assert.deepEqual([out[0].lat, out[0].lng], [59.3293, 18.0686]);
  assert.deepEqual([out[1].lat, out[1].lng], [68.2, 13.6]);
});

test("any sheet with a name column and latitude and longitude", () => {
  const out = parsePlaceFile("name,latitude,longitude\nPico,38.47,-28.4\npico,1,1");
  assert.equal(out.length, 1, "the same name twice is one place");
  assert.deepEqual([out[0].lat, out[0].lng], [38.47, -28.4]);
});

test("something that isn't a place file is left for the pasted-list reader", () => {
  assert.equal(parsePlaceFile("Porto\nKyoto"), null);
  assert.equal(parsePlaceFile("{not json"), null);
  assert.deepEqual(coordsFromUrl("https://example.com"), { lat: null, lng: null });
});

console.log(failures ? `\n${failures} failing\n` : "\nplace files: all good\n");
process.exit(failures ? 1 : 0);
