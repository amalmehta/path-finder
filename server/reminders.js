// Telling you a booking is due, rather than waiting for you to go and look.
//
// A deadline only ever appeared inside the plan it belonged to, so one could
// pass with nothing said: the campsites on a trip with a date went fifty-one
// days overdue that way. This works out what is due across every trip, and
// which of it has not been mentioned yet.
//
// Each line is mentioned once at each stage it reaches, not once a day: being
// told the same thing every morning is how a reminder gets switched off.
//
// Plain functions of their arguments, so it can be tested without a store.

// Nearest last. Thirty days is where the booking list starts to call one soon.
const STAGES = ["month", "week", "today", "late"];

/** How close a deadline is, or null when it is too far off to mention. */
export function stageFor(days) {
  if (days < 0) return "late";
  if (days === 0) return "today";
  if (days <= 7) return "week";
  return days <= 30 ? "month" : null;
}

const daysUntil = (date, today) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/**
 * Everything due, grouped by trip, the most pressing trip first.
 * A trip that has already left is skipped: its deadlines can't be met or missed now.
 * @param {{ id: string, title: string, departure: string|null, bookings: any[] }[]} trips
 * @param {string} today YYYY-MM-DD
 */
export function bookingsDue(trips, today) {
  const due = [];
  for (const trip of trips) {
    if (!trip.departure || trip.departure < today) continue;
    const items = trip.bookings
      .filter((b) => !b.bookedAt && b.deadline)
      .map((b) => {
        const days = daysUntil(b.deadline, today);
        return { key: b.key, item: b.item, kind: b.kind, deadline: b.deadline, days, stage: stageFor(days) };
      })
      .filter((b) => b.stage)
      .sort((a, b) => a.days - b.days);
    if (items.length) due.push({ tripId: trip.id, title: trip.title, items });
  }
  return due.sort((a, b) => a.items[0].days - b.items[0].days);
}

const niceDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const short = (text, max = 80) => {
  const s = String(text || "").trim();
  return s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "")}…`;
};

function whenItIs({ stage, deadline, days }) {
  if (stage === "late") return `was due ${niceDate(deadline)}`;
  if (stage === "today") return "due today";
  return `due by ${niceDate(deadline)}, in ${days} day${days === 1 ? "" : "s"}`;
}

/** What a notification says about a trip's lines. Only a shut window or a permit makes a sound. */
export function noticeFor(tripId, title, items) {
  const [first, ...rest] = items;
  return {
    tripId,
    title,
    body: `${short(first.item)}: ${whenItIs(first)}${rest.length ? `, plus ${rest.length} more` : ""}`,
    urgent: items.some((b) => b.stage === "late" || b.stage === "today" || b.kind === "permit"),
  };
}

/**
 * What to say now, and the record of what has been said once it is.
 *
 * The record keeps the deadline each stage was reached for, so moving the
 * departure starts that line again instead of leaving it marked as already told.
 * A few trips at a time: the rest are still unsaid at the next look.
 * @param {ReturnType<typeof bookingsDue>} due
 * @param {Record<string, Record<string, { deadline: string, stage: string }>>} told
 * @param {string[]} liveIds trips still around, so a deleted one's record goes with it
 */
export function toTell(due, told, liveIds, limit = 4) {
  const next = Object.fromEntries(liveIds.filter((id) => told[id]).map((id) => [id, { ...told[id] }]));
  const notices = [];
  for (const { tripId, title, items } of due) {
    if (notices.length >= limit) break;
    const fresh = items.filter((b) => {
      const said = told[tripId]?.[b.key];
      return !said || said.deadline !== b.deadline || STAGES.indexOf(b.stage) > STAGES.indexOf(said.stage);
    });
    if (!fresh.length) continue;
    notices.push(noticeFor(tripId, title, fresh));
    next[tripId] = next[tripId] || {};
    for (const b of fresh) next[tripId][b.key] = { deadline: b.deadline, stage: b.stage };
  }
  return { notices, told: next };
}

/**
 * The count on the Dock icon and the trips behind it: lines overdue, due
 * today or due within the week. A month off is in Book soon but not on the
 * icon, which should only light up for something that wants doing now.
 */
export function dockDue(due) {
  const near = (b) => b.stage === "late" || b.stage === "today" || b.stage === "week";
  const trips = (due || [])
    .map((t) => ({ tripId: t.tripId, title: t.title, count: t.items.filter(near).length, late: t.items.some((b) => b.stage === "late") }))
    .filter((t) => t.count);
  return { count: trips.reduce((n, t) => n + t.count, 0), trips };
}

/**
 * The week's note, said on a Monday: what to book this week, the offered
 * dates that need choosing soon, and how many plans nothing has happened to.
 * Null when there is nothing worth a notification.
 *
 * @param {{ due: any[], untouched: number, leaving: { title: string, days: number }[] }} what
 */
export function weekNote({ due, untouched, leaving }) {
  const lines = [];
  for (const l of leaving || []) lines.push(`${l.title} leaves in ${l.days} day${l.days === 1 ? "" : "s"}.`);
  const items = (due || []).flatMap((t) => t.items.map((b) => ({ ...b, title: t.title, tripId: t.tripId })));
  const now = items.filter((b) => b.stage === "late" || b.stage === "today" || b.stage === "week");
  const choose = items.filter((b) => b.kind === "date" && b.stage === "month");
  if (now.length) lines.push(`To book this week: ${now.slice(0, 3).map((b) => short(b.item, 50)).join("; ")}${now.length > 3 ? ` and ${now.length - 3} more` : ""}.`);
  if (choose.length) lines.push(`${choose.length === 1 ? `${choose[0].title} needs` : `${choose.length} plans need`} a date chosen within the month.`);
  if (untouched) lines.push(`${untouched === 1 ? "One plan hasn't" : `${untouched} plans haven't`} been looked at in two months.`);
  if (!lines.length) return null;
  const first = (leaving || [])[0]?.title ? null : now[0]?.tripId || choose[0]?.tripId || null;
  return { title: "This week", body: lines.join(" "), tripId: first };
}
