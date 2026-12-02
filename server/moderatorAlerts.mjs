// Emails moderators through Resend (https://resend.com) when a new community report
// arrives. The email says only that a report is waiting: no report text, route, place
// or account details. Moderators sign in to the app to review. Sending is best-effort:
// a failure never affects the report, and the in-app queue stays the source of truth.

const RESEND_URL = "https://api.resend.com/emails";

/**
 * @param {object} options
 * @param {string} options.apiKey      Resend API key (keep it in the host's secret variables).
 * @param {string} options.from        Sender, e.g. "DriveReady <alerts@yourdomain.com>".
 * @param {string[]} options.to        Moderator addresses.
 * @param {string} [options.appUrl]    Link to the app, shown in the email.
 * @param {number} [options.cooldownMs] At most one email per cooldown; later reports wait for the next check.
 */
export function createModeratorAlerts({ apiKey, from, to, appUrl = "", cooldownMs = 15 * 60_000, fetch: send = globalThis.fetch, now = Date.now, log = () => {} }) {
  if (!apiKey || !from || !to?.length) throw new Error("Moderator alerts need an API key, a sender and at least one recipient.");
  let lastSent = -Infinity, sending = false;
  return function notify(kind) {
    const time = now();
    if (sending || time - lastSent < cooldownMs) { log({ event: "moderation_alert_skipped", reason: "cooldown" }); return Promise.resolve(false); }
    sending = true; lastSent = time;
    const what = kind === "tip" ? "a community tip" : "a community route";
    const text = `Someone reported ${what} in DriveReady. Sign in and open the Community page to review the moderation queue.${appUrl ? `\n\n${appUrl}` : ""}\n\nThis message contains no report details. If more reports arrive in the next ${Math.round(cooldownMs / 60_000)} minutes, no further email is sent; they will be in the queue.`;
    return send(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject: "DriveReady: a community report is waiting", text }),
      signal: AbortSignal.timeout(10_000),
    }).then((response) => {
      log({ event: response.ok ? "moderation_alert_sent" : "moderation_alert_failed", status: response.status });
      return response.ok;
    }).catch(() => { log({ event: "moderation_alert_failed", status: 0 }); return false; })
      .finally(() => { sending = false; });
  };
}
