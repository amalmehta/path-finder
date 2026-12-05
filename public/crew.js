// crew: moved out of app.js, which it still shares state and helpers with.
import { el, $, clear, glide } from "./dom.js";
import { plural, shortWhen } from "./lib.js";
import { FIRMNESS, api, banner, renderTrips, show, slot, spinner, state } from "./app.js";
import { MONTHS_SHORT, sel } from "./record.js";
import { report } from "./notices.js";
import { map } from "./map.js";
import { course } from "./course.js";

// --- what to say to each person ----------------------------------------------
//
// The crew read says who is up for what. This is the next question, which is
// the one you actually act on: what should I say to Ravi, and when.
//
// Three places, one set of facts. A count on the Trips tab so you know there
// is something. A digest that lists everybody. And, per person, a picture of
// their year against yours - which is where the answer comes from in the first
// place, so you can disagree with it.

let openPerson = null;

const URGENCY = {
  now: { label: "Now", rank: 0 },
  soon: { label: "Soon", rank: 1 },
  someday: { label: "Someday", rank: 2 },
};

const nudgeFor = (who) => (state.nudges?.people || []).find((n) => n.who === who) || null;
const pencilledFor = (who) => state.nudges?.pencilled?.[who] || null;

/** The count beside the tab, and the thing a notification is counting. */
function unreadNudges() {
  return Number(state.unreadNudges || 0);
}

function applyNudges(out) {
  state.nudges = out.nudges;
  state.unreadNudges = out.unread ?? 0;
  syncNudgeBadge();
}

/** A number on the Trips tab, because that is where the people are. */
export function syncNudgeBadge() {
  const tab = /** @type {HTMLElement} */ (document.querySelector('nav button[data-view="trips"]'));
  if (!tab) return;
  const people = unreadNudges();
  // A booking counts from a week out, not from when the list starts to mention it.
  const bookings = (state.due || []).flatMap((t) => t.items).filter((b) => b.stage !== "month").length;
  const n = people + bookings;
  let dot = /** @type {HTMLElement} */ (tab.querySelector(".tab-count"));
  if (!n) { dot?.remove(); return; }
  if (!dot) {
    dot = el("span", { class: "tab-count" });
    tab.append(dot);
  }
  dot.textContent = String(n);
  dot.title = [
    people ? `${plural(people, "person", "people")} with something worth saying` : "",
    bookings ? `${plural(bookings, "booking", "bookings")} due within a week or overdue` : "",
  ].filter(Boolean).join(", ");
}

// --- the picture --------------------------------------------------------------

/**
 * One person's year against yours.
 *
 * Twelve months across. Your side is the bar: how much of the month is already
 * taken, and how long the clear run through it is. Their side is the strip
 * underneath - what they said, which is a sentence in a group chat and is
 * drawn as such rather than as fact. Where the two agree is the only part
 * drawn in the accent colour, because that is the only part worth acting on.
 *
 * It redraws rather than animating: the thing that changes is which month you
 * are aiming for, and that is a decision, not a transition.
 */
function personYear(nudge, { pencilled, onPick }) {
  const W = 680;
  const H = 128;
  const left = 4;
  const top = 18;
  const barH = 58;
  const gap = 4;
  const months = nudge.months || [];
  const cols = Math.max(months.length, 1);
  const colW = (W - left * 2) / cols;

  const svg = sel("svg", {
    class: "year-viz", viewBox: `0 0 ${W} ${H}`, width: "100%",
    role: "group", "aria-label": `${nudge.who}'s months against yours`,
  });


  months.forEach((m, i) => {
    const x = left + i * colW;
    const w = Math.max(1, colW - gap);
    const isPencilled = pencilled === m.month;

    const cell = sel("g", {
      class: [
        "year-cell",
        m.overlap ? "is-overlap" : m.open ? "is-open" : "",
        m.said === "no" ? "is-out" : "",
        isPencilled ? "is-pencilled" : "",
      ].filter(Boolean).join(" "),
      tabindex: "0", role: "button",
      "aria-label": monthReading(m, nudge.who),
    });

    // Your side. The slot is the whole month, so the fill is a proportion of
    // something real rather than of whichever month happened to be emptiest.
    // What is already booked comes down from the top; the clear run comes up
    // from the bottom, and the gap between them is the days that are neither.
    cell.append(sel("rect", { class: "year-slot", x, y: top, width: w, height: barH, rx: 3 }));

    const taken = Math.round((Math.min(m.awayDays, m.days) / m.days) * barH);
    if (taken > 0) {
      cell.append(sel("rect", { class: "year-taken", x, y: top, width: w, height: taken, rx: 3 }));
    }

    const free = Math.round((Math.min(m.freeDays, m.days) / m.days) * barH);
    if (free > 0) {
      cell.append(sel("rect", { class: "year-free", x, y: top + barH - free, width: w, height: free, rx: 3 }));
    }

    // Their side: said yes, said no, or said nothing.
    cell.append(sel("rect", {
      class: "year-said", x, y: top + barH + 7, width: w, height: 7, rx: 2.5,
    }));

    cell.append(sel("text", {
      class: "year-label", x: x + w / 2, y: H - 6, "text-anchor": "middle",
      text: MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1],
    }));

    // January is the only one worth naming, so the year is readable.
    if (m.month.endsWith("-01") || i === 0) {
      cell.append(sel("text", {
        class: "year-year", x: x + w / 2, y: 11, "text-anchor": "middle", text: m.month.slice(0, 4),
      }));
    }

    const pick = () => onPick(isPencilled ? null : m.month);
    cell.addEventListener("click", pick);
    cell.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
    });
    cell.append(sel("title", { text: monthReading(m, nudge.who) }));
    svg.append(cell);
  });

  return svg;
}

