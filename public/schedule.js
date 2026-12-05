// schedule: moved out of app.js, which it still shares state and helpers with.
import { clear, el } from "./dom.js";
import { plural } from "./lib.js";
import { unitChoice } from "./map.js";
import { announce } from "./notices.js";
import { calendarHref } from "./trip.js";
import { api, banner, longSpinner, openTrip, setOpenTrip, wasCancelled } from "./app.js";

// --- the plan, on real dates -------------------------------------------------
//
// The itinerary says what the days are. This says which day falls on which
// date, what time to start given when it actually gets light there, and where
// the weather makes the backup the better plan.
//
// The one thing this screen must never blur: whether the weather it is
// reasoning from is a forecast for those dates or ten years of what the place
// is usually like. A forecast supports "Thursday is the clear one". A record
// supports "the mornings here are the dry half" and nothing about a Thursday
// six months out.

const SLOT_LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", meal: "Eating" };

const dayName = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()} ` +
    d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
};

/** Degrees, written the way the reader expects them. */
const temp = (c) => (c === null || c === undefined ? "" : unitChoice() === "mi" ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`);

export function scheduleBox(host) {
  const t = openTrip;
  const box = el("div", { class: "box schedbox" });
  const body = el("div");

  const draw = () => {
    clear(body);
    const s = t.schedule;

    const make = el("button", {
      class: s ? "btn ghost" : "btn",
      text: s ? "Work it out again" : "Put it on real dates",
    });

    make.addEventListener("click", async () => {
      make.disabled = true;
      const stop = new AbortController();
      const waiting = longSpinner("Reading the weather and the light for those dates…", () => stop.abort());
      body.append(waiting);
      try {
        const out = await api(`/trips/${t.id}/schedule`, "POST", {}, { signal: stop.signal });
        t.schedule = out.schedule;
        setOpenTrip({ ...openTrip, schedule: out.schedule });
        announce("Scheduled.");
        draw();
      } catch (err) {
        waiting.replaceWith(wasCancelled(err) ? banner("Stopped.") : banner(err.message, "error"));
        make.disabled = false;
      }
    });

    if (!t.departure) {
      body.append(
        el("p", { class: "muted", text:
          "Set when you're going, at the top of the trip, and this lays the days out on real dates — which day gets the clear weather, what time to start for the light, and where the backup plan is the better one." }),
      );
      return; // the heading is added once, below - adding it here too showed it twice
    }

    if (!s) {
      body.append(
        el("p", { class: "muted", text:
          `Leaving ${dayName(t.departure)}. This puts each planned day on a date, against what the weather will be doing and when it gets light.` }),
        el("div", { class: "row", style: "margin-top:12px" }, make),
      );
      return;
    }

    // A schedule built against a plan that has since been rewritten is not a
    // schedule for this trip, and showing it as though it were is worse than
    // showing nothing.
    if (s.stale) {
      body.append(banner(
        s.staleBecause === "departure"
          ? "The departure has moved since this was worked out, so these are the old dates. Work it out again."
          : "The plan has been rebuilt since this was worked out, so the days it refers to may have changed. Work it out again.",
        "warn",
      ));
    }

    // What the whole thing rests on, said before anything else.
    body.append(el("p", { class: `sched-basis is-${s.basis}` },
      s.basis === "forecast"
        ? el("b", { text: "From the forecast for these dates." })
        : s.basis === "normals"
          ? el("b", { text: `From what this place has been like on these dates over ${plural(s.years, "year", "years")}.` })
          : el("b", { text: "No weather could be fetched." }),
      " ",
      s.basis === "forecast"
        ? "Close enough to plan around."
        : s.basis === "normals"
          ? "Not a forecast — it says what to expect, never what a particular day will do."
          : "Laid out on the light and the shape of the plan alone.",
    ));

    if (s.reading) body.append(el("p", { class: "sched-reading", text: s.reading }));

    if (s.moved?.length) {
      const moved = el("ul", { class: "sched-moved" });
      for (const m of s.moved) moved.append(el("li", { text: m }));
      body.append(el("p", { class: "muted sched-moved-head", text: "What moved:" }), moved);
    }

    const list = el("div", { class: "sched-days" });
    for (const d of s.days) {
      const plan = t.itinerary.days.find((x) => x.day === d.planDay);
      const w = d.weather;
      const l = d.light;

      const head = el("div", { class: "sched-head" },
        el("b", { class: "sched-date", text: dayName(d.date) }),
        plan ? el("span", { class: "sched-theme", text: plan.theme }) : null,
        d.start ? el("span", { class: "sched-start", text: `from ${d.start}` }) : null,
      );

      const facts = el("div", { class: "sched-facts" });
      if (w && w.high !== null) {
        facts.append(el("span", { class: "sched-wx" },
          el("i", { class: `wx wx-${(w.summary || "").split(" ").pop()}` }),
          `${w.summary}, ${temp(w.low)}–${temp(w.high)}`,
          w.rainChance !== null && w.rainChance !== undefined
            ? el("span", { class: "muted", text: s.basis === "forecast" ? ` · ${w.rainChance}% rain` : ` · wet in ${w.rainChance}% of years` })
            : null,
          w.windKph ? el("span", { class: "muted", text: ` · wind ${Math.round(w.windKph)} km/h` }) : null,
        ));
      }
      if (l) {
        facts.append(el("span", { class: "sched-light", text:
          l.polar ? l.polar : `light ${l.firstLight}–${l.lastLight} · ${l.hours}h` }));
      }

      const row = el("div", { class: d.useBackup ? "sched-day is-backup" : "sched-day" }, head, facts);

      if (d.why) row.append(el("p", { class: "sched-why", text: d.why }));

      if (d.useBackup && plan?.backup) {
        row.append(el("p", { class: "sched-swap" },
          el("b", { text: "Backup instead: " }), plan.backup));
      }

      // Only the parts whose timing changed. A day that runs as written says
      // so by having nothing here.
      if (d.slots?.length && plan) {
        const slots = el("div", { class: "sched-slots" });
        for (const sl of d.slots) {
          const written = plan[sl.slot];
          slots.append(el("div", { class: "sched-slot" },
            el("span", { class: "sched-when", text: sl.at || SLOT_LABEL[sl.slot] }),
            el("span", {},
              written?.title ? el("b", { text: written.title }) : null,
              sl.note ? el("span", { class: "muted", text: ` — ${sl.note}` }) : null),
          ));
        }
        row.append(slots);
      }

      list.append(row);
    }
    body.append(list);

    if (s.watch) body.append(el("p", { class: "muted sched-watch" }, el("b", { text: "Worth re-checking: " }), s.watch));

    body.append(el("div", { class: "row", style: "margin-top:16px" },
      make,
      // Back to the calendar it was read from. A file rather than an
      // integration: nothing to connect, nothing of theirs sent anywhere.
      el("a", {
        class: "btn ghost", href: calendarHref(`/api/trips/${t.id}`),
        download: `${(t.destination || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.ics`,
        text: "Add to calendar",
      }),
      el("button", { class: "btn ghost small", text: "Clear it", onclick: async () => {
        await api(`/trips/${t.id}/schedule`, "DELETE");
        t.schedule = null;
        setOpenTrip({ ...openTrip, schedule: null });
        draw();
      } }),
    ));
  };

  draw();
  box.append(
    el("div", { class: "course-head" }, el("h3", { text: "On real dates" })),
    el("p", { class: "muted", style: "margin:8px 0 14px", text: "The plan, laid onto dates around the weather and daylight." }),
    body,
  );
  host.append(box);
}

