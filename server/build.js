// Which build this is, and what changed in it.
//
// The Mac app in ~/Applications fell two merges behind main and nothing said
// so: three rounds of features shipped and none was ever seen. A packaged
// build carries build.json, written by scripts/package-mac.mjs with the
// commit, when it was built and the spec's recent change entries; run from a
// checkout, the same is read from git and path-finder.md.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The change entries in the spec, newest last as written, each as
 * { kind, title, date, lines }: "CHANGED — title (requested 2026-11-30, …):"
 * and the bullets under it, said for a reader rather than a developer -
 * file names and code taken out, the first sentence of each kept.
 */
export function readNews(spec) {
  const out = [];
  const lines = String(spec || "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /^(CHANGED|ADDED|FIXED|CUT|REFINED|RENAMED) — (.+?) \((?:requested|found|reported) (\d{4}-\d{2}-\d{2})[^)]*\):?\s*$/.exec(lines[i]);
    if (!m) continue;
    const entry = { kind: m[1].toLowerCase(), title: m[2], date: m[3], lines: [] };
    let bullet = null;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (/^[A-Z][A-Z ]{2,}(?: —|:)/.test(l)) break; // the next entry, or NOT DONE:
      if (/^- /.test(l)) { bullet = l.slice(2); entry.lines.push(bullet); continue; }
      if (bullet !== null && /^\s{2,}\S/.test(l)) { entry.lines[entry.lines.length - 1] += ` ${l.trim()}`; continue; }
      if (!l.trim()) bullet = null;
    }
    entry.lines = entry.lines.map(plainly).filter(Boolean).slice(0, 12);
    out.push(entry);
  }
  return out;
}

/** A bullet's first sentence, without file names, routes or code. */
function plainly(text) {
  const t = String(text)
    .replace(/\s*\((?:[^()]*`[^()]*)\)/g, "") // "(`server/x.js`)" asides
    // A file, a route or code goes; a branch name or a word in backticks stays as words.
    .replace(/`[^`]*`/g, (m) => (/\.[a-z]{1,4}\b|\(|^`(GET|POST|DELETE)\b|^`\/|^`[A-Z_]+`$/.test(m) ? "" : m.slice(1, -1)))
    .replace(/\s{2,}/g, " ")
    .trim();
  const first = (/^(.+?[.!?])(\s|$)/.exec(t)?.[1] || t)
    .replace(/\s*\([^()]*\)/g, "") // asides in brackets are detail a reader skips
    .replace(/\s+([,.;:])(?=\s|$)/g, "$1");
  // A long line is cut at its first clause: what changed, not how.
  if (first.length <= 140) return first.replace(/:$/, ".");
  const cut = /^(.{40,}?);\s/.exec(first)?.[1];
  const short = cut && cut.length <= 180 ? `${cut}.` : `${first.slice(0, 137).replace(/\s+\S*$/, "").replace(/[,;:]$/, "")}…`;
  return short;
}

// Lines about how the app is made, not what it does for you: the build,
// tests, branches, pull requests, prompts, the store's insides.
const BEHIND_THE_SCENES = /\bnpm\b|\bspec\b|\bspec's\b|#\d+|\bamal\/|\be2e\b|\btests?\b|\btypecheck|\bprompt|\bwarm-up\b|\bthe store\b|\bin the store\b|\bstore's\b|\bbranch\b|\bmerge|\bCI\b/i;
// What only works once Anthropic answers: written, checked or asked by the model.
const NEEDS_KEY = /\bClaude\b|\bthe model\b|\bresearch|\bfact checks?\b|\bchecked against the web\b|\banswered\b|\blearnings?\b|\bbatch|\bhalf price\b|\btid(?:y|ying)\b|\bwritten from\b|\bone question across\b/i;

/**
 * The news as someone using the app reads it: by date, not by the round it was
 * asked for in ("ten added, five improved" is how it was ordered, not what it
 * is), without the lines about how it is built, each marked when it needs a
 * key that works. At most `most` lines in all, newest first; `more` says how
 * many were left out.
 *
 * @param {{ date: string, lines: string[] }[]} entries newest first
 */
export function forReader(entries, { most = 8 } = {}) {
  const out = [];
  let left = most, more = 0;
  for (const e of entries || []) {
    const lines = (e.lines || [])
      // A line starting in lower case is the tail of one cut short, not a change.
      .filter((l) => /^[A-Z"“'‘⌥⌘]/.test(String(l)))
      .map((l) => String(l).replace(/^Fixed:\s*/i, "").replace(/^From [^,:]+(?:,[^:]*)?:\s*/, (m) => (/\bamal\/|branch|merge/i.test(m) ? "" : m)))
      .map((l) => l.replace(/^./, (c) => c.toUpperCase()))
      .filter((l) => l && !BEHIND_THE_SCENES.test(l));
    const shown = lines.slice(0, Math.max(0, left));
    more += lines.length - shown.length;
    left -= shown.length;
    if (shown.length) out.push({ date: e.date, lines: shown.map((text) => ({ text, needsKey: NEEDS_KEY.test(text) })) });
  }
  return { news: out, more };
}

let cached = null;

/** { commit, builtAt, from: "package" | "checkout" | null, news } */
export function buildInfo() {
  if (cached) return cached;
  const packaged = path.join(root, "build.json");
  try {
    if (fs.existsSync(packaged)) return (cached = { ...JSON.parse(fs.readFileSync(packaged, "utf8")), from: "package" });
  } catch { /* fall through to the checkout */ }
  let commit = null, builtAt = null;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    builtAt = execFileSync("git", ["log", "-1", "--format=%cI"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { /* not a checkout */ }
  let news = [];
  try { news = readNews(fs.readFileSync(path.join(root, "path-finder.md"), "utf8")).slice(-8); } catch {}
  return (cached = { commit, builtAt, from: commit ? "checkout" : null, news });
}

/** What the app has changed since a given day: entries dated after it, newest first. */
export function newsSince(day, news = buildInfo().news) {
  return (news || []).filter((e) => !day || e.date > day).reverse();
}