/** What one month says, in words, for the tooltip and for a screen reader. */
function monthReading(m, who) {
  const when = monthName(m.month);
  const yours = [
    m.freeDays > 0 ? plural(m.freeDays, "clear day", "clear days") : "nothing clear",
    m.awayDays ? `${plural(m.awayDays, "day", "days")} already away` : null,
    m.busy ? plural(m.busy, "thing in the diary", "things in the diary") : null,
  ].filter(Boolean).join(", ");
  const theirs =
    m.said === "yes" ? `${who} said this works`
    : m.said === "no" ? `${who} ruled it out`
    : `${who} didn't say`;
  return `${when} — you have ${yours}. ${theirs}.`;
}

const monthName = (month) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  return `${d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
};

// --- one person ----------------------------------------------------------------

function personPanel(nudge) {
  const box = el("div", { class: "person" });

  const draw = () => {
    clear(box);
    const pencilled = pencilledFor(nudge.who);

    box.append(
      el("div", { class: "person-head" },
        el("span", { class: `person-urgency u-${nudge.urgency}`, text: URGENCY[nudge.urgency]?.label || nudge.urgency }),
        el("span", { class: "crew-firm", text: FIRMNESS[nudge.firmness]?.label || nudge.firmness }),
      ),
      el("blockquote", { class: "person-because", text: nudge.because }),
    );

    if (nudge.fits.kind !== "nothing" && nudge.fits.name) {
      box.append(el("p", { class: "person-fits muted" },
        `Lines up with your ${nudge.fits.kind}: `, el("b", { text: nudge.fits.name })));
    }

    // The sentence the picture is a picture of. One or the other being wrong
    // means they are both wrong, which is the point of them sharing a source.
    const aim = pencilled
      ? nudge.months.find((m) => m.month === pencilled)
      : null;
    const said = aim
      ? el("p", { class: "person-when is-pencilled" },
          el("b", { text: `Pencilled for ${monthName(aim.month)}` }), " — ", describeFreeDays(aim),
          aim.said === "yes" ? `, and ${nudge.who} said it works.`
            : aim.said === "no" ? `, though ${nudge.who} ruled this one out.`
            : `, though ${nudge.who} never named it.`)
      : nudge.best
        ? el("p", { class: "person-when" },
            el("b", { text: monthName(nudge.best.month) }), " — ", nudge.best.reads,
            nudge.best.said === "yes"
              ? `, and ${nudge.who} said it works.`
              : `, though ${nudge.who} never named it — you're free and they didn't rule it out.`)
        : el("p", { class: "person-when muted", text:
            state.calendar
              ? "No month in the next year works for both of you."
              : "Subscribe a calendar in Settings and this can say when." });
    box.append(said);

    box.append(personYear(nudge, {
      pencilled,
      onPick: async (month) => {
        try {
          applyNudges(await api("/crew/nudges/pencil", "POST", { who: nudge.who, month: month || "" }));
          draw();
        } catch (err) {
          box.append(banner(err.message, "error"));
        }
      },
    }));

    box.append(el("p", { class: "person-key muted" },
      el("i", { class: "key-swatch k-free" }), "your clear days  ",
      el("i", { class: "key-swatch k-taken" }), "already booked  ",
      el("i", { class: "key-swatch k-yes" }), `what ${nudge.who} said  `,
      el("i", { class: "key-swatch k-overlap" }), "both  ",
      el("span", { text: "— click a month to pencil it in." })));

    return box;
  };

  return draw();
}

const describeFreeDays = (m) =>
  m.freeDays > 0
    ? `you have ${plural(m.freeDays, "clear day", "clear days")}`
    : "you have nothing clear";

// --- the digest ------------------------------------------------------------------

export function nudgesBox() {
  const box = el("div", { class: "box nudgebox" });
  const body = el("div");

  const draw = () => {
    clear(body);
    const nudges = state.nudges;
    const people = nudges?.people || [];
    const crew = state.crew?.people || [];

    const build = el("button", {
      class: people.length ? "btn ghost" : "btn",
      text: people.length ? "Work it out again" : "Work out what to say",
    });
    build.addEventListener("click", async () => {
      build.disabled = true;
      const waiting = state.hasKey
        ? spinner("Holding what each of them said against your year…")
        : spinner("Working…");
      body.append(waiting);
      try {
        applyNudges(await api("/crew/nudges", "POST"));
        announceNudges();
        draw();
      } catch (err) {
        waiting.replaceWith(banner(err.message, "error"));
        build.disabled = false;
      }
    });

    if (!crew.length) {
      body.append(el("p", { class: "muted", text:
        "Read a conversation below first. Once it knows who said what, this works out what to say to each of them." }));
      return; // the heading is added once, below - adding it here too showed it twice
    }

    if (!people.length) {
      body.append(
        el("p", { class: "muted", text:
          `${plural(crew.length, "person", "people")} read. This takes what each of them said and holds it against your trips, your map and the months your calendar has room in.` }),
        el("div", { class: "row", style: "margin-top:12px" }, build),
      );
      return;
    }

    const unread = unreadNudges();
    body.append(el("p", { class: "muted nudge-when" },
      unread
        ? el("b", { text: `${plural(unread, "person", "people")} you haven't looked at. ` })
        : null,
      `Worked out ${shortWhen(nudges.at.slice(0, 10))}, from what each of them said.`,
    ));

    for (const nudge of people) {
      const isOpen = openPerson === nudge.who;
      const row = el("div", { class: `nudge-row ${isOpen ? "is-open" : ""}` });

      const head = el("button", { class: "nudge-head" },
        el("span", { class: `nudge-dot u-${nudge.urgency}`, title: URGENCY[nudge.urgency]?.label }),
        el("span", { class: "nudge-who" },
          el("b", { text: nudge.who }),
          !nudges.seen[nudge.who] || nudges.seen[nudge.who] < nudges.at
            ? el("i", { class: "nudge-new", title: "Not looked at yet" })
            : null),
        el("span", { class: "nudge-line", text: nudge.headline }),
        pencilledFor(nudge.who)
          ? el("span", { class: "nudge-pencilled", text: monthName(pencilledFor(nudge.who)).split(" ")[0] })
          : null,
      );

      head.addEventListener("click", async () => {
        const wasOpen = openPerson === nudge.who;
        openPerson = wasOpen ? null : nudge.who;
        // Opening somebody is looking at them.
        if (!wasOpen) {
          try { applyNudges(await api("/crew/nudges/seen", "POST", { who: nudge.who })); }
          catch (err) { unseen(nudge.who, err); }
        }
        draw();
      });

      row.append(head);
      if (isOpen) row.append(personPanel(nudge));
      body.append(row);
    }

    body.append(el("div", { class: "row", style: "margin-top:14px" },
      build,
      unread ? el("button", { class: "btn ghost small", text: "Mark all read", onclick: async () => {
        try { applyNudges(await api("/crew/nudges/seen", "POST", {})); }
        catch (err) { unseen(null, err); }
        draw();
      } }) : null,
      el("button", { class: "btn ghost small", text: "Forget these", onclick: async () => {
        applyNudges(await api("/crew/nudges", "DELETE"));
        openPerson = null;
        draw();
      } }),
    ));
  };

  draw();
  box.append(
    el("div", { class: "course-head" }, el("h3", { text: "What to say to each of them" })),
    el("p", { class: "muted", style: "margin:8px 0 14px", text: "One thing to say to each person." }),
    body,
  );
  return box;
}

