// describe: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el } from "./dom.js";
import { BRIEF_STEMS, briefCoverage, briefWithPlace, startingPoints } from "./lib.js";
import { renderFirstRun } from "./first-run.js";
import { announce, lookingAt, readyElsewhere, report } from "./notices.js";
import { feedFitter, photoEl, photoSrc } from "./feed.js";
import { followBuild, renderTrip } from "./trip.js";
import { renderTaste } from "./profile.js";
import { api, apiJob, banner, localDay, longSpinner, openTrip, refresh, setOpenTrip, show, spinner, state, tripName, wasCancelled } from "./app.js";

// --- interview + itinerary --------------------------------------------------

// What was typed into an interview, kept until it is sent. Leaving the page -
// or the app - mid-answer used to lose it.
const draftKey = (tripId) => `pf-draft-${tripId}`;
const readDrafts = (tripId) => { try { return JSON.parse(localStorage.getItem(draftKey(tripId)) || "{}"); } catch { return {}; } };
const writeDraft = (tripId, qid, text) => {
  try {
    const all = readDrafts(tripId);
    if (text.trim()) all[qid] = text; else delete all[qid];
    localStorage.setItem(draftKey(tripId), JSON.stringify(all));
  } catch {}
};
const dropDrafts = (tripId) => { try { localStorage.removeItem(draftKey(tripId)); } catch {} };

function questionNode(q, answers, tripId = null) {
  const node = el("div", { class: "q" },
    el("div", { class: "q-prompt", text: q.prompt }),
    el("div", { class: "q-why", text: q.why })
  );

  const input = el("textarea", { placeholder: q.placeholder || "", rows: q.kind === "open" ? 3 : 2 });
  const remember = () => {
    answers.set(q.id, { id: q.id, prompt: q.prompt, answer: input.value });
    if (tripId) writeDraft(tripId, q.id, input.value);
  };
  input.addEventListener("input", remember);
  const drafted = tripId ? readDrafts(tripId)[q.id] : null;
  if (drafted) { input.value = drafted; answers.set(q.id, { id: q.id, prompt: q.prompt, answer: drafted }); }

  if ((q.choices || []).length) {
    const row = el("div", { class: "choices" });
    for (const c of q.choices) {
      const b = el("button", { text: c });
      b.addEventListener("click", () => {
        for (const other of row.children) other.classList.remove("on");
        b.classList.add("on");
        // Choices seed the box rather than replace it — people want to qualify.
        input.value = input.value.trim() && !q.choices.includes(input.value.trim()) ? `${c} — ${input.value.trim()}` : c;
        remember();
      });
      row.append(b);
    }
    node.append(row);
  }

  node.append(input);
  return node;
}

