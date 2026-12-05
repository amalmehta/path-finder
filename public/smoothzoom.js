// Wheel and trackpad zoom that glides instead of stepping.
//
// Leaflet's own wheel zoom gathers a burst of wheel events, then runs one
// 250ms animated step snapped to the zoom grid - and refuses the next burst
// until that step has finished. A trackpad sends a steady stream of small
// events, so a gesture came out as a run of jolts with pauses between them.
//
// This does what Leaflet already does for a two-finger pinch on a touch
// screen: the view follows the gesture a frame at a time, every layer kept up
// by a CSS transform rather than redrawn, and the map settles once - one
// redraw, at the zoom the gesture actually ended on - when it stops.

// Scroll distance for one zoom level, from a wheel or a two-finger scroll.
const PX_PER_LEVEL = 150;
// Chromium sends a trackpad pinch as a wheel event with ctrlKey held and
// deltaY = -100·ln(scale), so this many pixels is exactly one doubling: the
// map stays under the fingers instead of running ahead of them or behind.
const PX_PER_PINCH_LEVEL = 100 * Math.LN2;
// How quickly the view catches up with the gesture. A pinch is followed
// exactly; a mouse wheel's coarse clicks are eased so each reads as a glide.
const EASE_MS = { pinch: 0, trackpad: 40, wheel: 110 };
// Quiet this long after the last event and the gesture is over.
const SETTLE_MS = 140;

export function smoothWheelZoom(L) {
  return L.Handler.extend({
    addHooks() {
      L.DomEvent.on(this._map.getContainer(), "wheel", this._onWheel, this);
      // A drag, a button or a flight taking over ends the glide where it is.
      this._map.on("dragstart", this._finish, this);
      this._map.on("zoomanim", this._yield, this);
    },

    removeHooks() {
      L.DomEvent.off(this._map.getContainer(), "wheel", this._onWheel, this);
      this._map.off("dragstart", this._finish, this);
      this._map.off("zoomanim", this._yield, this);
      this._finish();
    },

    _onWheel(e) {
      const map = this._map;
      L.DomEvent.stop(e);
      // A zoom started some other way is mid-animation; let it land.
      if (map._animatingZoom) return;

      const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? map.getSize().y : 1);
      if (!px) return;
      const kind = e.ctrlKey ? "pinch" : Math.abs(px) >= 50 ? "wheel" : "trackpad";

      if (!this._active) {
        map._stop(); // a pan still coasting from a drag
        this._active = true;
        this._zoom = map.getZoom();
        this._target = this._zoom;
        this._last = performance.now();
        map._moveStart(true, false);
      }

      const levels = -px / (kind === "pinch" ? PX_PER_PINCH_LEVEL : PX_PER_LEVEL);
      this._target = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), this._target + levels));
      this._ease = EASE_MS[kind];
      // The place under the pointer stays under it. Taken from the view as it
      // is this frame, which is where the eye is, not where the zoom is going.
      this._point = map.mouseEventToContainerPoint(e);
      this._anchor = map.containerPointToLatLng(this._point);

      clearTimeout(this._settle);
      this._settle = null;
      this._frame ||= requestAnimationFrame((now) => this._step(now));
    },

    _step(now) {
      this._frame = null;
      if (!this._active) return;
      const map = this._map;

      const gap = this._target - this._zoom;
      const dt = Math.min(64, now - this._last); // a frame lost to a background tab is not a leap
      this._last = now;
      this._zoom = this._ease === 0 || Math.abs(gap) < 0.002
        ? this._target
        : this._zoom + gap * (1 - Math.exp(-dt / this._ease));

      const offset = this._point.subtract(map.getSize().divideBy(2));
      let center = map.unproject(map.project(this._anchor, this._zoom).subtract(offset), this._zoom);
      if (map.options.maxBounds) center = map._limitCenter(center, this._zoom, map.options.maxBounds);
      this._center = center;
      map._move(center, this._zoom, { pinch: true, round: false });

      if (this._zoom !== this._target) {
        this._frame = requestAnimationFrame((t) => this._step(t));
      } else if (!this._settle) {
        this._settle = setTimeout(() => this._finish(), SETTLE_MS);
      }
    },

    // The gesture is over: one proper zoomend and moveend, so every layer
    // redraws sharp at the zoom it ended on. Not snapped to the zoom grid - a
    // last nudge to the nearest quarter level is the jolt this is here to remove.
    _finish() {
      if (this._frame) cancelAnimationFrame(this._frame);
      clearTimeout(this._settle);
      this._frame = this._settle = null;
      if (!this._active) return;
      this._active = false;
      this._map._moveEnd(true);
    },

    // Someone else's animated zoom has begun; it will end the move itself.
    _yield() {
      if (this._frame) cancelAnimationFrame(this._frame);
      clearTimeout(this._settle);
      this._frame = this._settle = null;
      this._active = false;
    },
  });
}
