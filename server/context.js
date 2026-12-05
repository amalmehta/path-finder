// What a request carries with it out-of-band, for the life of the request:
// where the person is (which is what "today" means) and the call's signal.

import { AsyncLocalStorage } from "node:async_hooks";

// Where the person making this request is - which is what "today" means.
const zones = new AsyncLocalStorage();

/** The time zone of whoever this request is for, or null if it didn't say. */
export const currentZone = () => zones.getStore() || null;

/** Run `fn` as being for somebody in this time zone. */
export const withZone = (timeZone, fn) => zones.run(timeZone || null, fn);

/** A time zone name this runtime knows, or null. Never trusted as given. */
export function validZone(name) {
  const tz = String(name || "").trim();
  if (!tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

// The model call this request (or background job) may make: what cancels it,
// and where it reports how far it has got.
const calls = new AsyncLocalStorage();

/** { signal, progress } for the work in flight, or null. */
export const currentCall = () => calls.getStore() || null;

/** Run `fn` so that a model call inside it can be cancelled and can report progress. */
export const withCall = (call, fn) => calls.run(call, fn);

/**
 * Run `fn` as nobody's call: for work started from inside a request that is
 * not part of it, so a request ending does not cancel it and it does not
 * report its progress as the request's.
 */
export const outsideCall = (fn) => calls.exit(fn);
