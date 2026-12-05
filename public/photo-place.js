// photo-place: moved out of app.js, which it still shares state and helpers with.
import { el, $, clear, glide, still } from "./dom.js";
import { gpsFromJpeg } from "./exif.js";
import { api, banner, show, spinner } from "./app.js";
import { applyMap, map } from "./map.js";
import { askInline, makePin } from "./pins.js";

// --- placing a photograph ----------------------------------------------------
//
// Paste or drop a picture onto the map and it works out where it was taken.
//
// Two routes to the answer, cheapest first. A photo off a phone usually has
// the coordinates written into it by the camera, and when it does, that is
// read here and the picture never leaves this machine - no call, no cost, no
// upload, and an answer that is exact rather than inferred. Only a photo with
// nothing in it is sent to be looked at.
//
// Either way nothing is pinned until it has been read and agreed with. A model
// confidently wrong about a photograph should cost a glance, not a wrong pin.

// What the Messages API reads happily, and what a phone photo shrinks to
// without losing anything that helps place it.
const PHOTO_EDGE = 1568;

let photoBusy = false;

/** Shrink to something that travels, and strip whatever rode along with it. */
async function shrinkImage(blob) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    // A file that claims to be an image and is not, or a format this browser
    // has no decoder for. The browser's own message for this is "The source
    // image could not be decoded", which tells nobody anything.
    throw new Error("This browser can't read that picture. JPEG, PNG or WebP.");
  }
  const scale = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  // Through a canvas, so only the pixels survive: the location, the camera
  // serial, the timestamp and everything else in the file stay here.
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** The picture out of a paste, a drop or a file field - or nothing. */
function imageFrom(source) {
  const items = source?.clipboardData?.items || source?.dataTransfer?.items;
  if (items) {
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
    }
  }
  const files = source?.dataTransfer?.files || source?.target?.files;
  for (const file of files || []) if (file.type.startsWith("image/")) return file;
  return null;
}

async function placePhoto(file) {
  if (photoBusy) return;
  photoBusy = true;

  const host = clear($("#map-photo"));
  host.hidden = false;
  const shown = el("img", { class: "photo-shot", alt: "" });
  const said = el("div", { class: "photo-said" }, spinner("Looking at it…"));
  host.append(el("div", { class: "photo-card" }, shown, said));
  host.scrollIntoView({ block: "nearest", behavior: glide() });

  const show = (node) => clear(said).append(node);
  const done = () => { photoBusy = false; };

  try {
    shown.src = URL.createObjectURL(file);

    // The camera's own answer first. It is exact, it is free, and taking it
    // means the photograph never goes anywhere.
    const own = gpsFromJpeg(await file.arrayBuffer());
    if (own) {
      show(photoFound({
        placed: true,
        name: "",
        lat: own.lat,
        lng: own.lng,
        confidence: "exact",
        what: "",
        how: "",
        source: "exif",
        alternatives: [],
      }, file));
      return done();
    }

    const image = await shrinkImage(file);
    const guess = await api("/map/photo", "POST", { image });
    show(photoFound(guess, file));
  } catch (err) {
    show(el("div", {},
      banner(err.message, "error"),
      el("button", { class: "btn ghost small", text: "Close", onclick: () => photoClose() }),
    ));
  }
  done();
}

function photoClose() {
  const host = $("#map-photo");
  if (host) { clear(host).hidden = true; }
}

