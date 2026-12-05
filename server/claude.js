// Thin wrapper over the Anthropic SDK. Every call in this app is a structured
// one: a system prompt, a user prompt, and a JSON schema the response must
// satisfy, so callers get an object rather than prose to regex.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic, {
  APIError,
  APIConnectionError,
  AuthenticationError,
  RateLimitError,
  NotFoundError,
  APIUserAbortError,
} from "@anthropic-ai/sdk";
import { load, save } from "./store.js";
import { createHash } from "node:crypto";
import { currentCall } from "./context.js";
import * as keychain from "./keychain.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// The main model: everything that plans, judges or writes for the person.
export const MODEL = "claude-opus-5-5";

/**
 * Not every call needs the main model. A place's coordinates, or what you'd do
 * on a card that already says what the place is, is a lookup; an interview
 * round or an event's dates are a short, light read. Each tier is the current
 * model of its size, with a timeout sized to the work - the itinerary took 4.6
 * minutes when measured, a lookup should take seconds.
 */
export const TIERS = {
  main: { model: MODEL, timeout: 10 * 60_000 },
  light: { model: "claude-sonnet-5-5", timeout: 3 * 60_000 },
  lookup: { model: "claude-haiku-5-5", timeout: 60_000 },
};
const TIER_OF = {
  research: "main", // web search needs a model that runs it with dynamic filtering
  locate: "lookup",
  activities: "lookup",
  interview: "light",
  critique: "light", // reads a finished plan and rewrites a few blocks; not the deliberation the plan needed
  tidy: "light", // merging repeated notes is careful reading, not planning
  event: "light",
  confirmation: "light", // matching a pasted receipt to a list is a careful read, not a plan
  across: "light", // answering from the plans' own summaries
};
/** Which tier a kind of call runs on. Anything not listed is main. */
export const tierFor = (what) => TIERS[TIER_OF[what]] || TIERS.main;
// Server-side refusal fallbacks exist for Opus and Sonnet, not Haiku.
const HAS_FALLBACKS = new Set([TIERS.main.model, TIERS.light.model]);

// Server-side refusal fallbacks: if a policy classifier declines, the API
// re-runs the same request on a fallback model inside the same call. Flipped
// off permanently if the account or endpoint rejects the beta.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
let useFallbacks = true;

function readDotEnv() {
  const envPath = path.join(here, "..", ".env");
  if (!fs.existsSync(envPath)) return null;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "") || null;
  }
  return null;
}

// Precedence: the Keychain > a key saved in the app > environment > .env file.
//
// The Keychain goes first because that is where a key saved through this app
// now lives. The plain-text field stays behind it rather than being removed:
// it is where keys saved by older builds still are, it is the only place a
// key can live on Linux, and losing somebody's key to an upgrade would be a
// poor way to improve their security.
export function resolveKey() {
  return keychain.read() || load().settings.apiKey || process.env.ANTHROPIC_API_KEY || readDotEnv() || null;
}

/** Where the key actually came from, for the screen to say. */
export function keyPlace() {
  if (keychain.read()) return "keychain";
  if (load().settings.apiKey) return "store";
  if (process.env.ANTHROPIC_API_KEY) return "environment";
  if (readDotEnv()) return "dotenv";
  return null;
}

export function hasKey() {
  return Boolean(resolveKey());
}

/**
 * Whether the key in use was taken the last time it was tried.
 *
 * A key was saved with no check and a rejected one was only found when a
 * plan failed, after the person had asked for it: the live check stopped on
 * a 401 that the screen had never mentioned. Now the key is tried when it is
 * saved and when the app starts - looking up the main model, which costs
 * nothing - and any call it fails marks it too. Kept against the key itself,
 * so saving a new one starts again from "unchecked".
 */
let keyHealth = { key: null, state: "unchecked", at: null };

/** "none", "unchecked", "ok", "bad", "no-model" or "unreached". */
export function keyStatus() {
  const key = resolveKey();
  if (!key) return "none";
  return keyHealth.key === key ? keyHealth.state : "unchecked";
}

const markKey = (state) => {
  keyHealth = { key: resolveKey(), state, at: new Date().toISOString() };
  noteKeyTrouble(state);
};

/**
 * Since when the key in use has been turned away, kept in the store so it
 * outlives a restart: the header said "Key rejected" and nothing about how
 * long, or what had stopped because of it. Kept against a fingerprint of the
 * key, never the key; a key that works, or a new one, clears it.
 */
