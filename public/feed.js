// feed: moved out of app.js, which it still shares state and helpers with.
import { $, clear, el } from "./dom.js";
import { cardFit, plural } from "./lib.js";
import { sel } from "./record.js";
import { openFind } from "./find.js";
import { notice, report } from "./notices.js";
import { renderTrip, settleClamps, shareButton, slugify } from "./trip.js";
import { MONTH_SHORT, openTripById } from "./trips.js";
import { beginTaste } from "./profile.js";
import { api, apiJob, banner, localDay, refresh, setOpenTrip, spinner, state, wasCancelled } from "./app.js";

let feedLoading = false;
let feedExhausted = false;
let dailyLoading = false;

// --- feed -------------------------------------------------------------------

function signalFor(slug) {
  return state.signals.find((s) => s.slug === slug)?.action || null;
}

export async function startTrip(slug) {
  await planFrom({ slug });
}

/**
 * Start planning somewhere - or open the trip already being planned there.
 *
 * "Plan this trip" on a card already planned started a second interview and
 * a second trip of the same name. It opens the one there is now, says so,
 * and offers a fresh one for the times that is really what is wanted.
 */
/**
 * How well each feed card fits now (cardFit in lib.js), from what is known:
 * which they kept, put off or planned, and the words of the plans they made.
 */
export function feedFitter() {
  const by = (a) => new Set((state.signals || []).filter((s) => s.action === a).map((s) => s.slug));
  const planned = new Set((state.trips || []).map((t) => t.slug).filter(Boolean));
  const planWords = new Set((state.trips || []).filter((t) => t.status === "planned")
    .flatMap((t) => `${t.destination || ""} ${t.headline || ""} ${t.season || ""}`.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 4));
  const skip = new Set([...by("dismissed"), ...by("later")]);
  return (c) => cardFit(c, { today: localDay(), saved: by("saved"), skip, planned, planWords });
}

export async function planFrom(what, { again = false } = {}) {
  const res = await api("/trips", "POST", { ...what, again });
  if (res.existing && !res.trip.itinerary && res.trip.status === "interviewing" && !res.questions?.length) {
    // Mid-interview with nothing kept: the usual way in picks it up.
    return openTripById(res.trip.id);
  }
  setOpenTrip({ ...res.trip, questions: res.questions || [], ready: res.ready, readSoFar: res.readSoFar });
  await refresh();
  renderTrip();
  if (res.existing) {
    const fresh = el("button", { class: "linklike", text: "Plan a new one anyway" });
    fresh.addEventListener("click", async () => {
      fresh.disabled = true;
      try { await planFrom(what, { again: true }); }
      catch (err) { fresh.disabled = false; report(err); }
    });
    $("#trip-body").prepend(el("div", { class: "banner" },
      `You're already planning this one — here it is. `, fresh));
  }
}

// Plain words rather than the enum: "far" alone reads as a judgement, and what
// it means here is three legs and a ferry.
const REACH = { easy: "easy to get to", fair: "a connection or a drive", far: "a long way in" };

/**
 * A photo that never arrives should take its space back.
 *
 * These come from an external source and some of them have simply gone: the
 * console fills with 404s and the layout keeps a grey rectangle where a
 * picture was supposed to be. A frame with nothing in it is worse than no
 * frame, so the element removes itself and whatever it was inside closes up.
 */
/**
 * A photo's address at the width it is drawn. The kept photos run to 5 MB;
 * a 300-pixel cover asks for the 480 copy and gets one a tenth the size.
 * A full-size view asks with no width and gets the original.
 */
export const photoSrc = (id, width) => `/api/photos/${id}${width ? `?w=${width}` : ""}`;

export function photoEl(attrs, { onGone } = /** @type {{ onGone?: () => void }} */ ({})) {
  const img = el("img", { loading: "lazy", decoding: "async", ...attrs });
  img.addEventListener("error", () => {
    img.remove();
    onGone?.();
  }, { once: true });
  return img;
}

/**
 * A card's picture, edge to edge across its top, with the credit it owes -
 * behind a small ⓘ in the corner rather than a line of small print on every
 * card. Still one tap away, which is what the licence asks for.
 */
