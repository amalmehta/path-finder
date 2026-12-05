// Mountains drawn the way you would draw them: one peak, properly, then a
// thousand of it.
//
// Polygons were the wrong tool. However many you lay along a line they stay
// flat shapes with flat edges, and a range built out of them reads as streaks
// or as blobs depending only on how long you make them. What reads as ground
// is light: a lit face, a dark face, and a shadow thrown the same way for
// every summit on the map.
//
// So the pipeline is the one you would use by hand. Draw a single sharp
// mountain - hard edges, bright west face, dark east face. Blur it, which is
// what turns a cut-out into something with air in front of it. Shrink it.
// Stamp it a thousand times at different sizes and angles, overlapping, so
// the shadows of one fall across the next. Then blur the whole sheet again,
// gently, so it is a mountain range and not a thousand stickers.

const LIGHT_FROM = -Math.PI * 0.75; // north-west, where a map's light always comes from

// --- the silhouettes ---------------------------------------------------------
//
// One triangle stamped a thousand times is a thousand triangles. Rotating and
// scaling it does not help: the eye reads the repeat long before it reads the
// range, and the first version of this looked like a row of tents.
//
// So there are a handful of profiles instead, built rather than drawn: a crest
// walked from one base corner up to a summit and down to the other, with the
// summit off centre and the slopes broken by smaller tops on the way. Each one
// is generated once from a fixed seed, so the set is the same in the app and
// in an exported map, and the Alps do not reshape themselves between them.

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = Math.imul(a ^ (a >>> 16), 0x21f0aaad);
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
    return ((t ^= t >>> 15) >>> 0) / 4294967296;
  };
}

const BOX = { w: 20, top: -21, base: 15 };

/**
 * A set of mountain profiles, as crest lines across a fixed box.
 *
 * `apex` is the index of the highest point, which is what splits the lit face
 * from the dark one - the ridge between them is the whole of the illusion, so
 * it has to be a real point on the crest and not a guess at the middle.
 */
export function peakShapes(count = 6) {
  const shapes = [];
  for (let n = 0; n < count; n++) {
    const rnd = seeded(0x51ed + n * 7919);
    const steps = 7 + Math.floor(rnd() * 4);
    // Off centre, and differently off centre each time.
    const apex = Math.max(1, Math.min(steps - 2, Math.round(steps * (0.3 + rnd() * 0.4))));

    const crest = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = -BOX.w + t * BOX.w * 2;
      // A ridge rising to the summit and falling away, with the fall steeper
      // on one side than the other.
      const away = Math.abs(i - apex) / Math.max(apex, steps - apex);
      let h = 1 - away ** (i < apex ? 1.35 : 0.9);
      // Lesser tops on the shoulders, which is what stops it being a cone.
      h += (rnd() - 0.45) * 0.18 * (1 - away);
      h = Math.max(0.04, Math.min(1, h));
      crest.push([Math.round(x * 100) / 100, Math.round((BOX.base + (BOX.top - BOX.base) * h) * 100) / 100]);
    }
    crest[apex][1] = BOX.top; // the summit is the summit
    shapes.push({ crest, apex });
  }
  return shapes;
}

/** The outline of a profile, as a closed ring. */
export function silhouette(shape) {
  return [[-BOX.w, BOX.base], ...shape.crest, [BOX.w, BOX.base]];
}

/** The lit half: up the crest to the summit, then straight down and back. */
export function litFace(shape) {
  return [[-BOX.w, BOX.base], ...shape.crest.slice(0, shape.apex + 1), [shape.crest[shape.apex][0], BOX.base]];
}

 // north-west, where a map's light always comes from

/**
 * One mountain, drawn sharp and then softened.
 *
 * Returns a small canvas to be stamped, not a shape to be filled. The blur is
 * the point: a hard-edged triangle looks like a triangle at any size, and the
 * same triangle with two pixels of blur looks like something with a slope.
 */
