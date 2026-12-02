// Emails moderators when a new community report arrives. The email says only that a
// report is waiting: no report text, route, place or account details. Moderators sign
// in to the app to review. A failure never affects the report, and the in-app queue
// stays the source of truth.

/**
 * @param {object} options
 * @param {(message: {to: string[], subject: string, text: string, kind: string}) => Promise<boolean>} options.send
 * @param {string[]} options.to        Moderator addresses.
 * @param {string} [options.appUrl]    Link to the app, shown in the email.
 * @param {number} [options.cooldownMs] At most one email per cooldown; later reports wait in the queue.
 */
export function createModeratorAlerts({ send, to, appUrl = "", cooldownMs = 15 * 60_000, now = Date.now, log = () => {} }) {
  if (typeof send !== "function" || !to?.length) throw new Error("Moderator alerts need a sender and at least one recipient.");
  let lastSent = -Infinity, sending = false;
  return async function notify(kind) {
    const time = now();
    if (sending || time - lastSent < cooldownMs) { log({ event: "moderation_alert_skipped", reason: "cooldown" }); return false; }
    sending = true; lastSent = time;
    const what = kind === "tip" ? "a community tip" : "a community route";
    const text = `Someone reported ${what} in DriveReady. Sign in and open the Community page to review the moderation queue.${appUrl ? `\n\n${appUrl}` : ""}\n\nThis message contains no report details. If more reports arrive in the next ${Math.round(cooldownMs / 60_000)} minutes, no further email is sent; they will be in the queue.`;
    try { return await send({ to, subject: "DriveReady: a community report is waiting", text, kind: "moderation_alert" }); }
    finally { sending = false; }
  };
}
