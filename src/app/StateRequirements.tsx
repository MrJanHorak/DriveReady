import { useState } from "react";
import { STATE_RULES } from "./stateRules";

const STATES = Object.values(STATE_RULES);

// Sourced requirements for the states DriveReady covers. Each learner space records
// its state under People & access; this page lets anyone read either.
export default function StateRequirements() {
  const [code, setCode] = useState<keyof typeof STATE_RULES>("GA");
  const rule = STATE_RULES[code];
  return <main className="flex-1 overflow-auto p-5 pb-24 sm:pb-8 md:p-8"><div className="mx-auto max-w-4xl space-y-5">
    <div role="group" aria-label="Choose a state" className="flex flex-wrap gap-2">{STATES.map((item) => <button key={item.code} type="button" aria-pressed={item.code === code} onClick={() => setCode(item.code as keyof typeof STATE_RULES)} className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${item.code === code ? "border-[#0C7A8D] bg-[#0C7A8D] text-white" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>{item.name}</button>)}</div>
    <div><p className="text-xs font-semibold uppercase tracking-wide text-[#0C7A8D]">Augusta-area pilot</p><h2 className="mt-1 text-2xl font-bold">Understanding {rule.name}’s process</h2><p className="mt-2 text-sm text-muted-foreground">Start with these {rule.agency} resources for teen drivers and their families. {rule.summary}</p></div>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Check {rule.agency} before making decisions.</strong> This is a brief guide, not a complete list of requirements or an eligibility determination. Rules and individual circumstances can differ. DriveReady’s logs are a personal record, not official certification.</div>
    <div className="grid gap-3">{rule.resources.map((resource, index) => <article key={resource.title} className="flex gap-4 rounded-2xl border border-border bg-card p-5"><div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-[#E4EFF2] text-sm font-bold text-[#0C7A8D]">{String(index + 1).padStart(2, "0")}</div><div><h3 className="font-semibold">{resource.title}</h3><p className="mt-1 text-sm text-muted-foreground">{resource.description}</p><a href={resource.link} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-medium text-[#0C7A8D] underline">{resource.linkLabel} ↗</a></div></article>)}</div>
    <section className="rounded-2xl border border-border bg-card p-5"><h3 className="font-semibold">More help from {rule.agency}</h3><ul className="mt-3 space-y-2 text-sm">{rule.more.map((item) => <li key={item.link}><a className="text-[#0C7A8D] underline" href={item.link} target="_blank" rel="noopener noreferrer">{item.label} ↗</a></li>)}</ul></section>
    <p className="text-xs text-muted-foreground">{rule.name} sources checked {rule.checked}. DriveReady covers Georgia and South Carolina for the Augusta-area pilot; other states are not yet covered. Set each learner’s state under People &amp; access.</p>
  </div></main>;
}