function cardPhoto(photo) {
  const fig = el("figure", { class: "card-photo" });
  const credit = [photo.credit, photo.license].filter(Boolean).join(" · ") || "Wikimedia Commons";
  fig.append(
    photoEl({ src: photoSrc(photo.id, 960), alt: photo.subject || "" }, { onGone: () => fig.remove() }),
    el("details", { class: "photo-credit" },
      el("summary", { "aria-label": "Photo credit", title: credit, text: "i" }),
      el("figcaption", {},
        el("span", { text: credit }),
        photo.sourceUrl && el("a", { href: photo.sourceUrl, target: "_blank", rel: "noopener", text: "source" })
      )
    )
  );
  return fig;
}

// Pictures for cards drawn without one, fetched one at a time in the
// background so a page of cards is readable before any of them has arrived.
const photoQueue = [];
let photoRun = null;
function wantPhoto(card) {
  if (card.photo !== undefined || photoQueue.includes(card)) return;
  photoQueue.push(card);
  photoRun ||= (async () => {
    while (photoQueue.length) {
      const c = photoQueue.shift();
      try {
        const { photo } = await api(`/feed/${encodeURIComponent(c.slug)}/photo`, "POST");
        c.photo = photo;
        if (!photo) continue;
        for (const node of document.querySelectorAll(`article.card[data-slug="${CSS.escape(c.slug)}"]`)) {
          if (node.querySelector(".card-photo")) continue;
          const fig = cardPhoto(photo);
          fig.classList.add("in");
          node.prepend(fig);
        }
      } catch {
        // Wikipedia being out of reach is no reason to stop reading the feed;
        // the card is asked about again next time it is drawn.
      }
    }
  })().finally(() => { photoRun = null; });
}