function peakSprite({ size, shape, rock, lit, shade, snow }) {
  const pad = Math.round(size * 0.4);
  const side = size + pad * 2;
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = side;
  const ctx = sheet.getContext("2d");

  const scale = size / (BOX.w * 2);
  const put = ([x, y]) => [side / 2 + x * scale, side / 2 + y * scale];
  const trace = (points) => {
    ctx.beginPath();
    points.forEach((p, i) => {
      const [x, y] = put(p);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.closePath();
  };

  // What it throws, first and lowest.
  ctx.save();
  ctx.translate(Math.cos(LIGHT_FROM + Math.PI) * size * 0.17, Math.sin(LIGHT_FROM + Math.PI) * size * 0.17);
  trace(silhouette(shape));
  ctx.fillStyle = shade;
  ctx.globalAlpha = 0.5;
  ctx.fill();
  ctx.restore();

  // The whole mass, in the colour of the face turned away from the light.
  trace(silhouette(shape));
  ctx.fillStyle = rock;
  ctx.fill();

  // Then the half the sun is on, which is what makes it a shape and not a blot.
  trace(litFace(shape));
  ctx.fillStyle = lit;
  ctx.fill();

  if (snow) {
    const top = shape.crest[shape.apex];
    const cap = [
      [top[0] - BOX.w * 0.17, top[1] + 9],
      top,
      [top[0] + BOX.w * 0.17, top[1] + 9],
      [top[0], top[1] + 4.5],
    ];
    trace(cap);
    ctx.fillStyle = snow;
    ctx.fill();
  }

  // Softened - enough to take the cut-out edge off, not enough to lose the
  // ridge, which is the line doing all the work.
  const soft = document.createElement("canvas");
  soft.width = soft.height = side;
  const sctx = soft.getContext("2d");
  sctx.filter = `blur(${Math.max(0.5, size * 0.04)}px)`;
  sctx.drawImage(sheet, 0, 0);
  return soft;
}

const SHAPES = peakShapes();

/**
 * The layer itself.
 *
 * A canvas rather than vectors, which also fixes the thing polygons could not:
 * peaks are stamped at a size measured in screen pixels, so a range is legible
 * with the whole world in frame and still has summits in it close up, instead
 * of shrinking into nothing with the land.
 */
// How far past each edge of the view the sheet is drawn, as a share of the
// view. While a zoom is under way the sheet is only scaled, not redrawn, so
// this is what there is to show at the edges on the way out.
const PADDING = 0.25;

export function mountainLayer(L, ranges, theme) {
  return new (L.Layer.extend({
    onAdd(map) {
      this._map = map;
      this._canvas = L.DomUtil.create("canvas", "leaflet-mountains");
      this._canvas.style.position = "absolute";
      this._canvas.style.pointerEvents = "none";
      this._canvas.style.transformOrigin = "0 0";
      // Scaled by the browser along with the land while a zoom animates, the
      // way Leaflet's own vector layers are, then redrawn sharp once it lands.
      if (map._zoomAnimated) L.DomUtil.addClass(this._canvas, "leaflet-zoom-animated");
      (map.getPane("basemap") || map.getPanes().overlayPane).appendChild(this._canvas);
      map.on(this._events(), this);
      // A frame after the land and the pins rather than before them: the first
      // draw is 75-85 ms, the longest single piece of opening the map.
      this._schedule();
    },

    onRemove(map) {
      map.off(this._events(), this);
      if (this._frame) cancelAnimationFrame(this._frame);
      this._frame = null;
      this._canvas?.remove();
      this._canvas = null;
    },

    _events() {
      const events = { moveend: this._schedule, zoomend: this._schedule, resize: this._schedule, zoom: this._onZoom };
      if (this._map._zoomAnimated) events.zoomanim = this._onAnimZoom;
      return events;
    },

    // A zoom ends with zoomend and moveend together; one redraw does for both.
    _schedule() {
      if (this._frame) return;
      this._frame = requestAnimationFrame(() => {
        this._frame = null;
        this._draw();
      });
    },

    _onAnimZoom(e) {
      this._transform(e.center, e.zoom);
    },

    // Pinch zooms, the wheel and flights move a frame at a time without a
    // zoomanim. Scaled along with them - and redrawn on the spot once the
    // sheet has shrunk far enough that its edges would come into view, or
    // grown far enough to go soft. A redraw is ~12ms, inside a frame.
    _onZoom() {
      const map = this._map;
      const zoom = map.getZoom();
      const scale = this._drawnAt ? map.getZoomScale(zoom, this._drawnAt.zoom) : 1;
      if (scale < 0.8 || scale > 2) this._draw();
      else this._transform(map.getCenter(), zoom);
    },

    // Where the sheet drawn for the last view sits, and how big, at this one.
    _transform(center, zoom) {
      const map = this._map;
      if (!this._canvas || !this._drawnAt) return;
      const scale = map.getZoomScale(zoom, this._drawnAt.zoom);
      const half = map.getSize().multiplyBy(0.5 + PADDING);
      const offset = half
        .multiplyBy(-scale)
        .add(map.project(this._drawnAt.center, zoom))
        .subtract(map._getNewPixelOrigin(center, zoom));
      if (L.Browser.any3d) L.DomUtil.setTransform(this._canvas, offset, scale);
      else L.DomUtil.setPosition(this._canvas, offset);
    },

    _draw() {
      const map = this._map;
      if (!map || !this._canvas) return;
      const view = map.getSize();
      // Nothing to draw into yet. A map built before its container has been
      // laid out - which is every cold first load - reports 0x0 here, and a
      // sheet of that size throws on the first drawImage, taking the rest of
      // the basemap down with it. The resize listener brings us back.
      if (view.x < 1 || view.y < 1) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const margin = view.multiplyBy(PADDING).round();
      const size = view.add(margin.multiplyBy(2));

      const canvas = this._canvas;
      canvas.width = size.x * dpr;
      canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint(margin.multiplyBy(-1)));
      this._drawnAt = { center: map.getCenter(), zoom: map.getZoom() };

      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);

      // Everything is stamped onto a sheet of its own so the last blur can be
      // applied to the range rather than to each peak again.
      // Kept between redraws rather than made new each time.
      const sheet = (this._sheet = this._sheet || document.createElement("canvas"));
      sheet.width = canvas.width;
      sheet.height = canvas.height;
      const sctx = sheet.getContext("2d");
      // Drawn in the view's own coordinates, shifted over by the margin.
      sctx.setTransform(dpr, 0, 0, dpr, margin.x * dpr, margin.y * dpr);

      // How big a peak is on screen now. Measured from the map rather than
      // assumed, so one degree is one degree whatever the zoom.
      const a = map.latLngToContainerPoint([0, 0]);
      const b = map.latLngToContainerPoint([0, 1]);
      const pxPerDegree = Math.abs(b.x - a.x) || 1;

      // The ground the summits stand on.
      //
      // Stamps alone read as scattered glyphs - a row of little mountains on
      // an otherwise flat country - because a range is not a line of separate
      // peaks, it is high ground with peaks coming out of it. So the ridges
      // are stroked first, soft and wide, and the summits are laid over them.
      // Strokes are measured in screen pixels, which is also what keeps the
      // range visible when the whole world is in frame.
      //
      // Each ridge is projected and traced once and stroked for both passes;
      // tracing it again per pass doubled the projections for nothing.
      const ridges = [];
      for (const range of ranges) {
        for (const ridge of range.ridges) {
          const line = new Path2D();
          ridge.forEach((point, i) => {
            const at = map.latLngToContainerPoint(point);
            if (i) line.lineTo(at.x, at.y); else line.moveTo(at.x, at.y);
          });
          ridges.push(line);
        }
      }
      sctx.save();
      sctx.lineCap = "round";
      sctx.lineJoin = "round";
      sctx.strokeStyle = theme.hills[1];
      for (const [width, alpha] of [[16, 0.1], [9, 0.12]]) {
        sctx.globalAlpha = alpha;
        sctx.lineWidth = width;
        for (const line of ridges) sctx.stroke(line);
      }
      sctx.restore();

      const pad = 80;
      let drawn = 0;
      for (const range of ranges) {
        for (const peak of range.massifs) {
          const at = map.latLngToContainerPoint(peak.c);
          if (at.x < -margin.x - pad || at.y < -margin.y - pad || at.x > view.x + margin.x + pad || at.y > view.y + margin.y + pad) continue;

          const degrees = peak.r.reduce((t, r) => t + r, 0) / peak.r.length;
          // Floored and capped: below a few pixels a summit is noise, and above
          // sixty it is a hill the size of a country.
          const px = Math.max(6, Math.min(96, degrees * pxPerDegree * 4.4));
          // Which profile this summit wears, and how heavy it sits. Both come
          // off the peak's own stored angle, so they never change between
          // redraws and never line up into a pattern either.
          const pick = Math.floor(Math.abs((peak.a || 0) * 1000)) % SHAPES.length;
          const sprite = this._sprite(px, peak.cap, pick);
          if (!sprite) continue;

          // Turned, but never far: a summit lit from the north-west stops
          // looking lit if you spin it. Set outright rather than through
          // save/translate/rotate/restore, which is four calls and a saved
          // state per summit, a thousand times a redraw.
          const turn = ((peak.a || 0) % 1 - 0.5) * 0.5;
          const cos = Math.cos(turn) * dpr;
          const sin = Math.sin(turn) * dpr;
          sctx.setTransform(cos, sin, -sin, cos, (at.x + margin.x) * dpr, (at.y + margin.y) * dpr);
          // A range is not one flat tone: some summits stand out of it and
          // some sit back into it.
          const weight = 0.68 + ((Math.abs((peak.a || 0) * 97) % 1)) * 0.28;
          sctx.globalAlpha = peak.cap ? 0.95 : weight;
          sctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2, sprite.width, sprite.height);
          drawn++;
        }
      }

      // And softened once more, over the whole sheet, so a range is a range
      // rather than a thousand stickers.
      ctx.filter = "blur(1.6px)";
      ctx.drawImage(sheet, 0, 0, size.x, size.y);
      ctx.filter = "none";
      this._drawn = drawn;
    },

    // Sprites are expensive and there are only ever a handful of sizes worth
    // keeping, so they are rounded and cached.
    _sprite(px, capped, pick) {
      this._cache = this._cache || new Map();
      const step = Math.max(4, Math.round(px / 3) * 3);
      const key = `${step}:${pick}:${capped ? "s" : "r"}`;
      if (!this._cache.has(key)) {
        this._cache.set(key, peakSprite({
          size: step,
          shape: SHAPES[pick],
          rock: theme.hills[2],
          lit: theme.hills[0],
          shade: theme.ridge,
          snow: capped ? theme.snow : null,
        }));
      }
      return this._cache.get(key);
    },
  }))();
}