export function renderInterview(host) {
  const t = openTrip;
  host.append(
    el("h1", { text: t.destination ? `Why ${t.destination}?` : "What's this trip for?" }),
    el("p", { class: "lede", text: "A few questions, so the plan fits." }),
    // How long this goes on, said: it is two rounds at most, and it never said so.
    el("p", { class: "interview-round muted", text: `Round ${Math.min(Math.max(t.round || 1, 1), 2)} of 2 at most · answer what you like, skip the rest` })
  );
  if (t.readSoFar) host.append(el("div", { class: "readback", text: t.readSoFar }));

  if (t.qa.length) {
    const prior = el("details", { style: "margin-bottom:22px" }, el("summary", { class: "muted", text: `${t.qa.length} already answered` }));
    for (const x of t.qa) prior.append(el("div", { class: "kv" }, el("b", { text: x.prompt }), el("span", { text: x.answer })));
    host.append(prior);
  }

  const answers = new Map();
  const form = el("div");
  for (const q of t.questions) form.append(questionNode(q, answers, t.id));
  host.append(form);

  const submit = el("button", { class: "btn", text: "Continue" });
  const status = el("span", { class: "muted" });

  // The way out: build from what has been said. Only once something has.
  const skip = t.qa.length > 0 && el("button", { class: "btn ghost", text: "Skip — build from what I've said" });
  // Continue and Skip both end the round, so only one of them may be in flight:
  // otherwise the answers and the skip race, and whichever lands last wins.
  if (skip) skip.addEventListener("click", async () => {
    skip.disabled = true;
    submit.disabled = true;
    try {
      const res = await api(`/trips/${t.id}/ready`, "POST");
      dropDrafts(t.id);
      setOpenTrip({ ...res.trip, questions: [], ready: true });
      await refresh();
      if (lookingAt(t.id)) renderTrip();
    } catch (err) {
      skip.disabled = false;
      submit.disabled = false;
      status.textContent = err.message;
    }
  });
  submit.addEventListener("click", async () => {
    const payload = [...answers.values()].filter((a) => a.answer.trim());
    if (!payload.length) { status.textContent = "Answer at least one."; return; }
    submit.disabled = true;
    if (skip) skip.disabled = true; // a failure redraws the page, which brings both back
    status.textContent = "";
    // Stoppable: the request is dropped, the server stops the model call and
    // takes the answers back, so sending them again later is the same as now.
    const stop = new AbortController();
    form.replaceWith(longSpinner("Thinking about your answers — about twenty seconds.", () => stop.abort()));
    try {
      const res = await api(`/trips/${t.id}/answers`, "POST", { answers: payload }, { signal: stop.signal });
      dropDrafts(t.id);
      if (!lookingAt(t.id)) {
        readyElsewhere(`${tripName(res.trip)}: ${res.ready ? "ready to build" : "the next questions are in"}.`, t.id);
        return;
      }
      setOpenTrip({ ...res.trip, questions: res.questions, ready: res.ready, readSoFar: res.readSoFar });
      renderTrip();
    } catch (err) {
      if (!lookingAt(t.id)) { if (!wasCancelled(err)) report(`${tripName(t)}: ${err.message}`); return; }
      renderTrip();
      $("#trip-body").prepend(wasCancelled(err)
        ? banner("Stopped. Your answers are still here; send them when you're ready.")
        : banner(err.message, "error"));
    }
  });
  host.append(el("div", { class: "row" }, submit, skip, status));
}

/**
 * A trip's name as the page heading, with a way to call it something else.
 *
 * An input in place rather than a dialog: window.prompt does nothing in the
 * Mac app. Enter or leaving the field saves, Escape puts it back, and an
 * empty name hands the trip back its own.
 */