/** A small map-pin mark, so the line it leads reads as "where" at a glance. */
function placeMark() {
  const svg = sel("svg", { class: "ic", width: 14, height: 14, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(sel("path", { d: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" }), sel("circle", { cx: 12, cy: 9.5, r: 2.5 }));
  return svg;
}

function cardNode(card) {
  const sig = signalFor(card.slug);
  const node = el("article", { class: `card ${sig === "saved" ? "saved" : sig === "dismissed" ? "dismissed" : ""}`.trim(), tabIndex: 0 });
  node.dataset.slug = card.slug;
  if (card.photo) node.append(cardPhoto(card.photo));
  else wantPhoto(card);

  // Read top to bottom as: what it is called, where it is, what it is, what
  // you would do there and what it feels like - then why it is for you. The
  // place used to be a faint 13px aside beside the name, and what you would
  // actually do was the last line on the card, under everything else: a card
  // could be read twice without knowing where it was or what the trip was.
  // The card says what it is, where, in one line, and when and for how long.
  // Everything else - what you'd do, the feel, why it suits you - is one tap
  // down under "More": twenty cards of seventy words each was a wall.
  const where = [card.region, card.country].filter((x, i, all) => x && all.indexOf(x) === i).join(", ");
  node.append(
    el("div", { class: "card-head" }, el("div", { class: "card-name", text: card.name })),
    where && el("div", { class: "card-where" }, placeMark(), el("span", { text: where })),
    el("p", { class: "card-one", text: card.oneLiner }),
  );

  const facts = [shortMonths(card.bestMonths), card.idealLength, BUDGET[card.budgetBand] || card.budgetBand].filter(Boolean);
  if (facts.length) node.append(el("div", { class: "card-facts", text: facts.join("  ·  ") }));

  const more = cardMore(card);
  if (more) node.append(more);

  // Already being planned: say so on the card, and open it rather than start again.
  const planned = (state.trips || []).find((t) => !t.archivedAt && t.slug === card.slug);
  const plan = el("button", { class: "primary", text: planned ? "Open your trip" : "Plan this trip" });
  if (planned) plan.addEventListener("click", () => openTripById(planned.id));
  else plan.addEventListener("click", async () => {
    plan.disabled = true;
    plan.textContent = "Starting the interview…";
    try {
      await startTrip(card.slug);
    } catch (err) {
      plan.disabled = false;
      plan.textContent = "Plan this trip";
      node.append(banner(err.message, "error"));
    }
  });

  const toggle = (action, onLabel, offLabel) => {
    const key = REACTION_KEYS[action];
    const b = el("button", {
      class: sig === action ? "on" : "", text: sig === action ? onLabel : offLabel,
      title: `${sig === action ? onLabel : offLabel} (${key.toUpperCase()})`, "aria-keyshortcuts": key.toUpperCase(),
      // A toggle, said as one: a screen reader hears "pressed" on a kept card
      // rather than a label that changed without saying it was a state.
      "aria-pressed": String(sig === action),
    });
    b.dataset.reaction = action;
    b.addEventListener("click", async () => {
      b.disabled = true;
      const next = sig === action ? "cleared" : action;
      try {
        const { signals } = await api("/feed/signal", "POST", { slug: card.slug, action: next });
        state.signals = signals;
      } catch (err) {
        b.disabled = false;
        return report(err);
      }
      // Kept: write its brief now, in the background, so it is there to read
      // by the time they come back to it. Only once; a kept card's brief is
      // rewritten by hand.
      if (next === "saved" && !card.placeBrief) writeBrief(card);
      // Into or out of "Saved for later" moves the card between the fold and
      // the feed, so the whole feed is drawn again.
      if (next === "later" || sig === "later") { renderFeed(); return; }
      // Turned down: out of the way at once, with a way back, rather than
      // left in the scroll at forty per cent.
      const fresh = next === "dismissed" ? dismissedNode(card) : cardNode(card);
      const wasFocused = node.contains(document.activeElement);
      node.replaceWith(fresh);
      settleClamps(fresh.parentNode || fresh);
      // Reacting by key walks on to the next card, so a run of them is a run
      // of single presses.
      if (wasFocused) /** @type {HTMLElement} */ (fresh.nextElementSibling?.matches(".card") ? fresh.nextElementSibling : fresh).focus({ preventScroll: false });
    });
    return b;
  };

  // "Pin" did not say what pinning was for. It puts the place on the bucket
  // list beside the map - which the feed never mentioned, so two cards of
  // thirty-three were ever kept.
  node.append(
    el("div", { class: "card-actions" },
      plan,
      el("div", { class: "card-quiet" },
        toggle("saved", "On your bucket list", "Add to bucket list"),
        toggle("later", "Saved for later", "Save for later"),
        toggle("dismissed", "Not for me", "Not for me"))
    )
  );
  const brief = briefRow(card);
  if (brief) node.append(brief);
  return node;
}

// One key per reaction, on the card that has focus or is under the pointer.
// Two of 66 cards were ever reacted to: three buttons at the bottom of a tall
// card were too far to reach for a quick no.
const REACTION_KEYS = { saved: "b", later: "l", dismissed: "x" };
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !state) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(/** @type {HTMLElement} */ (e.target)?.tagName || "") || /** @type {HTMLElement} */ (e.target)?.isContentEditable) return;
  if (!$("#view-feed")?.classList.contains("active")) return;
  const action = Object.keys(REACTION_KEYS).find((a) => REACTION_KEYS[a] === e.key.toLowerCase());
  if (!action) return;
  const card = /** @type {HTMLElement} */ (document.activeElement)?.closest?.("#view-feed .card") || $("#view-feed .card:hover");
  const button = card?.querySelector(`button[data-reaction="${action}"]`);
  if (!button || button.disabled) return;
  e.preventDefault();
  if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
  button.click();
});

// --- a brief on a kept card ---------------------------------------------------
//
// Putting a card on the bucket list writes a short, photographed brief on the
// place: why it suits you, what it would be like, and what you need to know to
// decide. It runs as a job on the server, so leaving the Feed doesn't stop it.

/** Briefs being written from this page, by slug. */
export const briefWriting = new Map();

const briefPage = (card) => `/api/feed/${encodeURIComponent(card.slug)}/preview.html`;
const briefPdfName = (card) => `${card.name} brief.pdf`;

/** Start a card's brief, or join the one already being written. */
function writeBrief(card) {
  if (briefWriting.has(card.slug)) return briefWriting.get(card.slug);
  const run = apiJob(`/feed/${encodeURIComponent(card.slug)}/brief`)
    .then((result) => followBrief(card, result))
    .catch((err) => { if (!wasCancelled(err)) report(`The brief on ${card.name} didn't finish: ${err.message}`); })
    .finally(() => { briefWriting.delete(card.slug); redrawBrief(card); });
  briefWriting.set(card.slug, run);
  redrawBrief(card);
  return run;
}

/** A brief has landed: keep it, file its PDF in the Mac app, and say so. */
export async function followBrief(card, result) {
  const fresh = result?.card?.placeBrief;
  if (!fresh) return;
  card.placeBrief = fresh;
  // In the Mac app the PDF is made as soon as the brief is, into
  // Documents/Path Finder/Briefs, so it is there to open without asking.
  let filed = false;
  if (window.pathFinder?.keepPdf) {
    try { filed = Boolean((await window.pathFinder.keepPdf(`${location.origin}${briefPage(card)}`, briefPdfName(card)))?.saved); }
    catch (err) { console.error(err); }
  }
  notice(`The brief on ${card.name} is ready${filed ? ", and saved in Documents › Path Finder › Briefs" : ""}.`,
    { actions: [["Open it", () => openBrief(card)]] });
}

/** Open a card's brief: the PDF in the Mac app, the page in a new tab in a browser. */
async function openBrief(card) {
  if (window.pathFinder?.keepPdf) {
    try { await window.pathFinder.keepPdf(`${location.origin}${briefPage(card)}`, briefPdfName(card), { open: true }); }
    catch (err) { report(`Couldn't open the brief: ${err.message}`); }
    return;
  }
  window.open(briefPage(card), "_blank", "noopener");
}

/** Redraw the brief line on every copy of this card on screen. */
export function redrawBrief(card) {
  for (const node of document.querySelectorAll(`article.card[data-slug="${CSS.escape(card.slug)}"]`)) {
    node.querySelector(".card-brief")?.remove();
    const row = briefRow(card);
    if (row) node.append(row);
  }
}

/**
 * The line under a kept card's actions: being written, ready to open, or -
 * for cards kept before briefs existed, or one that failed - a button to
 * write it. Nothing on a card that isn't kept and has no brief.
 */
function briefRow(card) {
  const kept = signalFor(card.slug) === "saved";
  const b = card.placeBrief;
  if (briefWriting.has(card.slug)) {
    return el("div", { class: "card-brief writing" },
      el("span", { class: "spinner small", "aria-hidden": "true" }),
      el("span", { text: state.hasKey ? "Writing the brief: checking the facts, then finding pictures. About a minute." : "Putting the brief together from the card." }));
  }
  if (b) {
    const open = el("button", { class: "btn ghost", text: window.pathFinder?.keepPdf ? "Open brief (PDF)" : "Read the brief", onclick: () => openBrief(card) });
    const again = el("button", { class: "linklike quiet", text: "Write again", onclick: () => writeBrief(card) });
    return el("div", { class: "card-brief" },
      open,
      shareButton(`/api/feed/${encodeURIComponent(card.slug)}/export.html`, `${slugify(b.title || card.name)}-brief.html`, "Save as a file"),
      el("span", { class: "muted", text: b.offline ? "Written offline, from the card alone." : `Written ${b.at ? b.at.slice(0, 10) : ""}.` }),
      again);
  }
  if (!kept) return null;
  return el("div", { class: "card-brief" },
    el("button", { class: "btn ghost", text: "Write the brief", onclick: () => writeBrief(card) }),
    el("span", { class: "muted", text: state.hasKey ? "A photographed page on the place, with the facts checked. A few cents." : "From the card alone, until there's an API key." }));
}

// Months as they're read at a glance: "Jun, Jul, Sep", and a run of three or
// more as a range - "Nov–Mar" - when they follow on. (MONTH_SHORT is with
// the trip list, further down.)
function shortMonths(months) {
  const list = (months || []).map((m) => MONTH_SHORT.findIndex((s) => String(m).startsWith(s))).filter((i) => i >= 0);
  if (!list.length) return (months || []).join(", ");
  const follows = list.every((m, i) => i === 0 || m === (list[i - 1] + 1) % 12);
  if (follows && list.length >= 3) return `${MONTH_SHORT[list[0]]}–${MONTH_SHORT[list.at(-1)]}`;
  return list.map((i) => MONTH_SHORT[i]).join(", ");
}

const BUDGET = { shoestring: "$", moderate: "$$", splurge: "$$$" };

/** What a card says once you ask: what you'd do, the feel, and why it suits you. */
function cardMore(card) {
  const body = el("div", { class: "card-more-body" });
  const doing = [...new Set(card.activities || [])].filter(Boolean);
  if (doing.length) {
    const chips = el("div", { class: "card-row" }, el("span", { class: "card-row-lead", text: "What you'd do" }));
    for (const a of doing) chips.append(el("span", { class: "tag do", text: a }));
    body.append(chips);
  }
  if (card.signatureDay)
    body.append(el("p", { class: "card-day" }, el("b", { text: "A day here" }), el("span", { text: card.signatureDay })));
  const feel = [...new Set(card.vibeTags || [])].filter(Boolean);
  if (feel.length)
    body.append(el("div", { class: "card-row card-feel" }, el("span", { class: "card-row-lead", text: "The feel" }), el("span", { text: feel.join("  ·  ") })));
  if (card.whyYou) body.append(el("p", { class: "card-why", text: card.whyYou }));
  const hooks = [...new Set(card.tasteHooks || [])];
  if (hooks.length) {
    const tags = el("div", { class: "tags" }, el("span", { class: "tags-lead", text: "Because you like" }));
    for (const h of hooks) tags.append(el("span", { class: "tag hook", text: h }));
    body.append(tags);
  }
  // How hard it is to get to, said in words.
  if (card.reach) body.append(el("p", { class: "card-reach muted", text: `Getting there: ${REACH[card.reach] || card.reach}.` }));
  if (!body.childNodes.length) return null;
  return el("details", { class: "card-more" }, el("summary", { text: "More" }), body);
}

/** A card turned down: one line, and a way back. */
function dismissedNode(card) {
  const node = el("article", { class: "card card-gone" });
  node.dataset.slug = card.slug;
  const undo = el("button", { class: "linklike", text: "Undo" });
  undo.addEventListener("click", async () => {
    undo.disabled = true;
    try {
      const { signals } = await api("/feed/signal", "POST", { slug: card.slug, action: "cleared" });
      state.signals = signals;
      const fresh = cardNode(card);
      node.replaceWith(fresh);
      settleClamps(fresh.parentNode || fresh);
    } catch (err) { undo.disabled = false; report(err); }
  });
  node.append(el("span", { class: "muted", text: `${card.name} — not for you. It won't be suggested again. ` }), undo);
  return node;
}

// The feed opens on a few, not on everything ever recommended: three at a
// time, more as you scroll, and a new batch asked for only once those run out.
// Six was most of a laptop screen per card times six, under Today's three.
const FEED_PAGE = 3;
// Which cards are drawn, by slug rather than a count: a count went wrong as
// soon as More put new cards in among ones not yet shown, and the ones left
// behind could never be scrolled to - the next scroll asked the model instead.
export const feedShown = new Set();
// Saved for later and turned down both leave the running feed; later has its own fold above it.
const feedVisible = () => state.feed.cards.filter((c) => c.dailyOn !== localDay() && !["dismissed", "later"].includes(signalFor(c.slug)));

/** Draw cards at the end of the running feed; ones a scroll brought ease in, a beat apart. */
function addToFeed(cards, { arrive = false } = {}) {
  const list = $("#feed-list");
  const before = list.querySelector(".feed-hidden");
  cards.forEach((c, i) => {
    feedShown.add(c.slug);
    const node = cardNode(c);
    if (arrive) {
      node.classList.add("arrive");
      node.style.setProperty("--arrive-delay", `${i * 90}ms`);
    }
    list.insertBefore(node, before);
  });
  settleClamps(list);
}

/** Show the next few cards already loaded. False when there are none left. */
function revealMore() {
  // The scroll watcher can fire before the app has its state.
  if (!state?.profile?.derived) return false;
  const next = feedVisible().filter((c) => !feedShown.has(c.slug)).slice(0, FEED_PAGE);
  if (!next.length) return false;
  addToFeed(next, { arrive: true });
  return true;
}

export function renderFeed() {
  const list = clear($("#feed-list"));
  clear($("#feed-banner"));

  if (!state.profile.derived) {
    $("#feed-lede").textContent = "Tell the planner what you love first — it recommends from taste, not from a blank slate.";
    list.append(
      el("div", { class: "empty" },
        el("p", { text: "No travel profile yet. Six questions: what you listen to, watch and read, what you do when you get there, the places that stayed with you, and anything else. The feed is read off them." }),
        el("button", { class: "btn", text: "Start with your taste", onclick: beginTaste })
      )
    );
    return;
  }

  $("#feed-lede").textContent = "Picked for your taste. On a card, B adds it to the bucket list, L saves it for later and X turns it down.";
  renderToday();
  renderLater();
  if (state.feed.daily?.date !== localDay()) loadDaily();
  // Today's picks are shown above; once their day has gone they join the rest.
  const cards = state.feed.cards.filter((c) => c.dailyOn !== localDay());
  if (!cards.length) {
    list.append(el("div", { class: "empty", text: "Finding your first few places…" }));
    loadMore();
    return;
  }
  // What you turned down stays out of the feed, counted at the end.
  const gone = cards.filter((c) => signalFor(c.slug) === "dismissed");
  // Redrawn after a card is saved or turned down, the feed keeps what was open.
  const visible = feedVisible();
  let drawn = visible.filter((c) => feedShown.has(c.slug));
  if (!drawn.length) {
    drawn = visible.slice(0, FEED_PAGE);
    for (const c of drawn) feedShown.add(c.slug);
  }
  for (const c of drawn) list.append(cardNode(c));
  if (gone.length) {
    const reveal = el("button", { class: "linklike", text: "Show them" });
    const line = el("p", { class: "feed-hidden muted" }, `${plural(gone.length, "place", "places")} you said weren't for you. `, reveal);
    reveal.addEventListener("click", () => {
      line.replaceWith(...gone.map((c) => cardNode(c)));
      settleClamps(list);
    });
    list.append(line);
  }
  settleClamps(list);
  fillActivities();
}

/**
 * Cards drawn before cards said what you'd do there get it filled in, once,
 * quietly: one call for the lot, and each card redrawn as its answer lands.
 * Not retried in the same session if it fails - the card already shows its
 * best day in that place, which says the same thing in a sentence.
 */
let activitiesAsked = false;
async function fillActivities() {
  if (activitiesAsked || !state.hasKey) return;
  if (!state.feed.cards.some((c) => !(c.activities || []).length)) return;
  activitiesAsked = true;
  try {
    const out = await api("/feed/activities", "POST");
    for (const { slug, activities } of out.cards || []) {
      const card = state.feed.cards.find((c) => c.slug === slug);
      if (!card) continue;
      card.activities = activities;
      for (const node of document.querySelectorAll(`article.card[data-slug="${CSS.escape(slug)}"]`)) {
        const fresh = cardNode(card);
        node.replaceWith(fresh);
        settleClamps(fresh.parentNode || fresh);
      }
    }
  } catch {
    // Quiet on purpose: nothing was lost, and the card reads fine without.
  }
}

/**
 * Cards you're undecided about: kept aside, out of the feed, without going on
 * the bucket list or the map. Folded until opened; the count says they're there.
 */
let laterOpen = false;
function renderLater() {
  const box = clear($("#feed-later"));
  // Today's picks stay in Today until their day is over, then fold in here.
  const later = state.feed.cards.filter((c) => signalFor(c.slug) === "later" && c.dailyOn !== localDay());
  if (!later.length) return;
  const fold = el("details", { class: "later-box" },
    el("summary", {}, el("b", { text: "Saved for later" }), el("span", { class: "muted", text: ` · ${later.length}` })));
  fold.open = laterOpen;
  fold.addEventListener("toggle", () => { laterOpen = fold.open; });
  for (const c of later) fold.append(cardNode(c));
  box.append(fold);
  settleClamps(fold);
}

/** Today's picks, above the feed that keeps going. */
function renderToday() {
  const box = clear($("#feed-today"));
  if (!state.profile.derived) return;
  const picks = state.feed.cards.filter((c) => c.dailyOn === localDay());
  if (!picks.length && !dailyLoading) return;

  const label = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  box.append(el("div", { class: "today-head" },
    el("h2", { text: "Today" }),
    el("span", { class: "muted", text: label })
  ));
  if (dailyLoading && !picks.length) box.append(spinner("Picking today's three…"));
  for (const c of picks) box.append(cardNode(c));
  settleClamps(box);
}

async function loadDaily() {
  if (dailyLoading || !state?.profile.derived) return;
  dailyLoading = true;
  renderToday();
  try {
    const { date, cards } = await api("/feed/daily", "POST", { date: localDay() });
    const known = new Set(state.feed.cards.map((c) => c.slug));
    state.feed.cards.push(...cards.filter((c) => !known.has(c.slug)));
    state.feed.daily = { date };
  } catch (err) {
    dailyLoading = false;
    clear($("#feed-today")).append(banner(`Couldn't pick today's places: ${err.message}`, "error"));
    return;
  }
  dailyLoading = false;
  // Yesterday's picks have just moved down into the feed, so redraw all of it.
  if (state.feed.daily.date === localDay()) renderFeed();
}

/**
 * Ask for a new batch. Each one is a model call when there's a key, so a scroll
 * only gets here once every card already loaded has been shown.
 */
async function loadMore({ asked = false } = {}) {
  if (feedLoading || feedExhausted || !state?.profile.derived) return;
  feedLoading = true;
  const status = clear($("#feed-status"));
  status.append(spinner(state.hasKey ? "Reading your taste for the next batch…" : "Matching offline…"));
  try {
    const { cards, exhausted } = await api("/feed", "POST", { count: 6, lens: $("#feed-lens").value });
    state.feed.cards.push(...cards);
    clear($("#feed-status"));
    if (exhausted) {
      feedExhausted = true;
      $("#feed-status").append(el("div", { class: "empty", text: "That's all for now. Nudge the steer above and press More for a fresh handful." }));
    } else {
      const list = $("#feed-list");
      if (list.querySelector(".empty")) clear(list);
      // Pressed More: the whole handful, it's what was asked for. Scrolled to
      // the end: the first few of it, and the rest as the scrolling goes on.
      if (asked) addToFeed(cards);
      else revealMore();
    }
  } catch (err) {
    clear($("#feed-status")).append(banner(err.message, "error"));
  } finally {
    feedLoading = false;
  }
}

$("#find-open")?.addEventListener("click", () => openFind());

// Every listener the page sets up before the state arrives waits for it: a
// window restored onto the Feed fired the scroll watcher at the loading screen
// and threw reading the feed of a state that was still null.
$("#feed-more").addEventListener("click", () => { if (!state) return; feedExhausted = false; loadMore({ asked: true }); });
$("#feed-lens").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && state) { feedExhausted = false; loadMore({ asked: true }); }
});

