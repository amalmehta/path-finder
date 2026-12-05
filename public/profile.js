// profile: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el } from "./dom.js";
import { lines, plural } from "./lib.js";
import { notice, report } from "./notices.js";
import { renderFeed, setFeedExhausted } from "./feed.js";
import { renderTrips, setEditingPast, setTripsTab } from "./trips.js";
import { api, apiJob, refresh, show, state, syncNav, wasCancelled } from "./app.js";

// --- profile ----------------------------------------------------------------

/**
 * What it remembers, and which of it is used.
 *
 * Only so many learnings fit in a prompt - the ones kept on purpose, then the
 * newest - and the screen listed all of them, oldest first, as if every one
 * went into every plan. With 86 remembered, 61 were left out and the ones in
 * use were at the bottom. Newest first now, each saying whether it is in use,
 * with a way to keep one in for good, a filter, and an undo on Forget.
 *
 * Grouped under the place each came from, so the place is said once and not
 * under every line, and the two buttons stay quiet until a row is pointed at.
 * Keep and Forget change the list where it stands - the row folds away, the
 * button flips at once - instead of rebuilding the whole profile on each click.
 */
let learningFilter = "";
function learningsBox() {
  const box = el("div", { class: "learnings" });
  const said = el("p", { class: "muted learn-said" });
  const filter = el("input", { type: "search", class: "pin-hunt", "aria-label": "Find a learning", placeholder: "Find something it remembers…", value: learningFilter });
  const list = el("div", { class: "learn-list" });
  const newestFirst = () => [...(state.cache.learnings || [])].reverse();

  const tell = () => {
    const all = state.cache.learnings || [];
    const used = all.filter((l) => l.inUse).length;
    said.textContent = used < all.length
      ? `${all.length} remembered. ${used} go into every plan: the ones you keep, then the newest. Up to ten of the faded ones come into a plan too, when its place and what it's for share their words; the rest wait here until one does.`
      : `${all.length} remembered, and every one goes into every plan.`;
  };

  const row = (l) => {
    const keep = el("button", { class: `learn-act${l.pinned ? " on" : ""}`, text: l.pinned ? "★ Always used" : "Always use",
      title: l.pinned ? "Stop keeping this in every plan" : "Keep this in every plan, whatever is newer" });
    const forget = el("button", { class: "learn-act drop", text: "Forget" });
    const node = el("div", { class: `learn-row${l.inUse ? "" : " unused"}${l.pinned ? " pinned" : ""}`, title: l.inUse ? "In every plan" : "In a plan when its place and words match this" },
      el("p", { class: "learn-text", text: l.text }),
      el("div", { class: "learn-acts" }, keep, forget));

    keep.addEventListener("click", async () => {
      // Flipped before the server answers, so the click is felt at once.
      const pinned = !l.pinned;
      keep.classList.toggle("on", pinned);
      keep.textContent = pinned ? "★ Always used" : "Always use";
      node.classList.toggle("pinned", pinned);
      try { state.cache = (await api("/cache/pin", "POST", { text: l.text, pinned })).cache; draw(); }
      catch (err) { draw(); report(err); }
    });
    forget.addEventListener("click", async () => {
      forget.disabled = true;
      const gone = foldAway(node);
      try {
        const out = await api("/cache/forget", "POST", { text: l.text });
        state.cache = out.cache;
        await gone;
        draw();
        if (out.forgotten) offerUndoLearning(out.forgotten);
      } catch (err) { await gone; draw(); report(err); }
    });
    return node;
  };

  const draw = () => {
    const needle = learningFilter.trim().toLowerCase();
    const rows = newestFirst().filter((l) => !needle || `${l.text} ${l.source || ""}`.toLowerCase().includes(needle));
    // Places in the order their newest learning arrived.
    const groups = new Map();
    for (const l of rows) {
      const key = l.source || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(l);
    }
    const frag = document.createDocumentFragment();
    for (const [place, items] of groups) {
      const inUse = items.filter((l) => l.inUse).length;
      frag.append(el("section", { class: "learn-group" },
        el("h4", { class: "learn-place" },
          el("span", { text: place || "From planning in general" }),
          el("span", { class: "learn-count", text: inUse === items.length ? `${items.length}` : `${inUse} of ${items.length} always in` })),
        items.map(row)));
    }
    if (!rows.length) frag.append(el("p", { class: "muted", text: "Nothing it remembers matches that." }));
    list.replaceChildren(frag);
    tell();
  };

  // One redraw per frame however fast the typing.
  let pending = 0;
  filter.addEventListener("input", () => {
    learningFilter = filter.value;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(draw);
  });

  // Merging what it remembers, once there is enough for repeats to crowd the
  // 25 that go into a plan. Undone in one click: the list before is kept.
  const tidy = el("button", { class: "btn ghost small", text: "Tidy up" });
  tidy.title = "Merge the ones that say the same thing, and drop the ones a newer one contradicts";
  tidy.addEventListener("click", async () => {
    tidy.disabled = true;
    tidy.textContent = "Tidying…";
    try {
      const out = await apiJob("/cache/tidy");
      state.cache = out.cache;
      draw();
      const said = out.after < out.before
        ? `${out.before} merged into ${out.after}.${out.dropped.length ? ` ${plural(out.dropped.length, "was", "were")} dropped as no longer true: ${out.dropped.map((d) => `"${d.text}" (${d.why})`).join("; ")}` : ""}`
        : out.offline ? "No exact repeats to merge. With an API key it merges ones that say the same thing in different words." : "Nothing needed merging.";
      notice(said, { actions: out.after < out.before ? [["Undo", async () => {
        try {
          state.cache = (await api("/cache/tidy/undo", "POST")).cache;
          draw();
        } catch (err) { report(err); }
      }]] : [] });
    } catch (err) {
      if (!wasCancelled(err)) report(err);
    } finally {
      tidy.disabled = false;
      tidy.textContent = "Tidy up";
    }
  });
  const top = (state.cache.learnings || []).length >= 10 ? el("div", { class: "row learn-top" }, said, tidy) : said;
  box.append(top, autoTidied() || "", filter, list);
  draw();
  return box;
}