function noteKeyTrouble(state) {
  try {
    const s = load();
    const print = createHash("sha256").update(String(resolveKey() || "")).digest("hex").slice(0, 10);
    if (state === "bad" || state === "no-model") {
      if (s.keyTrouble?.print !== print) { s.keyTrouble = { print, state, since: new Date().toISOString() }; save(); }
    } else if (state === "ok" && s.keyTrouble) {
      delete s.keyTrouble;
      save();
    }
  } catch { /* a store that can't be written is not a reason to fail a call */ }
}

/** A key that is there and has not been turned away. Unasked work waits on this. */
export const keyUsable = () => hasKey() && keyStatus() !== "bad";

/** Try the key without spending anything. Never throws; says what it found. */
export async function checkKey() {
  if (!hasKey()) return "none";
  try {
    await client().models.retrieve(MODEL, {}, { timeout: 15_000, maxRetries: 0 });
    markKey("ok");
  } catch (err) {
    if (err instanceof AuthenticationError) markKey("bad");
    else if (err instanceof NotFoundError) markKey("no-model");
    // Offline is not a verdict on the key: say so, and try again next time.
    else markKey("unreached");
  }
  return keyStatus();
}

let cached = { key: null, client: null };
function client() {
  const key = resolveKey();
  if (!key) throw new NoKeyError();
  // The SDK's own retries are the only ones: 429s, overloads and dropped
  // connections, backed off and honouring retry-after. This file used to wrap
  // three of its own around the SDK's three, which was up to sixteen tries of
  // one call - each one paid for if it got far enough to bill.
  if (cached.key !== key) cached = { key, client: new Anthropic({ apiKey: key, maxRetries: 2 }) };
  return cached.client;
}

export class NoKeyError extends Error {
  constructor() {
    super("No Anthropic API key configured.");
    this.name = "NoKeyError";
    this.code = "NO_KEY";
  }
}

export class ClaudeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ClaudeError";
    this.code = code || "CLAUDE_ERROR";
  }
}

// Most specific first - AuthenticationError and friends all extend APIError.
function friendly(err) {
  if (err instanceof NoKeyError || err instanceof ClaudeError) return err;
  // Not a failure: whoever asked has gone. 499, so it isn't logged as one.
  if (err instanceof APIUserAbortError) return Object.assign(new ClaudeError("Stopped.", "CANCELLED"), { status: 499 });
  if (err instanceof AuthenticationError) {
    markKey("bad");
    return new ClaudeError("That API key was rejected. Check it in Settings.", "BAD_KEY");
  }
  if (err instanceof RateLimitError)
    return new ClaudeError("Rate limited by the API. Wait a moment and try again.", "RATE_LIMIT");
  if (err instanceof NotFoundError)
    return new ClaudeError(`That model isn't available to this API key.`, "NO_MODEL");
  if (err instanceof APIConnectionError)
    return new ClaudeError("Could not reach the Anthropic API. Check your connection.", "OFFLINE");
  if (err instanceof APIError)
    return new ClaudeError(`API error ${err.status}: ${err.message}`, "API_STATUS");
  return new ClaudeError(err.message || "Unknown error talking to Claude.", "UNKNOWN");
}

function textOf(message) {
  return message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
}

/**
 * One constrained-JSON call. Streams when the response may be long, since the
 * SDK requires streaming for large max_tokens to avoid HTTP timeouts.
 */
/**
 * Told about every call that completes, with what it spent.
 *
 * A hook rather than a direct write, so this module keeps knowing nothing
 * about the store, and the tests can watch what was spent without one.
 */
let onSpend = null;
export const watchSpend = (fn) => { onSpend = fn; };

/**
 * Asked before every call; throws to stop it. Set by the server, which knows
 * the store and the limit; this module only asks. Used for the monthly
 * spending limit: once it is reached nothing more is sent, the work that runs
 * unasked included.
 */
let beforeCall = null;
export const guardCalls = (fn) => { beforeCall = fn; };

/**
 * The question as the API takes it. A prompt split into `{ context, task }`
 * sends who they are as its own block, marked for the cache, ahead of what
 * changes from call to call; the cache is a prefix match, so the part that
 * repeats has to come first. A string or a list of blocks goes as it is.
 */
export function userContent(user) {
  if (!user || typeof user !== "object" || Array.isArray(user)) return user;
  return [
    { type: "text", text: user.context, cache_control: { type: "ephemeral" } },
    { type: "text", text: user.task },
  ];
}

