// The one function every screen is built out of.
//
// `el` is called a few thousand times a session and has no error path: a prop
// it mishandles becomes a silently missing attribute, a kid it drops becomes a
// blank row. A real DOM, no browser.
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";

const { document } = parseHTML("<!doctype html><html><body></body></html>");
globalThis.document = document;
const { el, $, $$, clear } = await import("../public/dom.js");

let failures = 0;
const test = (name, fn) => {
  clear(document.body);
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

test("a tag with nothing else is just that tag", () => {
  const node = el("div");
  assert.equal(node.tagName.toLowerCase(), "div");
  assert.equal(node.childNodes.length, 0);
  assert.equal(node.className, "");
});

test("class, text and html each go where they belong", () => {
  assert.equal(el("p", { class: "muted" }).className, "muted");
  assert.equal(el("p", { text: "Kyoto" }).textContent, "Kyoto");
  assert.equal(el("p", { html: "<b>Kyoto</b>" }).querySelector("b").textContent, "Kyoto");
});

test("text is text, not markup", () => {
  // Place names and notes are typed by a person and pasted from anywhere.
  const node = el("p", { text: "<img src=x onerror=alert(1)>" });
  assert.equal(node.querySelector("img"), null, "nothing was parsed");
  assert.equal(node.textContent, "<img src=x onerror=alert(1)>");
});

test("anything else becomes an attribute, under its own name", () => {
  const node = el("a", { href: "/trip/7", "data-id": "7", role: "button" });
  assert.equal(node.getAttribute("href"), "/trip/7");
  assert.equal(node.getAttribute("data-id"), "7");
  assert.equal(node.getAttribute("role"), "button");
});

test("true is a bare attribute and false leaves it off entirely", () => {
  // This is the difference between a disabled button and an enabled one:
  // disabled="false" is still disabled, so false has to mean absent.
  const on = el("button", { disabled: true });
  assert.equal(on.getAttribute("disabled"), "");
  assert.ok(on.hasAttribute("disabled"));

  for (const absent of [false, null, undefined]) {
    const off = el("button", { disabled: absent });
    assert.equal(off.hasAttribute("disabled"), false, `${String(absent)} leaves it off`);
  }
});

test("but zero and empty string are values, not absence", () => {
  assert.equal(el("input", { value: 0 }).getAttribute("value"), "0");
  assert.equal(el("input", { value: "" }).getAttribute("value"), "");
  assert.equal(el("p", { text: 0 }).textContent, "0", "a count of zero still prints");
});

test("an on-prop becomes a listener, lowercased", () => {
  let clicks = 0;
  const node = el("button", { onClick: () => clicks++ });
  assert.equal(node.hasAttribute("onclick"), false, "and not an attribute");

  node.dispatchEvent(new document.defaultView.Event("click"));
  assert.equal(clicks, 1);
  node.dispatchEvent(new document.defaultView.Event("click"));
  assert.equal(clicks, 2);
});

test("kids arrive in order, nested or flat or nested in arrays", () => {
  const node = el("ul",
    {},
    el("li", { text: "one" }),
    [el("li", { text: "two" }), el("li", { text: "three" })],
  );
  assert.deepEqual([...node.children].map((c) => c.textContent), ["one", "two", "three"]);
});

test("a kid that is not an element is written out as text", () => {
  const node = el("p", {}, "took ", 3, " days");
  assert.equal(node.textContent, "took 3 days");
});

test("an absent kid is skipped, so a conditional row needs no wrapper", () => {
  // `cond ? el(...) : null` is the shape used throughout; if null rendered as
  // "null" every optional line in the app would say so.
  const node = el("p", {}, "a", null, "b", undefined, "c", false, "d");
  assert.equal(node.textContent, "abcd");
  assert.equal(node.childNodes.length, 4);
});

test("$ and $$ find what was put in the page", () => {
  document.body.append(
    el("div", { id: "map" }),
    el("p", { class: "pin" }, "Kyoto"),
    el("p", { class: "pin" }, "Lisbon"),
  );

  assert.equal($("#map").id, "map");
  assert.equal($(".nothing-here"), null);

  assert.equal($$(".pin").length, 2);
  assert.deepEqual($$(".pin").map((p) => p.textContent), ["Kyoto", "Lisbon"]);

  // An array, not a NodeList - the callers map and filter over it.
  assert.ok(Array.isArray($$(".pin")));
  assert.deepEqual($$(".nothing-here"), []);
});

test("clear empties a box and hands it back for refilling", () => {
  const box = el("div", {}, el("p", { text: "old" }), el("p", { text: "older" }));
  document.body.append(box);

  const same = clear(box);
  assert.equal(same, box, "the same node, so it can be chained");
  assert.equal(box.childNodes.length, 0);
  assert.equal(box.textContent, "");
  assert.equal(box.parentNode, document.body, "and is still in the page");

  assert.equal(clear(box).childNodes.length, 0, "clearing an empty box is fine");
});

console.log(failures ? `\n${failures} failing\n` : "\ndom: all good\n");
process.exit(failures ? 1 : 0);
