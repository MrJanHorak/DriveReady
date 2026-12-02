// Sends plain-text email through Resend (https://resend.com). Used for invitation
// emails and moderator alerts. Logs record only the kind of email and the HTTP status,
// never addresses, names, links or message text. Sending is best-effort: callers get
// true or false and decide what to tell the person.

const RESEND_URL = "https://api.resend.com/emails";

export function createResendSender({ apiKey, from, fetch: post = globalThis.fetch, log = () => {} }) {
  if (!apiKey || !from) throw new Error("Email needs a Resend API key and a sender.");
  return async function send({ to, subject, text, kind }) {
    try {
      const response = await post(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      log({ event: response.ok ? "email_sent" : "email_failed", kind, status: response.status });
      return response.ok;
    } catch {
      log({ event: "email_failed", kind, status: 0 });
      return false;
    }
  };
}