/**
 * A notification per person, in the Mac app.
 *
 * Only for people whose nudge has not been looked at, only when the window is
 * not already in front, and never more than a few at once - the point is to
 * be told, not to be buried.
 */
function announceNudges() {
  const people = (state.nudges?.people || []).filter(
    (n) => !state.nudges.seen[n.who] || state.nudges.seen[n.who] < state.nudges.at
  );
  if (!people.length) return;
  window.pathFinder?.notify?.(
    people.slice(0, 4).map((n) => ({
      who: n.who,
      title: n.who,
      body: n.headline,
      urgency: n.urgency,
    }))
  );
}

/**
 * Marking someone as read didn't go through. Said, quietly: it used to be
 * dropped, so the count came back as unread with no reason given.
 * @param {string|null} who
 * @param {any} err
 */
function unseen(who, err) {
  report(`Couldn't mark ${who || "them"} as read (${err?.message || "no answer"}), so ${who ? "it" : "they"} will still show as new.`);
}

/** Clicking a Mac notification opens that person. */
export function watchForNudgeOpens() {
  window.pathFinder?.onOpenPerson?.((who) => {
    if (!nudgeFor(who)) return;
    openPerson = who;
    renderTrips();
    show("trips");
    api("/crew/nudges/seen", "POST", { who }).then(applyNudges).then(renderTrips).catch((err) => unseen(who, err));
    $(".nudgebox")?.scrollIntoView({ block: "center", behavior: glide() });
  });
}

