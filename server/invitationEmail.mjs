// The invitation email a managing supervisor can have DriveReady send. It goes only to
// the address the manager typed, carries the same one-time link they could copy, and
// keeps the learner's name out of the subject line.
const ROLE_TEXT = {
  supervisor: "As a supervisor you'll see their practice routes, drives and shared notes, and you can log drives you supervise.",
  learner: "As the learner you'll see your routes, progress and shared notes, suggest routes and add reflections to drives.",
};

export function invitationEmail({ inviterEmail, learnerName, role, recipient, link }) {
  return {
    subject: "You're invited to help with driving practice on DriveReady",
    text: [
      `${inviterEmail} invited you to join ${learnerName}'s practice space on DriveReady as ${role === "learner" ? "the learner" : "a supervisor"}.`,
      ROLE_TEXT[role] ?? ROLE_TEXT.supervisor,
      `To accept, open this link and sign in or create an account with ${recipient}:\n${link}`,
      "The link works once, only for this email address, and expires 48 hours after it was sent. If it has expired, ask for a new one.",
      "If you weren't expecting this, you can ignore this email. Nothing happens unless you accept.",
      "DriveReady is a development preview. Please use fictional details.",
    ].join("\n\n"),
  };
}