// A window left open overnight still gets the new day's picks: checked when it
// comes back into view, and every so often while it sits there.
const dailyDue = () => {
  if (state?.profile.derived && state.feed.daily?.date !== localDay() && $("#view-feed").classList.contains("active")) renderFeed();
};
document.addEventListener("visibilitychange", () => { if (!document.hidden) dailyDue(); });
setInterval(dailyDue, 10 * 60 * 1000);

// Infinite scroll: fire when the bottom of the feed comes into view. Close to
// the bottom rather than well before it, so the cards are seen arriving.
const sentinel = el("div", { style: "height:1px" });
$("#view-feed").append(sentinel);
const feedEnd = new IntersectionObserver((entries) => {
  if (!state || !entries[0].isIntersecting || !$("#view-feed").classList.contains("active")) return;
  if (revealMore()) {
    // The observer only speaks when the end crosses in or out of view, and a
    // few short cards can leave it in view with nothing more ever opening.
    // Watching afresh answers for where it is now. Only after cards already
    // loaded: after a fetch it takes a scroll, so a tall window can't keep
    // asking the model for batches nobody has looked at.
    feedEnd.unobserve(sentinel);
    feedEnd.observe(sentinel);
  } else loadMore();
}, { rootMargin: "200px" });
feedEnd.observe(sentinel);

/** Assign feedExhausted from another module. */
export function setFeedExhausted(value) { feedExhausted = value; }
