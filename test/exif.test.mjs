// Reading a camera's own coordinates out of a JPEG.
//
// The bytes here are built, not fixtured, so the test says what a JPEG with
// GPS in it actually looks like - and so the awkward cases (little-endian,
// south and west, a truncated file, a camera with no fix) can be made on
// purpose rather than hunted for.
import assert from "node:assert/strict";
import { gpsFromJpeg } from "../public/exif.js";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

/**
 * A minimal JPEG carrying one GPS block.
 *
 * SOI, then an APP1 segment holding a TIFF header, an IFD0 whose single entry
 * points at a GPS directory, and that directory's four tags. Nothing else -
 * there is no image in it, and the reader never looks for one.
 */
function jpegWithGps({ lat, lng, latRef = "N", lngRef = "E", big = true, extraSegment = false } = {}) {
  const dms = (deg) => {
    const d = Math.floor(deg);
    const m = Math.floor((deg - d) * 60);
    const s = Math.round(((deg - d) * 60 - m) * 60 * 100) / 100;
    return [[d, 1], [m, 1], [Math.round(s * 100), 100]];
  };

  const body = [];
  const u8 = (v) => body.push(v & 0xff);
  const u16 = (v) => (big ? body.push((v >> 8) & 0xff, v & 0xff) : body.push(v & 0xff, (v >> 8) & 0xff));
  const u32 = (v) => (big
    ? body.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)
    : body.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff));

  // Everything below is offset from the start of the TIFF header, which is
  // where body[0] is.
  const GPS_IFD_AT = 8 + 2 + 12 + 4;        // after IFD0's one entry and its next-offset
  const VALUES_AT = GPS_IFD_AT + 2 + 4 * 12 + 4; // after the GPS directory's four entries

  big ? u16(0x4d4d) : u16(0x4949);
  u16(0x2a);
  u32(8); // IFD0 starts right after this header

  u16(1);          // IFD0: one entry
  u16(0x8825);     // GPSInfoIFDPointer
  u16(4); u32(1);  // one long
  u32(GPS_IFD_AT);
  u32(0);          // no IFD1

  u16(4); // the GPS directory: four entries
  u16(1); u16(2); u32(2); body.push(latRef.charCodeAt(0), 0, 0, 0); // GPSLatitudeRef
  u16(2); u16(5); u32(3); u32(VALUES_AT);                            // GPSLatitude
  u16(3); u16(2); u32(2); body.push(lngRef.charCodeAt(0), 0, 0, 0); // GPSLongitudeRef
  u16(4); u16(5); u32(3); u32(VALUES_AT + 24);                       // GPSLongitude
  u32(0);

  for (const [n, d] of dms(Math.abs(lat))) { u32(n); u32(d); }
  for (const [n, d] of dms(Math.abs(lng))) { u32(n); u32(d); }

  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...body]; // "Exif\0\0" then the TIFF block
  const app1 = [0xff, 0xe1, ((exif.length + 2) >> 8) & 0xff, (exif.length + 2) & 0xff, ...exif];

  // A real camera writes a JFIF or XMP segment before the EXIF one, so the
  // reader has to walk the chain rather than assume APP1 is first.
  const before = extraSegment ? [0xff, 0xe0, 0x00, 0x08, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01] : [];

  return new Uint8Array([0xff, 0xd8, ...before, ...app1, 0xff, 0xda, 0x00, 0x02]).buffer;
}

const near = (got, want, what) =>
  assert.ok(Math.abs(got - want) < 0.001, `${what}: ${got} is not near ${want}`);

test("coordinates a phone wrote into a photo come straight back", () => {
  const at = gpsFromJpeg(jpegWithGps({ lat: 37.3382, lng: 121.8863, lngRef: "W" }));
  assert.ok(at, "found something");
  near(at.lat, 37.3382, "lat");
  near(at.lng, -121.8863, "lng");
});

test("the hemisphere comes from the reference tag, not the sign", () => {
  // EXIF stores degrees unsigned and says which side of the equator and
  // meridian separately. Getting this wrong puts Sydney off West Africa.
  const sydney = gpsFromJpeg(jpegWithGps({ lat: 33.8688, lng: 151.2093, latRef: "S", lngRef: "E" }));
  near(sydney.lat, -33.8688, "lat");
  near(sydney.lng, 151.2093, "lng");

  const quito = gpsFromJpeg(jpegWithGps({ lat: 0.1807, lng: 78.4678, latRef: "S", lngRef: "W" }));
  near(quito.lat, -0.1807, "lat");
  near(quito.lng, -78.4678, "lng");
});

test("little-endian EXIF reads the same as big-endian", () => {
  // Both are in the wild and the byte order is declared in the file itself.
  const at = gpsFromJpeg(jpegWithGps({ lat: 64.1466, lng: 21.9426, lngRef: "W", big: false }));
  near(at.lat, 64.1466, "lat");
  near(at.lng, -21.9426, "lng");
});

test("the EXIF segment is found behind other segments", () => {
  const at = gpsFromJpeg(jpegWithGps({ lat: 51.5072, lng: 0.1276, lngRef: "W", extraSegment: true }));
  near(at.lat, 51.5072, "lat");
  near(at.lng, -0.1276, "lng");
});

test("a camera that never got a fix is not at null island", () => {
  // Zeroes are what gets written when the GPS block exists but is empty, and
  // (0, 0) is open ocean, so it has to read as "nowhere" rather than a place.
  assert.equal(gpsFromJpeg(jpegWithGps({ lat: 0, lng: 0 })), null);
});

test("everything without coordinates in it reads as nothing, not an error", () => {
  const nothing = [
    ["an empty buffer", new ArrayBuffer(0)],
    ["two bytes", new Uint8Array([0xff, 0xd8]).buffer],
    ["a PNG", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).buffer],
    ["a JPEG with no EXIF", new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 1, 2, 3]).buffer],
    ["junk", new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer],
  ];
  for (const [what, buf] of nothing) assert.equal(gpsFromJpeg(buf), null, what);
});

test("a photo cut off mid-EXIF reads as nothing rather than throwing", () => {
  // A paste that did not finish, or a file read that was interrupted.
  const whole = new Uint8Array(jpegWithGps({ lat: 37.3382, lng: 121.8863, lngRef: "W" }));
  for (const cut of [20, 40, 60, 80, 100]) {
    assert.equal(gpsFromJpeg(whole.slice(0, cut).buffer), null, `cut at ${cut}`);
  }
});

console.log(failures ? `\n${failures} failing\n` : "\nexif: all good\n");
process.exit(failures ? 1 : 0);