// How the plan was thought through: the one thing it had to get right in view,
// and the rest - the tensions it settled, the generic trip it refused to write,
// and what a second reader changed - a click away. Plans from before the brief
// existed, and offline scaffolds, have none of it and show nothing.
export function briefReading(it) {
  const b = it.brief;
  const r = it.review;
  if (!b?.mustGetRight && !r) return null;
  const inner = el("div", { class: "brief-body" });
  if ((b?.tensions || []).length) {
    inner.append(el("h4", { text: "Where your brief pulled against itself" }),
      el("ul", { class: "plain" }, ...b.tensions.map((x) => el("li", { text: x }))));
  }
  if (b?.notThis) inner.append(el("h4", { text: "The generic version it didn't write" }), el("p", { text: b.notThis }));
  if (r) {
    const slot = { morning: "morning", afternoon: "afternoon", evening: "evening", meal: "meal" };
    inner.append(el("h4", { text: "Second read" }), el("p", { text: r.verdict || "Read against the brief." }));
    inner.append(r.fixes?.length
      ? el("ul", { class: "plain brief-fixes" }, ...r.fixes.map((f) => el("li", {},
        el("span", { class: "brief-where", text: `Day ${f.day}, ${slot[f.slot] || f.slot}` }),
        ` ${f.problem}`, f.was ? el("span", { class: "muted", text: ` Was \u201c${f.was}\u201d.` }) : "")))
      : el("p", { class: "muted", text: "Nothing rewritten: every block held up." }));
  }
  const fixed = r?.fixes?.length || 0;
  return el("details", { class: "brief" },
    el("summary", {},
      el("span", { class: "brief-label", text: "Has to get right" }),
      el("span", { class: "brief-must", text: b?.mustGetRight || "" }),
      el("span", { class: "brief-more", text: r ? (fixed ? `${plural(fixed, "block", "blocks")} rewritten on a second read` : "Held up on a second read") : "How it was read" })),
    inner);
}
