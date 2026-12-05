// Tidying what it remembers about you.
//
// Every plan adds a few learnings and nothing ever merged them: 86 after
// eleven plans, many saying the same thing about cold light or slow mornings
// in different words, a few contradicting each other as tastes moved. Only 25
// go into a prompt, so repeats crowd out the rest. A tidy asks the model to
// merge them, and this module decides what of its answer to take.
//
// The rules that make it safe to run without reading every line:
// - a learning you marked "always use" is never touched;
// - nothing disappears silently: a learning is either kept as it was, folded
//   into a merged one that names it, or dropped with a reason that is shown;
// - the old list is kept, so the whole tidy can be undone.

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The learnings after a tidy, from the model's answer.
 *
 * `out.learnings[].from` and `out.dropped[].n` are 1-based positions in the
 * list the model was shown. Positions that are out of range, already used,
 * or belong to a kept-on-purpose learning are ignored.
 */
export function foldLearnings(learnings = [], out = {}) {
  const n = learnings.length;
  const used = new Set();
  const usable = (i) => Number.isInteger(i) && i >= 1 && i <= n && !used.has(i) && !learnings[i - 1].pinned;

  const merged = [];
  for (const item of out?.learnings || []) {
    const text = clean(item?.text, 400);
    const from = [...new Set(item?.from || [])].filter(usable);
    if (!text || !from.length) continue;
    for (const i of from) used.add(i);
    const sources = from.map((i) => learnings[i - 1]);
    const places = [...new Set(sources.map((l) => l.source).filter(Boolean))];
    merged.push({
      text,
      source: places.length > 2 ? `${places.slice(0, 2).join(", ")} and ${places.length - 2} more` : places.join(", "),
      at: sources.map((l) => l.at || "").sort().at(-1) || new Date().toISOString(),
      mergedFrom: from.length,
    });
  }

  const dropped = [];
  for (const d of out?.dropped || []) {
    if (!usable(d?.n)) continue;
    used.add(d.n);
    dropped.push({ ...learnings[d.n - 1], why: clean(d.why, 200) || "No longer true." });
  }

  // Everything the answer did not account for stays exactly as it was.
  const kept = learnings.filter((_, i) => !used.has(i + 1));
  const next = [...kept, ...merged].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
  const tidied = merged.filter((m) => m.mergedFrom > 1).length;
  return { learnings: next, merged: tidied, dropped, before: n, after: next.length };
}

/** Exact repeats only, for when there is no model to ask: same words, any case and spacing. */
export function offlineTidy(learnings = []) {
  const seen = new Map();
  const groups = [];
  learnings.forEach((l, i) => {
    if (l.pinned) return;
    const key = clean(l.text, 400).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
    if (seen.has(key)) groups[seen.get(key)].from.push(i + 1);
    else { seen.set(key, groups.length); groups.push({ text: l.text, from: [i + 1] }); }
  });
  return { learnings: groups.filter((g) => g.from.length > 1), dropped: [] };
}

/**
 * When to tidy without being asked: once well over the number that go into a
 * prompt, so a good share of what it remembers is being left out, and not
 * again until enough new lines have come in to be worth another pass.
 *
 * 86 were remembered against 25 in use, and the only tidy there was waited
 * for a button on the profile that nothing pointed to.
 */
export const AUTO_TIDY_OVER = 40;
export const AUTO_TIDY_AGAIN_AFTER = 10;

export function wantsAutoTidy(cache, { offline = false } = {}) {
  const n = (cache?.learnings || []).length;
  if (n <= AUTO_TIDY_OVER) return false;
  const last = cache?.lastTidy;
  if (!last) return true;
  // A free pass for exact repeats is not the model's reading: it does not
  // stand in for one once a key works again.
  if (!offline && last.offline) return true;
  return n >= (last.after || 0) + AUTO_TIDY_AGAIN_AFTER;
}

/**
 * A tidy's result put onto the list as it is now, which may have moved on
 * while the model was reading: lines learned since are kept on the end. If a
 * line it was shown has since been forgotten or replaced, the tidy is out of
 * date and is not applied - better one more pass later than a forgotten line
 * coming back.
 */
export function landTidy(shown, now, tidied) {
  const still = new Set(now);
  if (!shown.every((l) => still.has(l))) return null;
  const seen = new Set(shown);
  return [...tidied, ...now.filter((l) => !seen.has(l))];
}
