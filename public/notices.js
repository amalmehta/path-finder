// notices: moved out of app.js, which it still shares state and helpers with.
import { $, el } from "./dom.js";
import { openTripById } from "./trips.js";
import { openTrip } from "./app.js";

// --- saying what happened ----------------------------------------------------
//
// Almost everything here is a spinner that becomes a result somewhere down the
// page. On screen that reads fine. With a screen reader it is silence, then a
// page that has quietly changed underneath you, and there was not one live
// region in the whole app.
//
// Two channels, because they are different promises. `announce` is for the
// ordinary running commentary, which can be missed without harm. `report` is
// for something that went wrong, which cannot - it interrupts, and it also
// puts the failure on the screen, because a rejected promise after the first
// paint used to vanish without trace.

let sayTimer = null;

function sayRegions() {
  let polite = $("#say-polite");
  if (!polite) {
    polite = el("div", { id: "say-polite", class: "visually-hidden", "aria-live": "polite", "aria-atomic": "true" });
    const urgent = el("div", { id: "say-urgent", class: "visually-hidden", role: "alert", "aria-live": "assertive", "aria-atomic": "true" });
    document.body.append(polite, urgent);
  }
  return { polite, urgent: $("#say-urgent") };
}

/** Said once, when it is worth saying. Replaces whatever was being said. */
export function announce(what) {
  if (!what) return;
  const { polite } = sayRegions();
  // Cleared first: setting the same text twice running is not a change, and a
  // screen reader will not read it again.
  polite.textContent = "";
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { polite.textContent = String(what); }, 60);
}

/**
 * Something went wrong, said out loud and shown.
 *
 * The showing half matters as much as the saying: an unhandled rejection
 * after the first paint was swallowed entirely, so a background action that
 * failed left the window looking fine and doing nothing.
 */
export function report(what, { quiet = false } = {}) {
  const text = String(what?.message || what || "Something didn't go to plan. Try again in a moment.");
  const { urgent } = sayRegions();
  urgent.textContent = "";
  setTimeout(() => { urgent.textContent = text; }, 60);
  if (!quiet) showTrouble(text);
  return text;
}

/**
 * Something said at the bottom of the window.
 *
 * There was one slot for everything, so "your itinerary is ready" wiped out
 * the error it arrived after, and good news wore the red border of a
 * failure and sat there until dismissed. Now they stack, newest at the
 * bottom: an error stays until it is dismissed, an ordinary note fades after
 * a while (not while the pointer is on it), and one that offers to take you
 * somewhere stays until used or dismissed. Escape dismisses the newest.
 */
export function notice(text, { kind = "info", actions = [], sticky = kind === "error" } = {}) {
  let stack = $("#notices");
  if (!stack) {
    stack = el("div", { id: "notices", class: "notices" });
    document.body.append(stack);
  }
  // Three at most: the oldest note goes before any error does.
  const all = [...stack.children];
  if (all.length >= 3) (all.find((n) => !n.classList.contains("notice-error")) || all[0]).remove();

  const item = el("div", { class: `notice notice-${kind}`, role: kind === "error" ? "alert" : "status" });
  const close = () => letGo(item);
  item.append(el("span", { class: "notice-what", text }));
  for (const [label, run] of actions) {
    item.append(el("button", { class: "notice-act", text: label, onclick: () => { close(); run(); } }));
  }
  item.append(el("button", { class: "notice-act notice-close", text: kind === "error" ? "Dismiss" : "Got it", "aria-label": "Dismiss this message", onclick: close }));
  stack.append(item);

  if (!sticky && !actions.length) {
    let left = 8000;
    let started = Date.now();
    let timer = setTimeout(close, left);
    // Held while the pointer or keyboard focus is on it, so tabbing to
    // "Got it" doesn't watch it vanish underneath.
    let held = false;
    const hold = () => { if (held) return; held = true; clearTimeout(timer); left -= Date.now() - started; };
    const resume = () => { if (!held || item.matches(":hover") || item.contains(document.activeElement)) return; held = false; started = Date.now(); timer = setTimeout(close, Math.max(1500, left)); };
    item.addEventListener("mouseenter", hold);
    item.addEventListener("focusin", hold);
    item.addEventListener("mouseleave", resume);
    item.addEventListener("focusout", () => setTimeout(resume));
  }
  return item;
}

/** A message, eased away rather than snatched - and its stack with it once empty. */
function letGo(item) {
  const stack = item.parentElement;
  const gone = () => { item.remove(); if (stack && !stack.children.length) stack.remove(); };
  if (item.classList.contains("leaving")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return gone();
  item.classList.add("leaving");
  item.addEventListener("animationend", gone, { once: true });
  setTimeout(gone, 400); // if the animation never runs, it still goes
}

/** A failure, shown as well as said, so it is never only in the console. */
const showTrouble = (text) => notice(text, { kind: "error" });

/** The newest message, gone - what Escape does. */
export function dismissNewestNotice() {
  const stack = $("#notices");
  const last = [...(stack?.children || [])].reverse().find((n) => !n.classList.contains("leaving"));
  if (!last) return false;
  letGo(last);
  return true;
}

/**
 * Is this trip's page the one on screen?
 *
 * The only time a slow answer about a trip may redraw the trip page. A build
 * takes five minutes; somebody who went to the map meanwhile, or opened a
 * different trip, was pulled back to this one when it finished - and the
 * other trip's page was replaced with this one's.
 */
export const lookingAt = (id) => openTrip?.id === id && Boolean($("#view-trip")?.classList.contains("active"));

/** A slow call finished after they moved on: said where they are, with a way back. */
export function readyElsewhere(text, id) {
  announce(text);
  notice(text, { actions: [["Open it", () => openTripById(id)]] });
}
