// first-run: moved out of app.js, which it still shares state and helpers with.
import { el, $, clear } from "./dom.js";
import { shortName, firstRunProgress } from "./lib.js";
import { api, beginTaste, renderDescribe, renderFeed, show, slot, state } from "./app.js";
import { applyMap } from "./map.js";
import { renderSettings } from "./settings.js";

// --- first run ---------------------------------------------------------------
//
// What a stranger used to get: an empty world map, seven tabs, and one line in
// a panel below the fold suggesting the taste survey. Everything here works,
// and none of it announces itself.
//
// So: a short card under the first question, only on an account that has not been touched,
// naming the four things worth doing and letting each be done from where it is
// read. It is a list, not a wizard - nothing is gated, any step can be skipped,
// and it goes away for good once the four are done or once it is waved off.

const WELCOME_KEY = "path_finder.welcome";

export const welcomeMark = () => { try { return localStorage.getItem(WELCOME_KEY); } catch { return null; } };
const markWelcome = (v) => { try { localStorage.setItem(WELCOME_KEY, v); } catch {} };

// Each "why" is one short line: what the step is and what it buys you. The
// longer versions said the same thing twice and wrapped to three lines a step
// on a phone.
const FIRST_RUN_STEPS = {
  taste: {
    title: "Say what you love",
    why: "Six questions: what you listen to, watch and read, what you do there, and where has stayed with you. Every suggestion is read off them.",
    done: "Your taste is on file.",
    go: "Start",
  },
  home: {
    title: "Set a home base",
    why: "Where you start from, so distances and flight times mean something.",
    done: null, // filled in with the place name
    go: "Set",
  },
  places: {
    title: "Get somewhere to go",
    why: "Let the feed suggest places, or paste a list you already have.",
    done: "You have places.",
    go: "Open the feed",
  },
  trip: {
    title: "Plan one",
    why: "Describe it in the box above. It is dated and written out day by day.",
    done: "You have a trip.",
    go: "Describe",
  },
};

/** Fade a node out before it is taken away; at once when motion is reduced. */
function leave(node, then) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return then();
  let gone = false;
  const once = () => { if (!gone) { gone = true; then(); } };
  node.classList.add("is-leaving");
  node.addEventListener("animationend", once, { once: true });
  setTimeout(once, 400); // in case the animation never runs
}

function firstRunAction(id, card) {
  if (id === "taste") return beginTaste;
  if (id === "places") return () => { show("feed"); renderFeed(); };
  // The card sits under the box this step means, so it points there.
  if (id === "trip") return () => { show("describe"); renderDescribe(); $("#d-text").focus(); };
  return () => homeAsk(card); // home is asked for in place, below
}

/** The home step opens where it stands rather than sending you somewhere else. */
function homeAsk(card) {
  const slot = card.querySelector(".first-run-ask");
  if (!slot || slot.childNodes.length) return;

  const input = el("input", { type: "text", placeholder: "Where do you live? e.g. San Jose, CA", "aria-label": "Where you live", autocomplete: "off" });
  const save = el("button", { class: "btn", text: "Save" });
  const said = el("span", { class: "muted" });

  const submit = async () => {
    if (save.disabled) return; // already looking it up
    const name = input.value.trim();
    if (!name) return input.focus();
    save.disabled = true;
    said.textContent = "Looking it up…";
    try {
      const out = await api("/home", "POST", { name });
      state.home = out.home;
      applyMap(out);
      renderFirstRun();
    } catch (err) {
      // The server says what to try instead; it knows whether there is a key.
      said.textContent = err.message;
      save.disabled = false;
    }
  };

  input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  save.addEventListener("click", submit);
  slot.append(el("div", { class: "row first-run-home" }, input, save, said));
  input.focus();
}

export function renderFirstRun() {
  const host = $("#first-run");
  if (!host || !state) return;
  const progress = firstRunProgress(state);

  // Decided once, the first time this browser ever loads the app: a welcome is
  // for somebody arriving new, not for somebody who has been using it for
  // months and happens not to have set a home base.
  let mark = welcomeMark();
  if (!mark) markWelcome((mark = progress.newcomer ? "open" : "done"));

  const finished = progress.done === progress.total;
  if (finished && mark === "open") markWelcome("done"); // nothing left to say
  if (mark !== "open" || finished) { clear(host); host.hidden = true; return; }

  const arriving = host.hidden || !host.firstChild;
  host.hidden = false;
  const card = el("div", { class: arriving ? "first-run arrive" : "first-run" });

  // The count sits by the title, where it reads as progress, rather than in a
  // footer of its own.
  card.append(
    el("div", { class: "first-run-head" },
      el("h2", { text: "Start here" }),
      el("span", { class: "muted", text: `${progress.done} of ${progress.total} done` }),
    ),
    el("p", { class: "first-run-lede", text:
      "Path Finder learns what you like, suggests places that fit and plans around why you go." }),
  );

  // Said now rather than discovered later: without a key, every step below
  // still works and every one of them is a weaker version of itself. One quiet
  // line with a link, not a framed box with a second button in it.
  if (!state.hasKey) {
    card.append(el("p", { class: "first-run-offline" },
      "No API key yet, so suggestions come from a built-in list and plans are outlines. ",
      el("button", { class: "link", text: "Add one", onclick: () => { renderSettings(); show("settings"); } }),
    ));
  }

  const list = el("ol", { class: "first-run-steps" });
  for (const [i, step] of progress.steps.entries()) {
    const copy = FIRST_RUN_STEPS[step.id];
    const row = el("li", { class: step.done ? "first-run-step is-done" : "first-run-step" },
      el("span", { class: "first-run-num", text: step.done ? "✓" : String(i + 1) }),
      el("div", { class: "first-run-body" },
        el("b", { text: copy.title }),
        el("span", { class: "muted", text: step.done
          ? (step.id === "home" ? `Home is ${shortName(state.home.name)}.` : copy.done)
          : copy.why }),
        el("div", { class: "first-run-ask" }),
      ),
    );
    if (!step.done) {
      row.append(el("button", { class: "btn ghost small", text: copy.go, onclick: () => firstRunAction(step.id, row)() }));
    }
    list.append(row);
  }
  card.append(list);

  card.append(el("div", { class: "first-run-foot" },
    el("button", { class: "link quiet", text: "I'll find my own way", onclick: () => leave(card, () => {
      markWelcome("done");
      renderFirstRun();
      renderDescribe(); // the taste line the card was standing in for
    }) }),
  ));

  clear(host).append(card);
}