export function titleRow(t, text = tripName(t)) {
  const row = el("div", { class: "title-row" });
  const draw = () => {
    // The name is its own way in: click it to change it, rather than a
    // Rename button sitting beside every title.
    const rename = el("button", { class: "title-edit", text, title: "Click to rename", "aria-label": `${text}. Rename` });
    rename.addEventListener("click", edit);
    clear(row).append(el("h1", {}, rename));
  };
  const edit = () => {
    const input = el("input", { class: "title-input", value: text, maxlength: "80", "aria-label": "Trip name" });
    let done = false;
    const finish = async (keep) => {
      if (done) return;
      done = true;
      const next = input.value.trim();
      if (!keep || next === text) { draw(); return; }
      input.disabled = true;
      try {
        const res = await api(`/trips/${t.id}/title`, "POST", { title: next });
        if (openTrip?.id === t.id) setOpenTrip({ ...openTrip, ...res.trip });
        await refresh();
        if (lookingAt(t.id)) renderTrip();
      } catch (err) {
        draw();
        row.append(banner(err.message, "error"));
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    clear(row).append(input);
    input.focus();
    input.select();
  };
  draw();
  return row;
}

export function renderReady(host) {
  const t = openTrip;
  host.append(
    titleRow(t),
    t.destination ? el("p", { class: "trip-where", text: t.destination }) : null,
    el("p", {
      class: "lede",
      text: t.combinedFrom ? "Ready to plan one trip from two, with both interviews below. The two plans stay as they are."
        : t.source === "description" && t.qa.length === 1
        ? "Ready to plan from what you described, with your taste shaping how the days run."
        : "The interview is done. Now the plan gets built around what you said, not around what one normally does there.",
    })
  );
  if (t.resumeError)
    host.append(banner(`The next round of questions couldn't be fetched: ${t.resumeError} You can still build from what you've already said.`, "warn"));
  if (t.readSoFar) host.append(el("div", { class: "readback", text: t.readSoFar }));

  for (const x of t.qa) host.append(el("div", { class: "kv" }, el("b", { text: x.prompt }), el("span", { text: x.answer })));

  const build = el("button", { class: "btn", text: "Build the itinerary", style: "margin-top:18px" });
  build.addEventListener("click", async () => {
    const stop = new AbortController();
    const wait = state.hasKey
      ? longSpinner("Writing the itinerary — usually five or six minutes.", () => stop.abort(), { typical: 330 })
      : spinner("Assembling an offline scaffold…");
    build.replaceWith(wait);
    try {
      const { trip } = await apiJob(`/trips/${t.id}/itinerary`, undefined, { signal: stop.signal, onProgress: (job) => /** @type {any} */ (wait).show?.(job.soFar) });
      await refresh();
      if (!lookingAt(t.id)) {
        readyElsewhere(`${tripName(trip)}: the itinerary is ready.`, t.id);
        return;
      }
      setOpenTrip({ ...trip, questions: [], ready: true });
      renderTrip();
    } catch (err) {
      if (!lookingAt(t.id)) {
        if (!wasCancelled(err)) report(`${tripName(t)}: the itinerary didn't finish: ${err.message}`);
        return;
      }
      renderTrip();
      if (wasCancelled(err)) {
        // Stopping is real now: the job and its model call are cancelled.
        $("#trip-body").prepend(banner("Stopped. Nothing more is being written or spent on it."));
        announce("Stopped the itinerary.");
      } else {
        $("#trip-body").prepend(banner(err.message, "error"));
      }
    }
  });
  host.append(build);
  // Already being written - started in another tab, or before a reload: show
  // that, with what is finished, rather than offering to start it again.
  if (t.building) {
    build.hidden = true;
    followBuild(t.id, (wait) => build.replaceWith(wait)).then((found) => { if (!found) build.hidden = false; });
  }
}

// --- describe a trip --------------------------------------------------------

// One quiet line under the button, not a stack of banners above it: what the
// plan will be shaped by, or the one thing that would make it better. Left out
// while the "Start here" card is up and taste is its first step - the same
// invitation twice on one screen reads as nagging.
// Three places from the feed, with their photographs, under the brief. The
// screen was a heading, a line and a button over empty space; these give it
// something real to look at, and each one starts the brief from that place
// rather than only decorating it.
function renderStarts() {
  const host = $("#describe-starts");
  const picks = startingPoints(state.feed?.cards, {
    day: localDay(),
    skip: new Set(state.signals.filter((s) => s.action === "dismissed" || s.action === "later").map((s) => s.slug)),
    pinned: new Set(state.signals.filter((s) => s.action === "saved").map((s) => s.slug)),
    fit: feedFitter(),
  });
  // Shown again with the same three, the pictures stay put rather than being
  // pulled down and laid out again, which flashed them on every visit.
  const key = picks.map((c) => `${c.slug}:${c.photo.id}`).join(",");
  if (host.dataset.key === key) return;
  host.dataset.key = key;
  clear(host);
  if (!picks.length) return;
  const grid = el("div", { class: "starts" });
  for (const c of picks) {
    const place = [c.name, c.country].filter(Boolean).join(", ");
    const card = el("button", { type: "button", class: "start", "aria-label": `Start from ${place}`, onclick: () => {
      describeBox.value = briefWithPlace(describeBox.value, place);
      describeBox.focus();
      describeBox.setSelectionRange(describeBox.value.length, describeBox.value.length);
      growDescribe();
      drawBriefParts();
      for (const b of grid.children) b.classList.toggle("on", b === card);
    } },
      el("span", { class: "start-photo" }, photoEl({ src: photoSrc(c.photo.id, 480), alt: "" }, { onGone: () => card.classList.add("no-photo") })),
      // A picture and a name. The pitch is there for whoever hovers, not read
      // by everyone before they have typed a word.
      el("span", { class: "start-name", text: c.name }));
    if (c.oneLiner) card.title = `${place}: ${c.oneLiner}`;
    grid.append(card);
  }
  host.append(grid);
}

/**
 * "Already have a plan?" - one quiet line under the places, opening to a box
 * to paste it in. It comes back as a plan in the app's own form, with your
 * places, days and words kept. Needs a key; said, not hidden, without one.
 */
function renderImport() {
  const host = $("#describe-import");
  if (!host || host.childElementCount) return;
  const open = el("button", { class: "linklike", text: "Already have a plan written somewhere? Bring it in" });
  open.addEventListener("click", () => {
    if (!state.hasKey) { host.replaceChildren(el("p", { class: "muted", text: "Bringing a plan in needs an API key: add one in Settings." })); return; }
    const area = el("textarea", { class: "life-input", rows: 8, placeholder: "Paste the plan as it is: a document, an email, notes. Its places, days and words are kept.", "aria-label": "A plan you already have" });
    const go = el("button", { class: "btn ghost", text: "Bring it in" });
    const said = el("span", { class: "muted" });
    go.addEventListener("click", async () => {
      if (area.value.trim().length < 80) { said.textContent = "Paste the whole plan: a few lines at least."; area.focus(); return; }
      const stop = new AbortController();
      const wait = longSpinner("Putting your plan into shape — usually a minute or two.", () => stop.abort(), { typical: 90 });
      go.replaceWith(wait);
      try {
        const res = await apiJob("/trips/import", { text: area.value }, { signal: stop.signal });
        await refresh();
        setOpenTrip({ ...res.trip, questions: [], ready: true });
        const { renderTrip } = await import("./trip.js");
        renderTrip();
        host.replaceChildren();
      } catch (err) {
        wait.replaceWith(go);
        said.textContent = wasCancelled(err) ? "Stopped. Nothing was added." : err.message;
      }
    });
    host.replaceChildren(el("div", { class: "import-box" }, area, el("div", { class: "row", style: "gap:10px;align-items:center;margin-top:8px" }, go, said)));
    area.focus();
  });
  host.append(open);
}

export function renderDescribe() {
  describeLabel();
  renderStarts();
  renderImport();
  // The card under the question counts what has been done, and a trip made
  // from this very box is one of those things.
  renderFirstRun();
  const slot = clear($("#describe-banner"));
  const d = state.profile.derived;
  if (!d && !$("#first-run")?.hidden) return;
  // Only said when there is something to do about it. What the plan is read
  // against used to sit here as a counted line; it was one more thing to read
  // before typing, and the plan says it anyway.
  if (d) return;
  const line = el("p", { class: "describe-note" },
    el("button", { class: "link", text: "Add your taste", onclick: () => { renderTaste(); show("taste"); } }),
    " so the plan fits you, not just this trip.");
  slot.append(line);
}

const TOO_SHORT = "Say a bit more: where, when, what for.";

// The button says what it will do. It read "Build the itinerary" with "ask me
// questions first" ticked too - and with it unticked, which is the default,
// one click started a five-minute build that is paid for, without saying so.
// Both labels are in the button already; this only says which one shows.
const describeLabel = () => {
  const go = $("#d-go");
  if (!go || go.disabled) return;
  const asking = $("#d-ask").checked;
  go.dataset.mode = asking ? "ask" : "plan";
  $("#d-status").textContent = asking ? "" : state.hasKey ? "About six minutes. You can leave this page." : "";
};
$("#d-ask").addEventListener("change", describeLabel);

// The parts of a good brief, ticked as they are written. A missing one is a
// button that starts a line for it, so the gap is filled where it was noticed.
// Only what is missing, and only once there is a sentence to be missing from:
// six ticks under a half-typed line read as a form being marked.
const drawBriefParts = () => {
  const host = clear($("#d-parts"));
  const text = describeBox.value;
  $("#d-more").classList.toggle("on", Boolean(text.trim()) || $("#d-status").textContent === TOO_SHORT);
  if (text.trim().length < 25) return;
  for (const p of briefCoverage(text)) {
    if (p.met) continue;
    host.append(el("button", { type: "button", class: "brief-part missing", text: p.label, title: "Add a line for this", onclick: () => {
        const v = describeBox.value.replace(/\s+$/, "");
        describeBox.value = `${v}${v ? (/[.!?]$/.test(v) ? " " : ". ") : ""}${BRIEF_STEMS[p.key]}`;
        describeBox.focus();
        describeBox.setSelectionRange(describeBox.value.length, describeBox.value.length);
        growDescribe();
        drawBriefParts();
      } }));
  }
};

// The box grows with what is written in it instead of scrolling inside a
// fixed frame, and a "too short" note goes the moment there is enough.
const describeBox = /** @type {HTMLTextAreaElement} */ ($("#d-text"));
const growDescribe = () => {
  describeBox.style.height = "auto";
  describeBox.style.height = `${describeBox.scrollHeight + describeBox.offsetHeight - describeBox.clientHeight}px`;
};
describeBox.addEventListener("input", () => {
  growDescribe();
  drawBriefParts();
  if ($("#d-status").textContent === TOO_SHORT && describeBox.value.trim().length >= 10) describeLabel();
});
// ⌘/Ctrl-Return sends it, as in a message box; Return alone is a new line.
describeBox.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("#d-go").click(); }
});
{
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  $("#d-go").title = mac ? "⌘ Return" : "Ctrl+Enter";
  $("#d-key").textContent = mac ? "⌘↵" : "Ctrl ↵";
}

