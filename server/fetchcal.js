// Fetching a calendar from an address somebody pasted.
//
// It is the one place the server goes wherever a person tells it to, and it
// used fetch() with redirects followed: only the address as pasted was checked.
// Hosted, that was a way to make the server ask for things only it can reach -
// a public https address that redirects to http://169.254.169.254/, or to a
// database on the private network - and "the calendar answered 403" on the way
// back said whether anything was there. And the answer was read whole, however
// big it was.
//
// So, here:
//   - redirects are followed by hand, a few at most, each hop checked again
//     and none of them allowed down from https to http;
//   - when asked (blockPrivate), private, loopback and link-local addresses are refused
//     at the moment of connecting, after the name is resolved - checking the
//     name first and fetching after would let it resolve differently between
//     the two;
//   - the body stops at a size no real calendar comes near.
//
// On a laptop the private block is off: somebody's own calendar on their own
// NAS is a fine thing to subscribe to, and the only person the server can be
// turned against there is the one asking.

import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

const MAX_BYTES = 5_000_000;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 20_000;

/** Addresses no request from outside should be able to point the server at. */
const PRIVATE = new net.BlockList();
for (const [addr, bits] of /** @type {[string, number][]} */ ([
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
])) PRIVATE.addSubnet(addr, bits, "ipv4");
for (const [addr, bits] of /** @type {[string, number][]} */ ([
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96],
])) PRIVATE.addSubnet(addr, bits, "ipv6");

/** Is this an address on the inside? IPv4 written as IPv6 is read as IPv4. */
export function isPrivateAddress(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return PRIVATE.check(mapped[1], "ipv4");
  const family = net.isIP(address);
  if (family === 4) return PRIVATE.check(address, "ipv4");
  if (family === 6) return PRIVATE.check(address, "ipv6");
  return true; // not an address at all: refuse rather than guess
}

export class CalendarFetchError extends Error {}

/**
 * dns.lookup, refusing any answer on the inside.
 *
 * Handed to the connection itself, so the address checked is the address
 * connected to.
 */
export function guardedLookup(isBlocked = isPrivateAddress) {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, /** @type {import("node:dns").LookupAddress[]} */ addresses) => {
      if (err) return callback(err);
      const bad = addresses.find((a) => isBlocked(a.address));
      if (bad) return callback(new CalendarFetchError(`${hostname} is a private address, and calendars have to be public`));
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function getOnce(url, { lookup, isBlocked, signal }) {
  return new Promise((resolve, reject) => {
    // A literal address never goes through lookup, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isBlocked && net.isIP(host) && isBlocked(host)) {
      return reject(new CalendarFetchError(`${host} is a private address, and calendars have to be public`));
    }
    const lib = url.protocol === "http:" ? http : https;
    const req = lib.get(url, {
      lookup,
      signal,
      headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "user-agent": "PathFinder/1.0 calendar" },
    }, resolve);
    req.on("error", reject);
  });
}

function readCapped(res, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(res.headers["content-length"]);
    if (declared > maxBytes) {
      res.destroy();
      return reject(new CalendarFetchError("that calendar is far bigger than a calendar should be"));
    }
    const chunks = [];
    let size = 0;
    res.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        res.destroy();
        return reject(new CalendarFetchError("that calendar is far bigger than a calendar should be"));
      }
      chunks.push(c);
    });
    res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    res.on("error", reject);
  });
}

/**
 * The text at a calendar address, or an error saying why not.
 *
 * `blockPrivate` is on whenever there are accounts. `allowHttp` and
 * `isBlocked` exist for the tests, which cannot easily stand up https and
 * have no private network to be kept out of.
 */
export async function fetchCalendar(address, {
  blockPrivate = false,
  allowHttp = false,
  isBlocked = blockPrivate ? isPrivateAddress : null,
  maxBytes = MAX_BYTES,
  maxRedirects = MAX_REDIRECTS,
  timeoutMs = TIMEOUT_MS,
} = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  const lookup = isBlocked ? guardedLookup(isBlocked) : undefined;
  let url = new URL(String(address).replace(/^webcal:/i, "https:"));

  for (let hop = 0; ; hop++) {
    if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
      throw new CalendarFetchError(hop ? "it redirected somewhere that isn't https" : "the address has to be https");
    }
    let res;
    try {
      res = await getOnce(url, { lookup, isBlocked, signal });
    } catch (err) {
      if (err instanceof CalendarFetchError) throw err;
      throw new CalendarFetchError(signal.aborted ? "it took too long to answer" : err.message);
    }

    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      if (hop >= maxRedirects) throw new CalendarFetchError("it redirected too many times");
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      res.resume();
      throw new CalendarFetchError(`the calendar answered ${res.statusCode}`);
    }
    return readCapped(res, maxBytes);
  }
}
