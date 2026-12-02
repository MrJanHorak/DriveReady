import test from "node:test";
import assert from "node:assert/strict";
import { clientAddress, loadConfig } from "./config.mjs";

const account = { type: "service_account", project_id: "driveready-dev", client_email: "svc@driveready-dev.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n" };
const base = { FIREBASE_PROJECT_ID: "driveready-dev", ALLOWED_ORIGINS: "https://driveready.example.app,http://localhost:5173" };

test("valid settings load with defaults", () => {
  const config = loadConfig(base);
  assert.deepEqual(config.allowedOrigins, ["https://driveready.example.app", "http://localhost:5173"]);
  assert.equal(config.port, 8080);
  assert.equal(config.serviceAccount, null);
  assert.equal(config.trustProxy, false);
  assert.equal(config.rateLimitPerMinute, 120);
  assert.equal(config.appCheckMode, "off");
});

test("service account JSON is accepted raw or base64 and must match the project", () => {
  assert.equal(loadConfig({ ...base, FIREBASE_SERVICE_ACCOUNT: JSON.stringify(account) }).serviceAccount.client_email, account.client_email);
  assert.equal(loadConfig({ ...base, FIREBASE_SERVICE_ACCOUNT: Buffer.from(JSON.stringify(account)).toString("base64") }).serviceAccount.project_id, "driveready-dev");
  assert.throws(() => loadConfig({ ...base, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ ...account, project_id: "other" }) }), /different project/);
  assert.throws(() => loadConfig({ ...base, FIREBASE_SERVICE_ACCOUNT: "not json" }), /service-account JSON/);
  assert.throws(() => loadConfig({ ...base, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ type: "user" }) }), /not a service-account/);
});

test("unsafe or malformed settings are refused", () => {
  assert.throws(() => loadConfig({ ALLOWED_ORIGINS: base.ALLOWED_ORIGINS }), /FIREBASE_PROJECT_ID/);
  assert.throws(() => loadConfig({ FIREBASE_PROJECT_ID: "driveready-dev" }), /ALLOWED_ORIGINS is required/);
  for (const origin of ["http://driveready.example.app", "https://driveready.example.app/", "https://driveready.example.app/app", "*", "localhost:5173"]) {
    assert.throws(() => loadConfig({ ...base, ALLOWED_ORIGINS: origin }), /ALLOWED_ORIGINS/, origin);
  }
  assert.throws(() => loadConfig({ ...base, FIREBASE_PROJECT_ID: "demo-driveready" }), /demo- project/);
  assert.throws(() => loadConfig({ ...base, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }), /Emulator settings/);
  assert.throws(() => loadConfig({ ...base, PORT: "abc" }), /PORT/);
  assert.throws(() => loadConfig({ ...base, RATE_LIMIT_PER_MINUTE: "0" }), /RATE_LIMIT_PER_MINUTE/);
  assert.throws(() => loadConfig({ ...base, APP_CHECK_MODE: "optional" }), /APP_CHECK_MODE/);
  assert.equal(loadConfig({ ...base, APP_CHECK_MODE: "monitor" }).appCheckMode, "monitor");
  assert.equal(loadConfig({ ...base, APP_CHECK_MODE: "enforce" }).appCheckMode, "enforce");
});

test("emulators are allowed only when explicitly requested with a demo project", () => {
  const emulators = { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099", ALLOWED_ORIGINS: "http://127.0.0.1:4173" };
  assert.equal(loadConfig({ ...emulators, FIREBASE_PROJECT_ID: "demo-driveready", SHARED_SERVICE_ALLOW_EMULATORS: "true" }).usesEmulators, true);
  assert.throws(() => loadConfig({ ...emulators, FIREBASE_PROJECT_ID: "demo-driveready" }), /Emulator settings/);
  assert.throws(() => loadConfig({ ...emulators, FIREBASE_PROJECT_ID: "driveready-dev", SHARED_SERVICE_ALLOW_EMULATORS: "true" }), /Emulator settings/);
});

test("client address uses the proxy-added forwarded entry only when trusted", () => {
  const req = { headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.7" }, socket: { remoteAddress: "10.0.0.2" } };
  assert.equal(clientAddress(req, false), "10.0.0.2");
  assert.equal(clientAddress(req, true), "198.51.100.7");
  assert.equal(clientAddress({ headers: {}, socket: { remoteAddress: "10.0.0.2" } }, true), "10.0.0.2");
});

test("moderator emails are optional, trimmed and lower-cased", () => {
  const base = { FIREBASE_PROJECT_ID: "driveready-test", ALLOWED_ORIGINS: "https://app.example.test" };
  assert.deepEqual(loadConfig(base).moderatorEmails, []);
  assert.deepEqual(loadConfig({ ...base, MODERATOR_EMAILS: " Owner@Example.test , team@example.test " }).moderatorEmails, ["owner@example.test", "team@example.test"]);
  assert.throws(() => loadConfig({ ...base, MODERATOR_EMAILS: "not-an-email" }), /MODERATOR_EMAILS/);
});

test("email is off by default; with a Resend key it needs a sender and the app address", () => {
  const base = { FIREBASE_PROJECT_ID: "driveready-test", ALLOWED_ORIGINS: "https://app.example.test", MODERATOR_EMAILS: "mod@example.test" };
  const off = loadConfig(base);
  assert.equal(off.email, null); assert.equal(off.moderatorAlerts, null); assert.equal(off.invitationEmailsPerDay, 20);
  assert.throws(() => loadConfig({ ...base, RESEND_API_KEY: "re_x" }), /EMAIL_FROM/);
  assert.throws(() => loadConfig({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@example.test" }), /APP_URL/);
  assert.throws(() => loadConfig({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@example.test", APP_URL: "http://app.example.test" }), /APP_URL/);
  const on = loadConfig({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "DriveReady <hello@example.test>", APP_URL: "https://app.example.test", INVITATION_EMAILS_PER_DAY: "5" });
  assert.deepEqual(on.email, { apiKey: "re_x", from: "DriveReady <hello@example.test>", appUrl: "https://app.example.test/" });
  assert.deepEqual(on.moderatorAlerts, { to: ["mod@example.test"], cooldownMs: 900000 });
  assert.equal(on.invitationEmailsPerDay, 5);
  const custom = loadConfig({ ...base, MODERATOR_EMAILS: "", RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@example.test", APP_URL: "http://localhost:5173", MODERATOR_ALERT_TO: "Team@Example.test", MODERATOR_ALERT_COOLDOWN_MINUTES: "5" });
  assert.deepEqual(custom.moderatorAlerts, { to: ["team@example.test"], cooldownMs: 300000 });
  assert.equal(loadConfig({ ...base, MODERATOR_EMAILS: "", RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@example.test", APP_URL: "https://app.example.test" }).moderatorAlerts, null);
});