/**
 * Said when it tidied on its own, while that can still be undone, or that one is on its way:
 * a list that shrank without a word would look like something was lost.
 */
function autoTidied() {
  const last = state.cache.lastTidy;
  // Sent and not back yet: it goes at half price and lands within the day.
  const out = (state.later || []).find((l) => l.kind === "tidy");
  if (out) return el("p", { class: "muted learn-auto", text: `Being tidied on its own since ${new Date(out.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}: sent at half price, back within the day and usually within the hour. Nothing changes until it is.` });
  if (!last?.auto || !state.cache.canUndoTidy || !(last.after < last.before)) return null;
  const on = new Date(last.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const undo = el("button", { class: "linklike", text: "Undo" });
  const line = el("p", { class: "muted learn-auto" },
    `Tidied on its own on ${on}: ${last.before} merged into ${last.after}${last.dropped ? `, ${plural(last.dropped, "dropped as no longer true", "dropped as no longer true")}` : ""}. `, undo);
  undo.addEventListener("click", async () => {
    undo.disabled = true;
    try {
      state.cache = (await api("/cache/tidy/undo", "POST")).cache;
      renderProfile();
    } catch (err) { undo.disabled = false; report(err); }
  });
  return line;
}

/** Fold a row shut - fade, then close the gap - and resolve once it's gone. */
function foldAway(node) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !node.animate) return Promise.resolve();
  const h = node.offsetHeight;
  return node.animate([
    { opacity: 1, height: `${h}px`, transform: "translateX(0)" },
    { opacity: 0, height: `${h}px`, transform: "translateX(-8px)", offset: 0.45 },
    { opacity: 0, height: "0px", paddingTop: "0px", paddingBottom: "0px", borderBottomWidth: "0px", transform: "translateX(-8px)" },
  ], { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" }).finished;
}

/** The undo for Forget, said in the trouble strip's place. */
function offerUndoLearning(learning) {
  notice("Forgotten. It won't shape your plans now.", { actions: [["Undo", async () => {
    try { state.cache = (await api("/cache/remember", "POST", { learning: learning })).cache; renderProfile(); }
    catch (err) { report(err); }
  }]] });
}

export function renderProfile() {
  // Who you are as a traveller, and what past plans taught it - nothing else.
  // Where you live and your time off are in Settings; the charts and the
  // résumé sit with the trips they count, under Trips → Taken.
  const host = clear($("#profile-body"));
  const d = state.profile.derived;
  if (!d) {
    host.append(el("div", { class: "empty" },
      el("p", { text: "No profile yet. Six questions: what you listen to, watch and read, what you do when you get there, the places that stayed with you, and anything else. The profile is read off them." }),
      el("button", { class: "btn", text: "Start with your taste", onclick: beginTaste })
    ));
    return;
  }

  const taste = state.profile.taste;
  const counted = ["music", "film", "books", "activities"].map((k) => (taste[k] || []).length).reduce((a, b) => a + b, 0);
  host.append(
    el("p", { class: "lede", style: "font-family:var(--serif);font-size:26px;color:var(--accent)", text: d.travelerType }),
    el("p", { class: "lede", text: d.summary }),
    el("div", { class: "row", style: "margin-bottom:26px" },
      el("button", {
        class: "btn ghost",
        text: counted ? `Your taste · ${counted} things` : "Your taste",
        // Onto the summary, where each answer has its own Edit - not back to
        // question one, several Nexts away from the one thing being added.
        onclick: () => { startTasteSurvey({ step: TASTE_STEPS.length }); renderTaste(); show("taste"); },
      })
    )
  );

  // A thin answer is the cheapest thing there is to improve, and nothing said
  // so: one record, one film and one book is a profile read off three words.
  const THIN = { music: "record", film: "film", books: "book" };
  const thin = Object.entries(THIN).filter(([k]) => (taste[k] || []).length < 3);
  if (thin.length) {
    const box = el("div", { class: "banner thin-taste" },
      el("span", { text: "A few more favourites would sharpen your picks. " }));
    for (const [k, word] of thin) {
      box.append(el("button", { class: "linklike", text: `Add ${word}s`, onclick: () => {
        startTasteSurvey({ step: TASTE_STEPS.findIndex((x) => x.key === k) });
        renderTaste();
        show("taste");
      } }), " ");
    }
    host.append(box);
  }

  host.append(el("h2", { text: "Temperament" }));
  for (const a of d.axes || []) {
    // These are two-ended spectra - "one valley" against "three countries" - not
    // quantities, so the bar runs out from the middle towards whichever pole you
    // sit nearer. Seven of them left-anchored and all one colour looked the same
    // at a glance; direction and distance are the whole point.
    const score = Math.max(0, Math.min(100, Number(a.score) || 0));
    const lean = (score - 50) / 50; // -1 at the low pole, +1 at the high one
    const side = Math.abs(lean) < 0.08 ? "mid" : lean < 0 ? "low" : "high";
    const reach = `${Math.max(1.5, Math.abs(lean) * 50)}%`;

    host.append(el("div", { class: `axis ${side}`, style: `--pull:${Math.abs(lean).toFixed(2)}` },
      el("div", { class: "axis-top" },
        el("b", { text: a.label }),
        side === "mid" ? el("span", { class: "axis-pull", text: "balanced" }) : null
      ),
      el("div", { class: "axis-track" },
        el("i", { class: "axis-fill", style: lean < 0 ? `right:50%;width:${reach}` : `left:50%;width:${reach}` }),
        el("span", { class: "axis-mark", style: `left:${score}%` })
      ),
      // The poles belong at the ends of the track they describe, not pushed
      // together in the corner with an em dash between them. The one you sit
      // nearer is the one lit up, so the row says which end it means without
      // naming it twice.
      el("div", { class: "axis-poles" },
        el("span", { class: side === "low" ? "on" : "", text: a.lowLabel }),
        el("span", { class: side === "high" ? "on" : "", text: a.highLabel })
      ),
      a.read ? el("div", { class: "axis-read", text: a.read }) : null
    ));
  }

  // The reasoning behind the profile, folded: worth reading once, not every visit.
  const more = el("details", { class: "profile-more" }, el("summary", { text: "More about your taste" }));
  if ((d.translations || []).length) {
    more.append(el("h3", { text: "What your taste implies" }));
    for (const t of d.translations)
      more.append(el("div", { class: "kv" }, el("b", { text: `${t.from} (${t.fromKind})` }), el("span", { text: t.implication })));
  }

  const grid = el("div", { class: "grid2", style: "margin-top:20px" });
  const listBox = (title, items) => {
    if (!(items || []).length) return null;
    const ul = el("ul", { class: "plain" });
    for (const i of items) ul.append(el("li", { text: i }));
    return el("div", { class: "box" }, el("h3", { text: title }), ul);
  };
  grid.append(
    listBox("Always worth doing", d.signatureMoves),
    listBox("Would waste your trip", d.avoid),
    listBox("Still unknown", d.openQuestions)
  );
  more.append(grid);
  if (more.childNodes.length > 1 && (d.translations?.length || grid.childNodes.length)) host.append(more);

  // The cache — what history has taught the planner.
  host.append(el("h2", { text: "What it remembers" }));

  const logged = state.pastTrips.length;
  host.append(el("div", { class: "row", style: "margin-bottom:14px" },
    el("span", { class: "muted", text: logged
      ? `${logged} trip${logged === 1 ? "" : "s"} you've taken ${logged === 1 ? "is" : "are"} in your log, read into every plan.`
      : "No past trips logged yet. Logging where you've been, and how it went, sharpens every recommendation." }),
    el("button", {
      class: "btn ghost", text: logged ? "See the log" : "Log a trip", style: "font-size:12px;padding:3px 10px",
      onclick: () => { setTripsTab("taken"); setEditingPast(logged ? null : {}); renderTrips(); show("trips"); },
    })
  ));

  const constraints = Object.entries(state.cache.constraints || {}).filter(([, v]) => v);
  if (constraints.length) {
    const box = el("div", { class: "box", style: "margin-bottom:14px" }, el("h3", { text: "Established constraints" }),
      el("p", { class: "muted", style: "margin:0 0 8px;font-size:13px", text: "Taken as fact in every plan. Remove one that's no longer true." }));
    for (const [k, v] of constraints) {
      const drop = el("button", { class: "btn ghost small", text: "Remove" });
      drop.addEventListener("click", async () => {
        drop.disabled = true;
        try {
          const out = await api("/cache/constraint/forget", "POST", { key: k });
          state.cache = out.cache;
          renderProfile();
          notice(`Removed “${k}”. Plans won't assume it now.`, { actions: [["Undo", async () => {
            try { state.cache = (await api("/cache/constraint/remember", "POST", out.forgotten)).cache; renderProfile(); }
            catch (err) { report(err); }
          }]] });
        } catch (err) { drop.disabled = false; report(err); }
      });
      box.append(el("div", { class: "kv constraint-row" }, el("b", { text: k }), el("span", { text: v }), drop));
    }
    host.append(box);
  }

  if ((state.cache.learnings || []).length) host.append(learningsBox());
  else host.append(el("p", { class: "muted", text: "Nothing yet. It learns a little from every trip you plan." }));
}

// --- taste, asked one question at a time -------------------------------------

export const TASTE_STEPS = [
  {
    key: "music",
    question: "What do you listen to?",
    hint: "Pick what fits. Naming the actual record says more than the genre does, so add your own too.",
    own: "An artist, album or scene — type it and press Enter",
    options: [
      "Ambient and drone", "Slowcore", "Folk and singer-songwriter", "Jazz",
      "Classical and choral", "Techno and house", "Post-punk and new wave", "Hip-hop",
      "Pop", "Metal and hardcore", "Traditional and global", "Experimental and noise",
    ],
  },
  {
    key: "film",
    question: "What do you watch?",
    hint: "Pick what fits, and name a director or a film if one matters to you.",
    own: "A director, film or series — type it and press Enter",
    options: [
      "Slow cinema", "Arthouse drama", "Documentary", "Noir and crime",
      "Science fiction", "Horror", "Comedy", "Thrillers and action",
      "Animation", "Period drama", "Road movies", "Foreign-language cinema",
    ],
  },
  {
    key: "books",
    question: "What do you read?",
    hint: "Pick what fits, and add an author or title if one is doing the work.",
    own: "An author or title — type it and press Enter",
    options: [
      "Literary fiction", "Travel writing", "Nature and landscape", "History",
      "Memoir and biography", "Science fiction and fantasy", "Poetry", "Essays and criticism",
      "Crime and mystery", "Philosophy", "Graphic novels", "Science and ideas",
    ],
  },
  {
    key: "activities",
    question: "What do you actually do when you get there?",
    hint: "The days themselves, not the destination. Add anything the list misses.",
    own: "Something you do that isn't here — type it and press Enter",
    options: [
      "Long walks and hiking", "Climbing and scrambling", "Swimming and snorkelling", "Diving",
      "Wildlife watching", "Cycling", "Skiing and snow", "Eating and markets",
      "Museums and galleries", "Photography", "Sitting still and reading", "Live music and nightlife",
    ],
  },
  {
    key: "places",
    question: "Which places have stayed with you?",
    // Kept as a written list: these become real pins on the map, so they have to be real places.
    hint: "Anywhere you've been that lodged, however small. One per line.",
    optional: true,
    placeholder: "the ferry to Vestmannaeyjar\na wet week in Galway",
  },
  {
    key: "notes",
    question: "Anything else worth knowing?",
    hint: "How you travel, what you can't stand, what you keep circling.",
    optional: true,
    long: true,
    placeholder: "I'd rather spend four hours in one neighbourhood than see six things. I hate booking ahead. Cold is fine.",
  },
];

let tasteStep = 0;
let tasteDraft = null;

const tasteEntries = (key) =>
  key === "notes"
    ? (tasteDraft.notes.trim() ? 1 : 0)
    : tasteDraft[key].split("\n").map((l) => l.trim()).filter(Boolean).length;

/**
 * Every "start with your taste" goes through here: the survey where it was
 * left, drawn, and shown. There were four buttons doing three different
 * things - one started the survey over, losing what had been typed, and two
 * showed the screen without drawing it.
 */
export function beginTaste() {
  renderTaste();
  show("taste");
}

export function startTasteSurvey({ step = 0 } = {}) {
  const taste = state.profile.taste;
  tasteDraft = {
    music: taste.music.join("\n"),
    film: taste.film.join("\n"),
    books: taste.books.join("\n"),
    activities: (taste.activities || []).join("\n"),
    places: taste.places.join("\n"),
    notes: taste.notes || "",
  };
  tasteStep = step;
}

function tasteProgress() {
  const total = TASTE_STEPS.length + 1;
  const bar = el("div", { class: "progress" }, el("i", { style: `width:${((tasteStep + 1) / total) * 100}%` }));
  return el("div", { class: "survey-top" },
    el("span", { class: "muted", text: tasteStep < TASTE_STEPS.length ? `Question ${tasteStep + 1} of ${TASTE_STEPS.length}` : "Last look" }),
    bar
  );
}

export function renderTaste() {
  const host = clear($("#taste-body"));
  if (!tasteDraft) startTasteSurvey();

  host.append(tasteProgress());

  if (tasteStep >= TASTE_STEPS.length) return renderTasteReview(host);

  const step = TASTE_STEPS[tasteStep];
  const answered = tasteEntries(step.key);

  const count = el("span", { class: "muted" });
  const retally = () => {
    const n = tasteEntries(step.key);
    count.textContent = step.key === "notes" ? "" : n ? `${n} so far` : "";
  };

  // A step is either a set of choices you can add your own to, or a written list.
  let body, commit, focusOn;

  if (step.options) {
    const picker = el("div", { class: "choices survey-choices" });
    const own = el("input", { type: "text", class: "survey-own", placeholder: step.own });

    const picked = () => lines(tasteDraft[step.key]);
    const setPicked = (xs) => {
      tasteDraft[step.key] = xs.join("\n");
      retally();
      drawPicker();
    };

    function drawPicker() {
      clear(picker);
      const on = new Set(picked());
      for (const opt of step.options) {
        const chosen = on.has(opt);
        // Says whether it is picked, as well as showing it; and the redraw a
        // press causes puts focus back on it, where it used to drop to the
        // top of the page.
        picker.append(el("button", {
          type: "button", class: chosen ? "on" : "", text: opt, "aria-pressed": String(chosen), "data-opt": opt,
          onclick: () => {
            setPicked(chosen ? picked().filter((x) => x !== opt) : [...picked(), opt]);
            /** @type {HTMLElement} */ (picker.querySelector(`[data-opt="${CSS.escape(opt)}"]`))?.focus();
          },
        }));
      }
      // Anything typed rather than picked, shown so it can be taken back out.
      for (const extra of picked().filter((x) => !step.options.includes(x))) {
        picker.append(el("button", {
          type: "button", class: "on typed", title: "Remove", "aria-label": `Remove ${extra}`,
          onclick: () => { setPicked(picked().filter((x) => x !== extra)); own.focus(); },
        }, extra, el("i", { text: "×", "aria-hidden": "true" })));
      }
    }
    drawPicker();

    commit = () => {
      const v = own.value.trim();
      if (v && !picked().some((x) => x.toLowerCase() === v.toLowerCase())) setPicked([...picked(), v]);
      own.value = "";
    };
    own.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      commit();
      if (e.metaKey || e.ctrlKey) go(1); // ⌘↵ takes what's typed and moves on
    });
    body = [picker, own];
    focusOn = own;
  } else {
    const field = el("textarea", { placeholder: step.placeholder, style: step.long ? "min-height:150px" : "min-height:120px" });
    field.value = tasteDraft[step.key];
    field.addEventListener("input", () => {
      tasteDraft[step.key] = field.value;
      retally();
    });
    // ⌘/Ctrl+Enter moves on; plain Enter is a new line, as in any list.
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go(1);
    });
    commit = () => { tasteDraft[step.key] = field.value; };
    body = [field];
    focusOn = field;
  }
  retally();

  const go = (delta) => {
    commit();
    tasteStep = Math.min(TASTE_STEPS.length, Math.max(0, tasteStep + delta));
    renderTaste();
  };

  const next = el("button", { class: "btn", text: tasteStep === TASTE_STEPS.length - 1 ? "See it all" : "Next", onclick: () => go(1) });
  const actions = el("div", { class: "row", style: "margin-top:18px" });
  if (tasteStep > 0) actions.append(el("button", { class: "btn ghost", text: "Back", onclick: () => go(-1) }));
  actions.append(next);
  if (step.optional && !answered) actions.append(el("button", { class: "btn ghost", text: "Skip", onclick: () => go(1) }));
  actions.append(count, el("span", { class: "spacer" }), el("span", { class: "muted", text: "⌘↵" }));

  host.append(el("div", { class: "survey-step" },
    el("h1", { class: "survey-question", text: step.question }),
    el("p", { class: "lede", text: step.hint }),
    ...body,
    actions
  ));
  setTimeout(() => focusOn.focus(), 0);
}

