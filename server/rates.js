// The day's reference exchange rates, so plans costed in different currencies
// can be set side by side in one.
//
// From the European Central Bank's daily reference rates: free, no key, no
// account, published each working day against the euro. Kept in the store
// and asked for again once a day; with no connection the last ones are used,
// and with none ever fetched the costs are shown as each plan wrote them.
import { load, save } from "./store.js";

const URL_ECB = process.env.RATES_URL || "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const FRESH_FOR = 20 * 60 * 60_000;

/** The rates out of the ECB's file: { base: "EUR", date, rates: { USD: 1.08, … } }, or null. */
export function parseEcb(xml) {
  const text = String(xml || "");
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(text)?.[1] || null;
  const rates = {};
  for (const m of text.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const r = Number(m[2]);
    if (r > 0) rates[m[1]] = r;
  }
  return date && Object.keys(rates).length ? { base: "EUR", date, rates } : null;
}

/** The rates, fetched if the kept ones are a day old. Never throws. */
export async function currentRates({ now = Date.now() } = {}) {
  const s = load();
  const kept = s.rates;
  if (kept?.at && now - Date.parse(kept.at) < FRESH_FOR) return kept;
  try {
    const res = await fetch(URL_ECB, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = parseEcb(await res.text());
    if (!got) throw new Error("no rates in the answer");
    const fresh = { ...got, at: new Date(now).toISOString() };
    load().rates = fresh;
    save();
    return fresh;
  } catch (err) {
    console.warn(`[rates] ${err.message}${kept ? "; using the ones from " + kept.date : ""}`);
    return kept || null;
  }
}