/** The answer, as something to agree with rather than something already done. */
function photoFound(guess, file) {
  const box = el("div");

  if (guess.source === "exif") {
    box.append(el("p", { class: "photo-how" },
      el("b", { text: "The camera recorded where this was taken." }),
      " Read here on your machine — the picture was never sent anywhere.",
    ));
  } else {
    if (guess.what) box.append(el("p", { class: "photo-what", text: guess.what }));
    if (guess.how) box.append(el("p", { class: "photo-how muted", text: guess.how }));
  }

  if (!guess.placed) {
    box.append(
      el("p", { class: "muted", text: "Nothing in it says where it is. You can still put it somewhere by hand — click the map." }),
      el("div", { class: "row" }, el("button", { class: "btn ghost", text: "Close", onclick: photoClose })),
    );
    return box;
  }

  // A name to pin under. The model supplies one; EXIF gives coordinates and
  // nothing else, so that one is asked for.
  const name = el("input", {
    type: "text", class: "photo-name",
    placeholder: "What is this place called?",
    value: guess.name || "",
  });

  const where = [
    guess.confidence === "approximate" ? "roughly" : null,
    `${guess.lat.toFixed(4)}, ${guess.lng.toFixed(4)}`,
  ].filter(Boolean).join(" ");

  const pin = el("button", { class: "btn", text: "Put it on the map" });
  const said = el("span", { class: "muted" });

  const at = { lat: guess.lat, lng: guess.lng };
  const coords = el("span", { class: "muted photo-coords", text: where });

  pin.addEventListener("click", async () => {
    const what = name.value.trim();
    if (!what) { name.focus(); said.textContent = "Give it a name first."; return; }
    pin.disabled = true;
    said.textContent = "Pinning…";
    try {
      const out = await makePin(
        {
          name: what, kind: "been", lat: at.lat, lng: at.lng,
          note: guess.source === "exif"
            ? "Placed from a photograph's own GPS."
            : `Placed from a photograph. ${guess.how}`.trim(),
        },
        (q) => askInline(box, q),
      );
      if (!out.made) {
        said.textContent = "";
        pin.disabled = false;
        return;
      }
      applyMap(out.map, false);
      said.textContent = "";
      clear(box).append(el("p", { class: "photo-what", text: `${what} is on the map.` }),
        el("div", { class: "row" }, el("button", { class: "btn ghost", text: "Close", onclick: photoClose })));
      map?.flyTo([at.lat, at.lng], Math.max(map.getZoom(), 6), { duration: 0.8, animate: !still() });
    } catch (err) {
      said.textContent = err.message;
      pin.disabled = false;
    }
  });

  box.append(
    el("div", { class: "photo-where" }, name, coords),
    el("div", { class: "row photo-actions" }, pin, el("button", {
      class: "btn ghost", text: "Not right", onclick: photoClose,
    }), said),
  );

  // Where it could also be. Picking one swaps the coordinates under the button
  // rather than starting again.
  if (guess.alternatives?.length) {
    const others = el("div", { class: "photo-others" },
      el("p", { class: "muted", text: "Or it could be:" }));
    const rows = [];
    const choose = (alt, row) => {
      at.lat = alt.lat;
      at.lng = alt.lng;
      if (alt.name) name.value = alt.name;
      coords.textContent = `${alt.lat.toFixed(4)}, ${alt.lng.toFixed(4)}`;
      for (const r of rows) r.classList.toggle("is-picked", r === row);
    };
    for (const alt of guess.alternatives) {
      const row = el("button", { class: "photo-other" },
        el("b", { text: alt.name }),
        el("span", { class: "muted", text: alt.why }));
      row.addEventListener("click", () => choose(alt, row));
      rows.push(row);
      others.append(row);
    }
    box.append(others);
  }

  return box;
}

/**
 * Paste and drop, while the map is the view being looked at.
 *
 * On document rather than on the map itself: a paste goes to whatever has
 * focus, and on a screen whose whole point is a map there is usually nothing
 * focused at all.
 */
export function watchForPhotos() {
  const onMap = () => $("#view-map")?.classList.contains("active");

  document.addEventListener("paste", (e) => {
    if (!onMap()) return;
    // Not while somebody is pasting text into a field.
    const into = /** @type {HTMLElement} */ (e.target);
    if (into?.tagName === "INPUT" || into?.tagName === "TEXTAREA" || into?.isContentEditable) return;
    const file = imageFrom(e);
    if (!file) return;
    e.preventDefault();
    placePhoto(file);
  });

  const frame = $(".map-frame");
  if (!frame) return;

  const hold = (on) => frame.classList.toggle("is-dropping", on);
  frame.addEventListener("dragover", (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    hold(true);
  });
  // The map fills the frame, so a leave fires from tiles inside it: only
  // drop the outline once the drag has really gone outside the frame.
  frame.addEventListener("dragleave", (e) => {
    if (!frame.contains(/** @type {Node} */ (e.relatedTarget))) hold(false);
  });
  frame.addEventListener("drop", (e) => {
    const files = [...(e.dataTransfer?.types || [])].includes("Files");
    // Any dropped file is ours, or the browser opens it in place of the app.
    if (files) e.preventDefault();
    hold(false);
    const file = imageFrom(e);
    if (!file) {
      if (files) {
        const host = clear($("#map-photo"));
        host.hidden = false;
        host.append(banner("Only photographs can be placed on the map. That file was left alone."));
      }
      return;
    }
    placePhoto(file);
  });
}