export async function structured({ system, user, schema, maxTokens = 16000, effort = "high", stream = false, what = "other" }) {
  beforeCall?.(what);
  const { model, timeout } = tierFor(what);
  const params = {
    model,
    max_tokens: maxTokens,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    // A string for almost everything; an array of content blocks when there is
    // a picture in the question.
    messages: [{ role: "user", content: userContent(user) }],
    output_config: { effort, format: { type: "json_schema", schema } },
  };

  // Passing failures - rate limits, overloads, a dropped connection - are
  // retried by the SDK, backed off; nothing here loops on top of it.
  // Cancelled when whoever asked has gone - a closed tab, or a job stopped -
  // so a call nobody is waiting for stops being paid for. A streamed call
  // also says how much it has written, which is how a job shows progress.
  const call = currentCall();
  const options = { timeout, ...(call?.signal ? { signal: call.signal } : {}) };
  const run = async (withFallbacks) => {
    const api = withFallbacks ? client().beta.messages : client().messages;
    const p = withFallbacks ? { ...params, betas: [FALLBACK_BETA], fallbacks: "default" } : params;
    if (stream) {
      const s = api.stream(p, options);
      // The text so far as well as its length, so a job can show what is finished.
      if (call?.progress) s.on("text", (_delta, snapshot) => call.progress(snapshot.length, snapshot));
      return await s.finalMessage();
    }
    return await api.create(p, options);
  };

  let message;
  try {
    message = await run(useFallbacks && HAS_FALLBACKS.has(model));
  } catch (err) {
    const rejectsBeta =
      useFallbacks &&
      err instanceof APIError &&
      err.status === 400 &&
      /fallback|beta/i.test(err.message || "");
    if (!rejectsBeta) throw friendly(err);
    // Account or endpoint does not take the fallbacks beta - stop asking for it.
    useFallbacks = false;
    console.warn("[claude] server-side fallbacks unavailable, continuing without");
    try {
      message = await run(false);
    } catch (err2) {
      throw friendly(err2);
    }
  }

  // Counted before the response is judged: a refusal and a truncation are both
  // paid for, and a cost record that only counts the calls that went well is
  // not a cost record.
  try {
    onSpend?.({ what, model, usage: message.usage || {} });
  } catch (err) {
    console.warn("[claude] could not record what that cost:", err.message);
  }

  return answerOf(message);
}

/** A finished structured answer as an object, or the reason it isn't one. */
function answerOf(message) {
  if (message.stop_reason === "refusal") {
    const why = message.stop_details?.explanation || "the request was declined";
    throw new ClaudeError(`Claude declined this request (${why}). Try rewording your taste input.`, "REFUSAL");
  }
  if (message.stop_reason === "max_tokens") {
    throw new ClaudeError("The response was cut off before it finished. Try a shorter trip.", "TRUNCATED");
  }

  const raw = textOf(message);
  try {
    return JSON.parse(raw);
  } catch {
    throw new ClaudeError("Claude returned something that was not valid JSON.", "BAD_JSON");
  }
}

// --- work that can wait ------------------------------------------------------
//
// The calls nobody is waiting for - the facts checked again before a dated
// trip, the learnings tidied on their own - go through the Message Batches
// API, which charges half and answers within the day, usually within the
// hour. A batch of one: the point is the price, not the volume. What was sent
// is kept in the store by its batch id (server/later.js), so quitting the app
// does not lose it; it is collected on the next look.

/** Marked on the model name in the spend record, so it is priced at half. */
export const BATCH_MARK = "+batch";

/** The request a structured call would have sent, for a batch. */
function structuredParams({ system, user, schema, maxTokens = 16000, effort = "high", what = "other" }) {
  return {
    model: tierFor(what).model,
    max_tokens: maxTokens,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: userContent(user) }],
    output_config: { effort, format: { type: "json_schema", schema } },
  };
}

/** The request a web check would have sent, for a batch. One round: a batch can't be resumed mid-search. */
function researchParams({ system, user, what = "research", maxSearches = 5 }) {
  return {
    model: tierFor(what).model,
    max_tokens: 8000,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: maxSearches }],
    output_config: { effort: "medium" },
  };
}

/**
 * Send one call to be answered later. `kind` is "structured" or "research",
 * with the same arguments the live call takes. Returns { batch, model }.
 */
export async function submitBatch(kind, args) {
  beforeCall?.(args.what || kind);
  const params = kind === "research" ? researchParams(args) : structuredParams(args);
  try {
    const b = await client().messages.batches.create(
      { requests: [{ custom_id: String(args.what || kind).replace(/[^\w-]/g, "-").slice(0, 60) || "call", params }] },
      { timeout: 30_000 },
    );
    return { batch: b.id, model: params.model };
  } catch (err) {
    throw friendly(err);
  }
}

