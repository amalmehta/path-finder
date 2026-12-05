// A calendar fetched from an address somebody pasted, and every way that
// address could point the server somewhere it should not go.
import http from "node:http";
import assert from "node:assert/strict";
import { fetchCalendar, isPrivateAddress, guardedLookup, CalendarFetchError } from "../server/fetchcal.js";

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

console.log("\nfetching a pasted calendar\n");

await test("addresses on the inside are recognised, however they are written", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1",
    "100.64.0.1", "0.0.0.0", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
  assert.equal(isPrivateAddress("not-an-address"), true, "anything unreadable is refused");
});

await test("a name that resolves to the inside is refused at the lookup", async () => {
  const err = await new Promise((resolve) => guardedLookup()("localhost", {}, (e) => resolve(e)));
  assert.ok(err instanceof CalendarFetchError, String(err));
  assert.match(err.message, /private address/);
});

// One local server playing every kind of calendar host.
const ICS = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
let port;
const server = http.createServer((req, res) => {
  const go = (status, headers = {}, body = "") => { res.writeHead(status, headers); res.end(body); };
  switch (req.url) {
    case "/cal.ics": return go(200, { "content-type": "text/calendar" }, ICS);
    case "/moved": return go(302, { location: "/cal.ics" });
    case "/to-inside": return go(302, { location: `http://127.0.0.2:${port}/cal.ics` });
    case "/loop": return go(302, { location: "/loop" });
    case "/gone": return go(404);
    case "/huge-declared": return go(200, { "content-length": "9000000" }, "");
    case "/huge": {
      res.writeHead(200, { "content-type": "text/calendar" });
      const chunk = "x".repeat(1000);
      for (let i = 0; i < 20; i++) res.write(chunk);
      return res.end();
    }
    default: return go(404);
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
port = server.address().port;
const at = (p) => `http://127.0.0.1:${port}${p}`;
// The test server is on loopback, so "the inside" here is one other address.
const insideIs = (a) => a === "127.0.0.2";
const opts = { allowHttp: true, isBlocked: insideIs };

const fails = async (promise, pattern) => {
  const err = await promise.then(() => null, (e) => e);
  assert.ok(err, "it should have failed");
  assert.ok(err instanceof CalendarFetchError, `a calendar error, not ${err}`);
  assert.match(err.message, pattern);
};

await test("a calendar comes back as its text", async () => {
  assert.equal(await fetchCalendar(at("/cal.ics"), opts), ICS);
});

await test("a redirect is followed, to somewhere checked again", async () => {
  assert.equal(await fetchCalendar(at("/moved"), opts), ICS);
});

await test("a public address that redirects to the inside is refused before connecting", async () => {
  await fails(fetchCalendar(at("/to-inside"), opts), /private address/);
});

await test("redirects that never end, end", async () => {
  await fails(fetchCalendar(at("/loop"), opts), /too many/);
});

await test("an answer far bigger than a calendar is stopped, said up front or not", async () => {
  await fails(fetchCalendar(at("/huge-declared"), { ...opts, maxBytes: 5000 }), /bigger/);
  await fails(fetchCalendar(at("/huge"), { ...opts, maxBytes: 5000 }), /bigger/);
});

await test("a refusal says what the host answered", async () => {
  await fails(fetchCalendar(at("/gone"), opts), /answered 404/);
});

await test("only https, unless a test asks otherwise", async () => {
  await fails(fetchCalendar(at("/cal.ics")), /https/);
});

await test("on a laptop, a calendar on the home network still works", async () => {
  // No private block: the test server on loopback stands in for a NAS.
  assert.equal(await fetchCalendar(at("/cal.ics"), { allowHttp: true }), ICS);
});

await test("with accounts on, the block is the default", async () => {
  await fails(fetchCalendar(at("/cal.ics"), { allowHttp: true, blockPrivate: true }), /private address/);
});

server.close();
console.log(failures ? `\n${failures} failing\n` : "\nall passing\n");
process.exit(failures ? 1 : 0);
