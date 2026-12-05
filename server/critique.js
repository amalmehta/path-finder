// The second read of a finished plan. The plan is written against its own
// brief; this reads it back against that brief and the traveller's words, and
// swaps out the blocks that fail - generic, off-brief, unworkable - leaving
// everything else word for word. Kept apart from the route so what it does to
// a plan can be tested without a model.

const SLOTS = new Set(["morning", "afternoon", "evening", "meal"]);
export const MAX_FIXES = 4;

/**
 * The plan's brief comes back as three flat fields (see schemas.js); this
 * folds them into one object and takes them off the top level.
 */
export function foldBrief(plan) {
  const { briefMustGetRight, briefTensions, briefNotThis } = plan;
  delete plan.briefMustGetRight;
  delete plan.briefTensions;
  delete plan.briefNotThis;
  if (briefMustGetRight == null && briefNotThis == null) return plan;
  plan.brief = {
    mustGetRight: line(briefMustGetRight, 300),
    tensions: (Array.isArray(briefTensions) ? briefTensions : []).map((x) => line(x, 300)).filter(Boolean).slice(0, 3),
    notThis: line(briefNotThis, 300),
  };
  return plan;
}

const line = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * Applies a critique to a plan in place and returns what it changed, which is
 * stored on the plan so the screen can say what the second read did.
 * A fix naming a day or slot the plan doesn't have, or with no new block, is
 * dropped rather than trusted; so is a second fix to the same block.
 */
export function applyCritique(plan, out) {
  const done = new Set();
  const fixes = [];
  for (const f of out?.fixes || []) {
    if (fixes.length >= MAX_FIXES) break;
    const day = (plan.days || []).find((d) => d.day === f?.day);
    const key = `${f?.day}:${f?.slot}`;
    if (!day || !SLOTS.has(f?.slot) || done.has(key)) continue;
    const title = line(f.block?.title, 120);
    const detail = line(f.block?.detail, 1200);
    if (!title || !detail) continue;
    const was = day[f.slot]?.title || "";
    day[f.slot] = { title, detail };
    done.add(key);
    fixes.push({ day: f.day, slot: f.slot, problem: line(f.problem, 160), was });
  }
  return { verdict: line(out?.verdict, 300), fixes, at: new Date().toISOString() };
}

/** A day rewritten by hand afterwards is no longer what the second read changed. */
export function forgetDay(review, day) {
  if (!review?.fixes) return review;
  return { ...review, fixes: review.fixes.filter((f) => f.day !== day) };
}
