import test from "node:test";
import assert from "node:assert/strict";
import { createModeratorAlerts } from "./moderatorAlerts.mjs";
import { createResendSender } from "./email.mjs";
import { invitationEmail } from "./invitationEmail.mjs";

test("the Resend sender posts plain text and logs only kind and status", async () => {
  const calls = [], logs = [];
  const send = createResendSender({ apiKey: "re_test", from: "DriveReady <alerts@example.test>", log: (entry) => logs.push(entry), fetch: async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; } });
  assert.equal(await send({ to: ["person@example.test"], subject: "Hi", text: "Body with a secret link", kind: "invitation" }), true);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].init.headers.Authorization, "Bearer re_test");
  assert.deepEqual(JSON.parse(calls[0].init.body), { from: "DriveReady <alerts@example.test>", to: ["person@example.test"], subject: "Hi", text: "Body with a secret link" });
  const failing = createResendSender({ apiKey: "re_test", from: "a@example.test", log: (entry) => logs.push(entry), fetch: async () => { throw new Error("network down with secret details"); } });
  assert.equal(await failing({ to: ["x@example.test"], subject: "s", text: "t", kind: "invitation" }), false);
  const refused = createResendSender({ apiKey: "re_test", from: "a@example.test", log: (entry) => logs.push(entry), fetch: async () => ({ ok: false, status: 403 }) });
  assert.equal(await refused({ to: ["x@example.test"], subject: "s", text: "t", kind: "moderation_alert" }), false);
  assert.deepEqual(logs, [{ event: "email_sent", kind: "invitation", status: 200 }, { event: "email_failed", kind: "invitation", status: 0 }, { event: "email_failed", kind: "moderation_alert", status: 403 }]);
  assert.throws(() => createResendSender({ apiKey: "", from: "a@example.test" }));
});

test("moderator alerts are content-free and wait for the cooldown", async () => {
  const sent = [], logs = [];
  let time = 1_000_000;
  const notify = createModeratorAlerts({ send: async (message) => { sent.push(message); return true; }, to: ["mod@example.test"], appUrl: "https://app.example.test", now: () => time, log: (entry) => logs.push(entry) });
  assert.equal(await notify("route"), true);
  assert.deepEqual(sent[0].to, ["mod@example.test"]);
  assert.match(sent[0].text, /community route/);
  assert.match(sent[0].text, /no report details/);
  assert.equal(sent[0].kind, "moderation_alert");
  assert.equal(await notify("tip"), false);
  time += 15 * 60_000;
  assert.equal(await notify("tip"), true);
  assert.match(sent[1].text, /community tip/);
  assert.deepEqual(logs, [{ event: "moderation_alert_skipped", reason: "cooldown" }]);
  assert.throws(() => createModeratorAlerts({ send: async () => true, to: [] }));
});

test("invitation emails explain the role and keep the learner's name out of the subject", () => {
  const message = invitationEmail({ inviterEmail: "parent@example.test", learnerName: "Sam", role: "supervisor", recipient: "aunt@example.test", link: "https://app.example.test/#invite=abc.def" });
  assert.doesNotMatch(message.subject, /Sam/);
  assert.match(message.text, /parent@example\.test invited you to join Sam's practice space on DriveReady as a supervisor/);
  assert.match(message.text, /aunt@example\.test:\nhttps:\/\/app\.example\.test\/#invite=abc\.def/);
  assert.match(message.text, /48 hours/);
  assert.match(invitationEmail({ inviterEmail: "p@example.test", learnerName: "Sam", role: "learner", recipient: "sam@example.test", link: "https://x.test" }).text, /as the learner/);
});
