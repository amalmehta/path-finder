// Work that outlives the request that started it.
//
// Building an itinerary takes minutes. As one open HTTP request it died with
// the tab: close the laptop, or let a phone sleep, and the work was either
// lost or finished with nobody listening. Now the slow routes can be started
// as a job: the request answers at once with a job id, the work carries on
// here, and the page asks how it is going - from any tab, after a reload, or
// not at all, in which case the result is simply waiting in the store.
//
// In memory, on purpose: a job is minutes long and tied to the process
// running it, and a restart cancels it the same way a crash would.
import { randomUUID } from "node:crypto";

const jobs = new Map();
const KEEP_MS = 30 * 60_000; // a finished job is kept this long for whoever comes to ask

/**
 * Start `run` as a job owned by `owner`. `run` is given { signal, progress }.
 *
 * `peek`, if given, turns the text written so far into something the page
 * can show while it waits. It runs when the page asks, not on every word.
 */
export function startJob({ owner, kind, label, peek = null }, run) {
  const controller = new AbortController();
  const job = {
    id: randomUUID(), owner, kind, label,
    state: "running", startedAt: new Date().toISOString(), finishedAt: null,
    chars: 0, result: null, error: null, controller, peek, text: null,
  };
  jobs.set(job.id, job);
  sweep();
  const progress = (chars, text) => {
    job.chars = chars;
    if (peek && typeof text === "string") job.text = text;
  };
  Promise.resolve()
    .then(() => run({ signal: controller.signal, progress }))
    .then((result) => {
      if (job.state !== "running") return;
      Object.assign(job, { state: "done", result, finishedAt: new Date().toISOString(), text: null });
    })
    .catch((err) => {
      if (job.state !== "running") return;
      Object.assign(job, {
        state: controller.signal.aborted ? "cancelled" : "failed",
        error: { message: err?.message || "Something went wrong", code: err?.code || "ERROR" },
        finishedAt: new Date().toISOString(),
        text: null,
      });
    });
  return job;
}

/** What a job looks like to the page: no controller, and the result once there is one. */
export const publicJob = (job) => job && {
  id: job.id, kind: job.kind, label: job.label, state: job.state,
  startedAt: job.startedAt, finishedAt: job.finishedAt, chars: job.chars,
  soFar: job.state === "running" && job.peek && job.text ? job.peek(job.text) : null,
  result: job.state === "done" ? job.result : null, error: job.error,
};

/** One job, if it is this owner's. */
export const jobFor = (id, owner) => {
  const job = jobs.get(id);
  return job && job.owner === owner ? job : null;
};

/** This owner's jobs, newest first. */
export const jobsFor = (owner) =>
  [...jobs.values()].filter((j) => j.owner === owner).sort((a, b) => b.startedAt.localeCompare(a.startedAt));

/** Stop a running job. Its model call is cancelled, so nothing more is spent on it. */
export function cancelJob(job) {
  if (job.state !== "running") return false;
  job.controller.abort();
  Object.assign(job, { state: "cancelled", finishedAt: new Date().toISOString(), error: { message: "Stopped.", code: "CANCELLED" }, text: null });
  return true;
}

function sweep(now = Date.now()) {
  for (const [id, job] of jobs) {
    if (job.finishedAt && now - Date.parse(job.finishedAt) > KEEP_MS) jobs.delete(id);
  }
}

/** Only for tests. */
export const forgetJobs = () => jobs.clear();
