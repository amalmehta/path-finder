// Reading the coordinates a camera already wrote into a photo.
//
// Most pictures taken on a phone carry where they were taken, and when one
// does, that answer is better than anything a model can offer: it is exact,
// it is instant, it is free, and it means the picture never has to leave this
// machine to be placed. So this is tried first, and the model only sees the
// photos that have nothing in them.
//
// JPEG only, which is what phones write. A pasted screenshot is a PNG and has
// never been anywhere, so there is nothing here to miss.

const BE = 0x4d4d; // "MM" - big-endian, the usual for EXIF
const GPS_IFD = 0x8825;
const TAG = { latRef: 1, lat: 2, lngRef: 3, lng: 4 };

/**
 * The GPS coordinates in a JPEG's EXIF, or null.
 *
 * Deliberately total: a file that is not a JPEG, is truncated, has no EXIF, or
 * has EXIF with no GPS block all return null rather than throwing. Every one
 * of those is ordinary - most pictures have no GPS - and none of them is worth
 * interrupting somebody over.
 */
export function gpsFromJpeg(buffer) {
  try {
    const view = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer);
    if (view.byteLength < 12 || view.getUint16(0) !== 0xffd8) return null; // not a JPEG

    const app1 = findApp1(view);
    if (app1 === null) return null;

    // TIFF header: byte order, then the offset of the first directory. Every
    // offset inside EXIF is measured from here, not from the file.
    const tiff = app1 + 6;
    const order = view.getUint16(tiff);
    if (order !== BE && order !== 0x4949) return null;
    const big = order === BE;
    if (view.getUint16(tiff + 2, !big) !== 0x2a) return null;

    const ifd0 = tiff + view.getUint32(tiff + 4, !big);
    const gps = findTag(view, ifd0, tiff, big, GPS_IFD);
    if (gps === null) return null;

    const at = tiff + gps;
    const lat = rational3(view, at, tiff, big, TAG.lat);
    const lng = rational3(view, at, tiff, big, TAG.lng);
    if (!lat || !lng) return null;

    const latRef = letter(view, at, tiff, big, TAG.latRef);
    const lngRef = letter(view, at, tiff, big, TAG.lngRef);

    const out = {
      lat: degrees(lat) * (latRef === "S" ? -1 : 1),
      lng: degrees(lng) * (lngRef === "W" ? -1 : 1),
    };

    // A camera that could not get a fix writes zeroes rather than leaving the
    // block out, and null island is not where the picture was taken.
    if (!Number.isFinite(out.lat) || !Number.isFinite(out.lng)) return null;
    if (Math.abs(out.lat) > 90 || Math.abs(out.lng) > 180) return null;
    if (out.lat === 0 && out.lng === 0) return null;

    return out;
  } catch {
    return null; // a malformed file is a file with no coordinates in it
  }
}

/** The offset of the APP1 segment's "Exif\0\0", walking the marker chain. */
function findApp1(view) {
  let at = 2;
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null; // out of step with the markers
    const marker = view.getUint8(at + 1);
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { at += 2; continue; }
    if (marker === 0xda) return null; // image data; any EXIF would have come first
    const length = view.getUint16(at + 2);
    if (length < 2) return null;
    if (marker === 0xe1 && at + 10 <= view.byteLength && view.getUint32(at + 4) === 0x45786966)
      return at + 4;
    at += 2 + length;
  }
  return null;
}

/** The value of one tag in a directory, or null. */
function findTag(view, ifd, tiff, big, wanted) {
  const count = view.getUint16(ifd, !big);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return null;
    if (view.getUint16(entry, !big) === wanted) return view.getUint32(entry + 8, !big);
  }
  return null;
}

/** Degrees, minutes and seconds: three rationals, each a pair of longs. */
function rational3(view, ifd, tiff, big, wanted) {
  const count = view.getUint16(ifd, !big);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (view.getUint16(entry, !big) !== wanted) continue;
    if (view.getUint16(entry + 2, !big) !== 5) return null; // not a rational
    if (view.getUint32(entry + 4, !big) < 3) return null;   // not three of them
    const at = tiff + view.getUint32(entry + 8, !big);
    if (at + 24 > view.byteLength) return null;
    const parts = [];
    for (let j = 0; j < 3; j++) {
      const d = view.getUint32(at + j * 8 + 4, !big);
      parts.push(d === 0 ? 0 : view.getUint32(at + j * 8, !big) / d);
    }
    return parts;
  }
  return null;
}

/** A one-character ASCII tag - "N", "S", "E", "W" - held inline. */
function letter(view, ifd, tiff, big, wanted) {
  const count = view.getUint16(ifd, !big);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (view.getUint16(entry, !big) !== wanted) continue;
    return String.fromCharCode(view.getUint8(entry + 8)).toUpperCase();
  }
  return "";
}

const degrees = (/** @type {number[]} */ dms) => dms[0] + dms[1] / 60 + dms[2] / 3600;
