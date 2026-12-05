// Tidying what it remembers, asked for from the profile or done on its own
// once the list has grown well past what a prompt takes.
import { load, save } from "./store.js";
import { structured, hasKey, keyUsable } from "./claude.js";
import { TIDY_SCHEMA } from "./schemas.js";
import * as P from "./prompts.js";
import { foldLearnings, offlineTidy, landTidy, wantsAutoTidy } from "./learnings.js";
import { outsideCall } from "./context.js";
import { learningKey, pending, sendLater } from "./later.js";

/** What a tidy asks, for a live call or a batch. */
const tidyAsk = (shown) => ({
  what: "tidy",
  effort: "medium",
  system: P.TIDY_SYSTEM,
  user: P.tidyPrompt(shown),
  schema: TIDY_SCHEMA,
  maxTokens: 12000,
});

/**
 * One tidy: merge repeats, drop what a newer line contradicts, keep the list
 * before for one undo. Returns what it did, or null when the list changed
 * underneath it and nothing was applied.
 */
export async function tidyNow({ auto = false, offline = false } = {}) {
  const s = load();
  const shown = [...(s.cache.learnings || [])];
  const free = offline || !hasKey();
  const answer = free ? offlineTidy(shown) : await structured(tidyAsk(shown));
  const out = foldLearnings(shown, answer);
  const at = new Date().toISOString();
  if (out.after < out.before) {
    const landed = landTidy(shown, s.cache.learnings || [], out.learnings);
    if (!landed) return null;
    s.cache.learningsBefore = { learnings: s.cache.learnings, at };
    s.cache.learnings = landed;
  }
  // Recorded either way, so a tidy that found nothing to merge is not asked
  // again after every plan.
  s.cache.lastTidy = { at, auto, offline: free, before: out.before, after: out.after, dropped: out.dropped.length };
  save();
  return out;
}

/**
 * Tidy if the list wants it: after a plan has added its learnings, and on its
 * own a few minutes after the app starts, so a long list is not left waiting
 * for the next plan - 86 lines sat untidied because none came. Sent as a
 * batch at half price and landed when it is back (server/later.js); run live
 * only where no batch could be made. Not waited for, and a failure only means
 * the list stays as it was until next time. Needs a key that works.
 */
export function tidyIfDue() {
  const s = load();
  // With no key that works, the free pass: lines said word for word twice
  // are merged, which needs no model and costs nothing. 86 lines sat as they
  // were while the key was turned away.
  if (!keyUsable()) {
    if (!wantsAutoTidy(s.cache, { offline: true }) || tidying) return null;
    tidying = tidyNow({ auto: true, offline: true })
      .catch((err) => { console.warn(`[tidy] free pass: ${err.message}`); return null; })
      .finally(() => { tidying = null; });
    return tidying;
  }
  if (!wantsAutoTidy(s.cache) || tidying || pending(s, "tidy").length) return null;
  // Outside the plan's own call: the plan's job is finished by the time this
  // answers, and stopping it must not stop a tidy it did not wait for.
  tidying = outsideCall(async () => {
    const shown = [...(s.cache.learnings || [])];
    const later = await sendLater("tidy", tidyAsk(shown), { shown: shown.map(learningKey) });
    return later ? { sent: true } : tidyNow({ auto: true });
  })
    .catch((err) => { console.warn(`[tidy] on its own: ${err.message}`); return null; })
    .finally(() => { tidying = null; });
  return tidying;
}
let tidying = null;
