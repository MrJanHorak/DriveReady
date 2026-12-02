import test from "node:test";
import assert from "node:assert/strict";
import { createModeratorAlerts } from "./moderatorAlerts.mjs";

const base = { apiKey: "re_test", from: "DriveReady <alerts@example.test>", to: ["mod@example.test"], appUrl: "https://app.example.test" };

test("requires a key, sender and recipients", () => {
  assert.throws(() => createModeratorAlerts({ ...base, apiKey: "" }));
  assert.throws(() => createModeratorAlerts({ ...base, to: [] }));
});

test("sends a content-free email and then waits for the cooldown", async () => {
  const calls = [], logs = [];
  let time = 1_000_000;
  const notify = createModeratorAlerts({ ...base, now: () => time, log: (entry) => logs.push(entry), fetch: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; } });
  assert.equal(await notify("route"), true);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].init.headers.Authorization, "Bearer re_test");
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.to, ["mod@example.test"]);
  assert.match(body.text, /community route/);
  assert.match(body.text, /no report details/);
  assert.equal(await notify("tip"), false);
  assert.equal(calls.length, 1);
  time += 15 * 60_000;
  assert.equal(await notify("tip"), true);
  assert.match(JSON.parse(calls[1].init.body).text, /community tip/);
  assert.deepEqual(logs.map((entry) => entry.event), ["moderation_alert_sent", "moderation_alert_skipped", "moderation_alert_sent"]);
});

test("failures are logged without details and never throw", async () => {
  const logs = [];
  const failing = createModeratorAlerts({ ...base, log: (entry) => logs.push(entry), fetch: async () => { throw new Error("network down with secret details"); } });
  assert.equal(await failing("route"), false);
  const refused = createModeratorAlerts({ ...base, log: (entry) => logs.push(entry), fetch: async () => ({ ok: false, status: 403 }) });
  assert.equal(await refused("route"), false);
  assert.deepEqual(logs, [{ event: "moderation_alert_failed", status: 0 }, { event: "moderation_alert_failed", status: 403 }]);
});