$("#d-go").addEventListener("click", async () => {
  const text = describeBox.value.trim();
  const status = $("#d-status");
  if (text.length < 10) {
    status.textContent = TOO_SHORT;
    $("#d-more").classList.add("on");
    describeBox.focus();
    return;
  }
  const btn = $("#d-go");
  if (btn.disabled) return; // ⌘-Return while it is already working
  const askFirst = $("#d-ask").checked;
  btn.disabled = true;
  status.textContent = "";
  // Ticking the box after pressing the button changed nothing but looked like it
  // should, so it locks for the duration along with the button. So does the
  // box: it is emptied once the plan is made, which lost anything typed meanwhile.
  const ask = $("#d-ask");
  ask.disabled = true;
  describeBox.readOnly = true;
  let failed = "";
  const stop = new AbortController();
  const wait = askFirst ? longSpinner("Working out what to ask you — about twenty seconds.", () => stop.abort())
    : state.hasKey ? longSpinner("Writing the itinerary — usually five or six minutes.", () => stop.abort(), { typical: 330 })
    : spinner("Assembling an offline scaffold…");
  clear($("#describe-working")).append(wait);

  try {
    const res = await api("/trips/describe", "POST", { description: text, askFirst }, { signal: stop.signal });
    // Kept to itself until it is drawn: somebody who opened another trip while
    // this one was being written still has that trip open.
    let made = { ...res.trip, questions: res.questions, ready: res.ready, readSoFar: res.readSoFar };
    const here = () => $("#view-describe")?.classList.contains("active");
    if (!askFirst) {
      try {
        const built = await apiJob(`/trips/${res.trip.id}/itinerary`, undefined, { signal: stop.signal, onProgress: (job) => /** @type {any} */ (wait).show?.(job.soFar) });
        made = { ...built.trip, questions: [], ready: true };
      } catch (err) {
        // The trip is already saved as ready, so its page can retry the build.
        await refresh();
        if (!here()) {
          if (!wasCancelled(err)) report(`${tripName(made)}: ${err.message}`);
          return;
        }
        setOpenTrip(made);
        renderTrip();
        $("#trip-body").prepend(wasCancelled(err)
          ? banner("Stopped. Nothing more is being written or spent on it.")
          : banner(err.message, "error"));
        return;
      }
    }
    describeBox.value = "";
    growDescribe();
    drawBriefParts();
    await refresh();
    // Five minutes is long enough to have gone somewhere else meanwhile.
    if (!here()) {
      readyElsewhere(`${tripName(made)}: ${made.itinerary ? "the itinerary is ready" : "ready for questions"}.`, made.id);
      return;
    }
    setOpenTrip(made);
    renderTrip();
  } catch (err) {
    failed = wasCancelled(err) ? "Stopped." : err.message;
    if (wasCancelled(err)) announce("Stopped.");
  } finally {
    btn.disabled = false;
    ask.disabled = false;
    describeBox.readOnly = false;
    describeLabel();
    // After the label, which would otherwise put its own line over the failure.
    if (failed) status.textContent = failed;
    clear($("#describe-working"));
  }
});
