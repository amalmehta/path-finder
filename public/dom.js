// Building elements, which is most of what the front end does.
//
// Its own file so it can be tested without starting the app. Importing app.js
// in a test would run the whole thing - fetch the state, build a map, ask for
// a theme - and the point of a test for `el` is that it needs none of that.

/**
 * An element, its properties and its children, in one expression.
 *
 * Nulls and falses are skipped wherever they turn up, because the alternative
 * is a conditional around every optional row and the markup disappears into
 * the logic. `el("div", {}, maybe && el("b"))` is the shape this is for.
 */
export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/** True when the system asks for less motion; checked per call, so a change
 * in System Settings applies without a reload. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The scroll behaviour to ask for: an instant jump under Reduce Motion. */
export const glide = () => (still() ? "auto" : "smooth");

/** @returns {any} */
export const $ = (sel) => document.querySelector(sel);
/** @returns {any[]} */
export const $$ = (sel) => [...document.querySelectorAll(sel)];

/** Empty a node without replacing it, so anything holding a reference keeps it. */
export const clear = (node) => {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
};
