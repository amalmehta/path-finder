// A plan read while it is still being written.
//
// A plan takes minutes to write, and for all of them the screen had a clock
// and nothing else, though the answer was streaming in the whole time. The
// answer is JSON in the schema's order - the brief, the title, the headline,
// then the days one after another - so whatever has been finished can be read
// out of the text so far: each top-level string once its closing quote is
// there, and each day once its closing brace is.
//
// Only what is complete is taken. Half a sentence or half a day is never
// shown, so nothing on screen has to be taken back except by the second read,
// which the screen says may still change a block.

const SLOTS = ["morning", "afternoon", "evening"];
const clip = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Walk the text as JSON and report each top-level key's value as raw text,
 * once that value is complete, and each complete element of the `days` array.
 */
function scan(text) {
  const top = {};
  const days = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let key = null; // the top-level key whose value is being read
  let keyStart = -1; // where a top-level string that may be a key started
  let valueStart = -1; // where the current top-level value started
  let dayStart = -1; // where the current element of `days` started
  let lastString = null;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') {
        inString = false;
        if (depth === 1 && keyStart >= 0) {
          lastString = text.slice(keyStart, i + 1);
          keyStart = -1;
          if (valueStart >= 0 && key) { top[key] = text.slice(valueStart, i + 1); key = null; valueStart = -1; }
        }
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      if (depth === 1) keyStart = i;
      continue;
    }
    if (c === ":" && depth === 1 && lastString) {
      try { key = JSON.parse(lastString); } catch { key = null; }
      lastString = null;
      // The value starts at the next character that is not space.
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      valueStart = j;
      continue;
    }
    if (c === "{" || c === "[") {
      if (depth === 2 && key === "days" && c === "{") dayStart = i;
      depth++;
      continue;
    }
    if (c === "}" || c === "]") {
      depth--;
      if (depth === 2 && key === "days" && c === "}" && dayStart >= 0) {
        days.push(text.slice(dayStart, i + 1));
        dayStart = -1;
      }
      if (depth === 1 && key && valueStart >= 0) { top[key] = text.slice(valueStart, i + 1); key = null; valueStart = -1; }
      continue;
    }
    if (c === "," && depth === 1) {
      // A number or a literal ends at the comma after it.
      if (key && valueStart >= 0) top[key] = text.slice(valueStart, i).trim();
      key = null;
      valueStart = -1;
      lastString = null;
    }
  }
  return { top, days };
}

const parse = (raw) => { try { return JSON.parse(raw); } catch { return undefined; } };

/**
 * What can be shown of a plan from the text written so far, or null if
 * nothing yet. Short on purpose: the screen shows a day's shape, not the day.
 */
export function partialPlan(text) {
  if (!text || typeof text !== "string") return null;
  const { top, days: rawDays } = scan(text);
  const str = (k, max) => { const v = parse(top[k]); return typeof v === "string" ? clip(v, max) : ""; };
  const days = [];
  for (const raw of rawDays) {
    const d = parse(raw);
    if (!d || typeof d !== "object") continue;
    days.push({
      day: Number.isInteger(d.day) ? d.day : days.length + 1,
      theme: clip(d.theme, 80),
      slots: SLOTS.map((s) => clip(d[s]?.title, 80)).filter(Boolean),
    });
  }
  const tripLength = parse(top.tripLength);
  const out = {
    mustGetRight: str("briefMustGetRight", 300),
    title: str("title", 120),
    headline: str("headline", 240),
    tripLength: Number.isInteger(tripLength) && tripLength > 0 ? tripLength : null,
    days,
  };
  return out.mustGetRight || out.title || out.headline || days.length ? out : null;
}