function renderTasteReview(host) {
  const lines = (key) => tasteDraft[key].split("\n").map((l) => l.trim()).filter(Boolean);
  const total = TASTE_STEPS.filter((s) => s.key !== "notes").reduce((n, s) => n + lines(s.key).length, 0);

  const summary = el("div", { class: "survey-step" },
    el("h1", { class: "survey-question", text: total ? "Here's what you told me" : "Nothing yet" }),
    el("p", { class: "lede", text: total
      ? "Change anything you like — then it gets read as evidence about how you travel, not as a list of favourites."
      : "Go back and add a few things you love; the whole app works off them." })
  );

  for (const [i, step] of TASTE_STEPS.entries()) {
    const entries = lines(step.key);
    const row = el("div", { class: "kv", style: "display:flex;gap:10px;align-items:baseline" },
      el("span", { style: "flex:1" },
        el("b", { text: step.question }),
        el("span", { text: entries.length ? entries.join(" · ") : "—" })
      ),
      el("button", {
        class: "btn ghost", style: "font-size:11px;padding:2px 8px", text: "Edit",
        onclick: () => { tasteStep = i; renderTaste(); },
      })
    );
    summary.append(row);
  }

  const status = el("span", { class: "muted" });
  const build = el("button", { class: "btn", text: "Build my travel profile" });
  build.addEventListener("click", async () => {
    build.disabled = true;
    status.textContent = state.hasKey ? "Reading your taste…" : "Matching offline…";
    try {
      await api("/taste", "POST", {
        music: lines("music"),
        film: lines("film"),
        books: lines("books"),
        activities: lines("activities"),
        places: lines("places"),
        notes: tasteDraft.notes,
      });
      await refresh();
      setFeedExhausted(false);
      tasteDraft = null;
      syncNav();
      renderProfile();
      renderFeed();
      show("profile");
    } catch (err) {
      build.disabled = false;
      status.textContent = err.message;
    }
  });

  summary.append(el("div", { class: "row", style: "margin-top:20px" },
    el("button", { class: "btn ghost", text: "Back", onclick: () => { tasteStep = TASTE_STEPS.length - 1; renderTaste(); } }),
    build,
    status
  ));
  host.append(summary);
}

/** Assign tasteDraft from another module. */
export function setTasteDraft(value) { tasteDraft = value; }

/** Assign learningFilter from another module. */
export function setLearningFilter(value) { learningFilter = value; }