/**
 * Where a batch sent earlier has got to.
 *   { state: "waiting" }                 not answered yet
 *   { state: "done", value }             the answer, parsed as the live call would
 *   { state: "failed", error }           answered with an error, expired or cancelled
 * What it spent is recorded once, when it is collected, at the batch price.
 */
export async function collectBatch({ batch, kind, what, model }) {
  let b;
  try {
    b = await client().messages.batches.retrieve(batch, { timeout: 30_000 });
  } catch (err) {
    throw friendly(err);
  }
  if (b.processing_status !== "ended") return { state: "waiting" };
  let result = null;
  try {
    for await (const r of await client().messages.batches.results(batch, { timeout: 60_000 })) result = r.result;
  } catch (err) {
    throw friendly(err);
  }
  if (!result || result.type !== "succeeded") {
    const e = result?.type === "errored" ? result.error?.error || result.error : null;
    // A request the batch would not take (invalid_request) will not be taken
    // next time either; anything else - expiry, a server error - might be.
    return { state: "failed", refused: e?.type === "invalid_request_error" || e?.type === "invalid_request", error: e?.message || result?.type || "no result" };
  }
  const message = result.message;
  try {
    onSpend?.({ what, model: (message.model || model) + BATCH_MARK, usage: message.usage || {} });
  } catch (err) {
    console.warn("[claude] could not record what that cost:", err.message);
  }
  try {
    return { state: "done", value: kind === "research" ? factsFrom(message.content || []) : answerOf(message) };
  } catch (err) {
    return { state: "failed", error: err.message };
  }
}

/**
 * Look things up on the web, and keep where each fact came from.
 *
 * Everything else here is the model answering from what it knows, which goes
 * out of date and has no link to check. This one runs web search and returns
 * each sentence it wrote with the pages it was drawn from. Plain text rather
 * than a JSON schema, because citations and structured output can't be used
 * together; the citations are the point.
 *
 * Returns [{ claim, sources: [{ url, title }] }] - only sentences that cite
 * something. A search that finds nothing returns [].
 */
export async function research({ system, user, what = "research", maxSearches = 5 }) {
  beforeCall?.(what);
  const { model, timeout } = tierFor(what);
  const call = currentCall();
  const options = { timeout, ...(call?.signal ? { signal: call.signal } : {}) };
  const messages = [{ role: "user", content: user }];
  const blocks = [];
  try {
    // Server-side search runs its own loop; a long one pauses and is resumed
    // by sending the paused turn back. Three rounds is plenty for five searches.
    for (let round = 0; round < 3; round++) {
      const message = await client().messages.create({
        model,
        max_tokens: 8000,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages,
        // The basic search tool, on purpose: the newer one filters results
        // through code and its answer comes back with no citations at all,
        // which is the one thing this call is for. Checked October 2026.
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: maxSearches }],
        output_config: { effort: "medium" },
      }, options);
      onSpend?.({ what, model, usage: message.usage || {} });
      blocks.push(...message.content);
      if (message.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: message.content });
    }
  } catch (err) {
    throw friendly(err);
  }
  return factsFrom(blocks);
}

/**
 * Cited lines out of a searched answer.
 *
 * The answer arrives as runs of text, the cited ones split out from the words
 * around them - "A guide says " then "visas aren't needed" with a citation.
 * Joined back into whole lines, each line that holds a cited run is a fact,
 * carrying every page cited in it. Headings and lines citing nothing are left out.
 */
export function factsFrom(blocks) {
  const lines = [{ text: "", sources: [] }];
  for (const b of blocks) {
    if (b.type !== "text") continue;
    const parts = b.text.split("\n");
    parts.forEach((part, i) => {
      if (i > 0) lines.push({ text: "", sources: [] });
      const line = lines.at(-1);
      line.text += part;
      for (const c of b.citations || []) if (c.url) line.sources.push({ url: c.url, title: c.title || new URL(c.url).hostname });
    });
  }
  const facts = [];
  for (const line of lines) {
    const claim = line.text.replace(/^\s*(?:[-*•]|\d+\.)\s+/, "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
    if (claim.length < 12 || !line.sources.length) continue;
    const seen = new Set();
    facts.push({ claim, sources: line.sources.filter((s) => !seen.has(s.url) && seen.add(s.url)) });
  }
  return facts;
}
