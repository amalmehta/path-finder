// What this has cost, kept honestly.
//
// The app makes calls that take five minutes and cost real money, and it has
// never said so anywhere. "Anyone can use it" includes knowing what using it
// costs before the bill arrives, so every call records what it spent and the
// app can show a running total.
//
// Prices are per million tokens and are a copy of a published list, which
// means they go stale. So the stored record is tokens - the thing actually
// measured - and money is worked out from them on the way out, where a wrong
// price is a wrong label rather than a wrong number in the file.

export const PRICES = {
  // Dollars per million tokens: input, output, a cache read (instead of a fresh
  // input token) and a cache write (five-minute, 1.25x input). From Anthropic's
  // published list, October 2026. Opus 5 was entered here at three times its
  // price, so every total before this change read about three times too high.
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-haiku-4-5": { in: 1, out: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

const MILLION = 1_000_000;

/** Kept in step with server/claude.js, which marks batched calls with it. */
export const BATCH_MARK = "+batch";

/** The four counts a response reports, defaulted so a partial one still adds up. */
export function tokensOf(usage = {}) {
  return {
    in: Number(usage.input_tokens) || 0,
    out: Number(usage.output_tokens) || 0,
    cacheRead: Number(usage.cache_read_input_tokens) || 0,
    cacheWrite: Number(usage.cache_creation_input_tokens) || 0,
  };
}

/**
 * What a call cost, in dollars, or null for a model with no published price.
 *
 * Null rather than zero: a model this build has never heard of costs
 * something, and showing $0.00 for it would be a lie rather than a gap.
 */
export function costOf(model, tokens) {
  // A call sent through the Message Batches API is billed at half.
  const batched = String(model).endsWith(BATCH_MARK);
  const price = PRICES[batched ? model.slice(0, -BATCH_MARK.length) : model];
  if (!price) return null;
  return (batched ? 0.5 : 1) * (
    (tokens.in * price.in +
      tokens.out * price.out +
      tokens.cacheRead * price.cacheRead +
      tokens.cacheWrite * price.cacheWrite) /
    MILLION
  );
}

/**
 * Fold one call into a running record.
 *
 * Kept per day and per kind of call, which is what makes the total
 * answerable: "most of this was itineraries" is useful, a single number is
 * only alarming.
 */
// Every call before calls were split across models went to this one, so a
// record from then is priced as it.
const LEGACY_MODEL = "claude-opus-5";

export function record(spend, { what, model, usage, at = new Date() }) {
  const tokens = tokensOf(usage);
  const day = at.toISOString().slice(0, 10);
  const legacy = spend && !spend.byModel;
  const next = {
    calls: (spend?.calls || 0) + 1,
    tokens: addTokens(spend?.tokens, tokens),
    byDay: { ...(spend?.byDay || {}) },
    byKind: { ...(spend?.byKind || {}) },
    models: { ...(spend?.models || {}) },
    // Tokens by model, overall and per kind and day: one record now holds
    // calls to three models at three prices, so tokens alone can't be priced.
    byModel: { ...(spend?.byModel || (legacy ? { [LEGACY_MODEL]: spend.tokens } : {})) },
    kindModels: { ...(spend?.kindModels || {}) },
    dayModels: { ...(spend?.dayModels || {}) },
    since: spend?.since || day,
    at: at.toISOString(),
  };
  next.byDay[day] = addTokens(next.byDay[day], tokens);
  next.byKind[what] = addTokens(next.byKind[what], tokens);
  next.models[model] = (next.models[model] || 0) + 1;
  next.byModel[model] = addTokens(next.byModel[model], tokens);
  next.kindModels[what] = { ...(next.kindModels[what] || {}), [model]: addTokens(next.kindModels[what]?.[model], tokens) };
  next.dayModels[day] = { ...(next.dayModels[day] || {}), [model]: addTokens(next.dayModels[day]?.[model], tokens) };

  // A year of days is plenty to draw and plenty to total.
  const days = Object.keys(next.byDay).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 365))) {
    delete next.byDay[d];
    delete next.dayModels[d];
  }

  return next;
}

/** Dollars for tokens split by model; null if any model in it has no price. */
function priceSplit(split) {
  let usd = 0;
  for (const [model, t] of Object.entries(split || {})) {
    const c = costOf(model, t);
    if (c === null) return null;
    usd += c;
  }
  return usd;
}

const addTokens = (a, b) => ({
  in: (a?.in || 0) + b.in,
  out: (a?.out || 0) + b.out,
  cacheRead: (a?.cacheRead || 0) + b.cacheRead,
  cacheWrite: (a?.cacheWrite || 0) + b.cacheWrite,
});

/**
 * The record, with money worked out, ready to show. Each part is priced by
 * the models its tokens went to; a part recorded before calls were split by
 * model is priced as the one model there was then.
 */
export function readSpend(spend, model) {
  if (!spend?.calls) return null;

  const split = (t, models) => models || { [LEGACY_MODEL]: t };
  const priced = (t, models) => ({ ...t, usd: priceSplit(split(t, models)) });
  const byKind = Object.entries(spend.byKind || {})
    .map(([what, t]) => ({ what, ...priced(t, spend.kindModels?.[what]) }))
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
  const total = priced(spend.tokens, spend.byModel);

  return {
    calls: spend.calls,
    since: spend.since,
    at: spend.at,
    total,
    byKind,
    byDay: Object.entries(spend.byDay || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, t]) => ({ day, ...priced(t, spend.dayModels?.[day]) })),
    // Said plainly, because a price list in a source file goes stale and the
    // reader deserves to know the number is an estimate.
    priced: total.usd !== null,
    // What sending unasked work as batches saved: the same calls at full
    // price, less what they cost.
    batched: batchedSaving(spend.byModel),
    model,
  };
}

/** Calls sent as batches: how many tokens' worth, and the dollars saved by it. */
export function batchedSaving(byModel) {
  let saved = 0;
  let any = false;
  for (const [model, t] of Object.entries(byModel || {})) {
    if (!model.endsWith(BATCH_MARK)) continue;
    const half = costOf(model, t);
    if (half === null) continue;
    any = true;
    saved += half; // full price is twice the half paid
  }
  return any ? { usd: saved } : null;
}

/**
 * What this calendar month has cost so far, in dollars, from the per-day
 * record. Days whose model has no price count as nothing, which is why the
 * limit is said to be on the estimate rather than the bill.
 * @param {any} spend the store's record
 * @param {string} month YYYY-MM
 */
export function monthSpend(spend, month) {
  const read = readSpend(spend, null);
  if (!read) return 0;
  return read.byDay.filter((d) => d.day.startsWith(month)).reduce((sum, d) => sum + (d.usd ?? 0), 0);
}

/**
 * Whether another call may go out under a monthly limit, and if not, why.
 * Null when there is no limit or it hasn't been reached. Matters more since
 * work runs unasked - facts checked again, learnings tidied - with no one
 * there to decide whether it is worth it this month.
 * @param {any} spend
 * @param {number|null|undefined} limit dollars a month
 * @param {string} today YYYY-MM-DD
 */
export function overLimit(spend, limit, today) {
  if (!limit || !(limit > 0)) return null;
  const month = today.slice(0, 7);
  const used = monthSpend(spend, month);
  if (used < limit) return null;
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(m === 12 ? y + 1 : y, m % 12, 1)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return { used, limit, says: `This month's limit of $${limit.toFixed(2)} is reached ($${used.toFixed(2)} so far). Nothing more is sent to the model until ${next}, or until you raise it in Settings, under What this has cost.` };
}
