// Planned days, laid onto real dates.
//
// The model chooses the order and says why; it does not get to invent a
// date, use a planned day twice, or drop one on the floor. Kept apart from
// the route so the rules can be pinned without a model or a server.

const SLOTS = new Set(["morning", "afternoon", "evening", "meal"]);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const clean = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const clock = (v) => (CLOCK.test(clean(v)) ? clean(v) : "");

/**
 * A Map of date -> { planDay, why, start, useBackup, slots }, one entry per
 * date in `dates`, from the model's `rows` checked against the plan.
 */
export function placeDays({ dates, planDays, rows }) {
  const byDate = new Map(dates.map((d) => [d, null]));
  const used = new Set();

  for (const row of rows || []) {
    const date = clean(row.date, 10);
    if (!byDate.has(date) || byDate.get(date)) continue;
    const n = Number(row.planDay);
    const day = planDays.find((d) => d.day === n);
    if (!day || used.has(n)) continue;
    used.add(n);
    byDate.set(date, {
      planDay: n,
      why: clean(row.why, 300),
      start: clock(row.start),
      useBackup: Boolean(row.useBackup) && Boolean(day.backup),
      slots: (row.slots || [])
        // One of each: a second "morning" would be a second event with the
        // same calendar id, and one would silently replace the other.
        .filter((sl, i, all) => SLOTS.has(sl.slot) && all.findIndex((o) => o.slot === sl.slot) === i)
        .slice(0, 4)
        .map((sl) => ({ slot: sl.slot, at: clock(sl.at), note: clean(sl.note, 240) })),
    });
  }

  // Anything it failed to place keeps its original order on the dates left,
  // so a slip costs a reason rather than a day.
  const spare = dates.filter((d) => !byDate.get(d));
  for (const day of planDays) {
    if (used.has(day.day) || !spare.length) continue;
    byDate.set(spare.shift(), { planDay: day.day, why: "", start: "", useBackup: false, slots: [] });
    used.add(day.day);
  }
  return byDate;
}
