import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, Compass, Map as MapIcon, Route as RouteIcon, Timer } from "lucide-react";
import { readSharedDrives, readSharedMembers, sharedAccessRequest } from "./sharedClient";
import { FOCUS_CHOICES, MAX_FOCUS, START_STAGES, nextDriveIdeas } from "./startGuide";
import { PRACTICE_SKILLS } from "./practiceData";
import { ruleFor } from "./stateRules";
import LocationPicker, { usePracticeLocation } from "./LocationPicker";
import type { CommunityRequest } from "./CommunityRoutes";
import { Card, CardHeader, SkillTag, ghostButton, heading, mono, primaryButton } from "./design";

type StartPlan = { stage: string; focus: string[] } | null;
type Space = { id: string; learnerName: string; role: string; practiceState?: string; startPlan?: StartPlan };
type Drive = { practicedSkills?: string[]; practicedConditions?: string[] };
const MAX_PAGES = 4;

function Step({ done, children }: { done?: boolean; children: React.ReactNode }) {
  return <li className="flex items-start gap-2.5 text-sm">{done ? <CheckCircle2 size={17} className="mt-0.5 flex-shrink-0 text-emerald-600" aria-label="Done" /> : <Circle size={17} className="mt-0.5 flex-shrink-0 text-slate-300" aria-hidden="true" />}<span className="min-w-0">{children}</span></li>;
}
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((item, index) => item === b[index]);
const link = "text-[#0C7A8D] underline";

// Optional guidance for getting going: a starting point for each learner, ideas for the
// next drive and where to find routes. Suggestions only, never a required plan or a check.
export default function WhereToStart({ uid, spaces, blocked, run, onNavigate, onFindRoutes, onPlanSaved, preferredSpace, onSelect }: {
  uid: string; spaces: Space[]; blocked: boolean; run: (action: () => Promise<void>) => Promise<void>; onNavigate: (page: string) => void;
  onFindRoutes: (request: Omit<CommunityRequest, "nonce">) => void; onPlanSaved: () => Promise<unknown>; preferredSpace: string; onSelect: (spaceId: string) => void;
}) {
  const location = usePracticeLocation(uid);
  const [selected, setSelected] = useState(preferredSpace);
  useEffect(() => { setSelected((current) => spaces.some((space) => space.id === current) ? current : spaces.find((space) => space.id === preferredSpace)?.id ?? spaces[0]?.id ?? ""); }, [spaces, preferredSpace]);
  const space = spaces.find((item) => item.id === selected);
  const canEdit = !!space && ["manager", "supervisor"].includes(space.role);
  const saved = space?.startPlan ?? null;
  const [stage, setStage] = useState("");
  const [focus, setFocus] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  useEffect(() => { setStage(saved?.stage ?? ""); setFocus(saved?.focus ?? []); }, [selected, saved?.stage, saved?.focus?.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMessage(""); }, [selected]);

  const [drives, setDrives] = useState<Drive[]>([]);
  const [drivesState, setDrivesState] = useState<"loading" | "ready" | "error">("loading");
  const [hasSupervisor, setHasSupervisor] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    setDrives([]); setHasSupervisor(null);
    if (!selected) return;
    setDrivesState("loading");
    (async () => {
      try {
        const all: Drive[] = [];
        let cursor: Parameters<typeof readSharedDrives>[2] = null, pages = 0;
        do { const result = await readSharedDrives(uid, selected, cursor); all.push(...(result.drives as Drive[])); cursor = result.cursor as typeof cursor; pages += 1; } while (cursor && pages < MAX_PAGES && current);
        if (current) { setDrives(all); setDrivesState("ready"); }
      } catch { if (current) setDrivesState("error"); }
    })();
    // Only the managing supervisor can list who else is in the space.
    if (space?.role === "manager") readSharedMembers(uid, selected).then((members: { role: string }[]) => { if (current) setHasSupervisor(members.some((member) => member.role === "supervisor")); }).catch(() => { /* step shown without a tick */ });
    return () => { current = false; };
  }, [uid, selected, space?.role]);

  const plan = canEdit ? { stage, focus } : { stage: saved?.stage ?? "", focus: saved?.focus ?? [] };
  const ideas = useMemo(() => nextDriveIdeas({ stage: plan.stage, focus: plan.focus, drives }), [plan.stage, plan.focus.join("|"), drives]); // eslint-disable-line react-hooks/exhaustive-deps
  const unsaved = canEdit && (stage !== (saved?.stage ?? "") || !sameList(focus, saved?.focus ?? []));
  const learnerName = space?.learnerName ?? "your learner";
  const firstSkill = ideas.skills.find((item) => PRACTICE_SKILLS.includes(item));

  function toggleFocus(item: string) {
    setMessage("");
    setFocus((current) => current.includes(item) ? current.filter((value) => value !== item) : current.length >= MAX_FOCUS ? current : FOCUS_CHOICES.filter((value) => value === item || current.includes(value)));
  }
  function save() {
    if (!space) return;
    const spaceId = space.id;
    setMessage("");
    void run(async () => {
      const result = await sharedAccessRequest(uid, "setStartPlan", { spaceId, stage, focus: JSON.stringify(focus) });
      await onPlanSaved();
      setMessage(result.cleared ? "Starting point cleared." : `Saved. Everyone in ${learnerName}'s space sees these suggestions.`);
    });
  }

  return <div className="space-y-5" aria-label="Where to start">
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-r from-[#0C7A8D] to-[#12B5C9] px-5 py-5 text-white">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-white/80" style={mono}><Compass size={13} aria-hidden="true" />Where to start</p>
        <h2 className="mt-1 text-xl font-bold" style={heading}>{space?.role === "learner" ? "Ideas to try with your supervisor" : "A few ideas to get going"}</h2>
        <p className="mt-1 max-w-2xl text-sm text-white/85">Use what helps and skip what doesn't. Every family goes at its own pace, and you can come back here any time.</p>
      </div>
      {spaces.length > 1 && <div className="flex flex-wrap items-center gap-2 px-5 py-3" role="group" aria-label="Choose a learner">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" style={mono}>Learner</span>
        {spaces.map((item) => <button key={item.id} type="button" aria-pressed={item.id === selected} disabled={blocked} onClick={() => { setSelected(item.id); onSelect(item.id); }} className={`rounded-md border px-2.5 py-1 text-xs font-medium ${item.id === selected ? "border-[#0C7A8D] bg-[#0C7A8D] text-white" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>{item.learnerName}</button>)}
      </div>}
    </Card>
    {message && <p role="status" className="rounded-lg bg-[#E4EFF2] p-3 text-sm text-[#095969]">{message}</p>}

    {!spaces.length && <Card className="p-5" aria-label="Add your learner">
      <h2 className="text-base font-bold" style={heading}>First, add your learner</h2>
      <p className="mt-1 text-sm text-muted-foreground">A learner space keeps one learner's routes, drives and notes together. You can invite other trusted adults and the learner afterwards.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={primaryButton} onClick={() => onNavigate("shared")}>Add a learner</button><button type="button" className={ghostButton} onClick={() => onNavigate("requirements")}>Read state requirements</button></div>
      <p className="mt-3 text-xs text-muted-foreground">Were you invited? Open the invitation link you were sent, or paste it under People &amp; access.</p>
    </Card>}

    {space && <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <Card aria-label="Starting point">
        <CardHeader divided title={`About ${learnerName}`} subtitle={canEdit ? "Shared with everyone in this learner's space" : "Set by a supervisor"} />
        <div className="space-y-5 p-5">
          {canEdit ? <>
            <fieldset>
              <legend className="text-sm font-semibold">How much has {learnerName} driven?</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">{START_STAGES.map((item) => <label key={item.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-sm transition-colors ${stage === item.id ? "border-[#0C7A8D] bg-[#F4FAFB]" : "border-border hover:border-[#0C7A8D]/40"}`}>
                <input type="radio" name={`stage-${space.id}`} value={item.id} checked={stage === item.id} onChange={() => { setStage(item.id); setMessage(""); }} className="accent-[#0C7A8D]" />{item.answer}
              </label>)}</div>
              {stage && <button type="button" className="mt-2 text-xs text-muted-foreground underline" onClick={() => setStage("")}>Not sure. Clear this answer.</button>}
            </fieldset>
            <fieldset>
              <legend className="text-sm font-semibold">Anything you'd like to focus on? <span className="font-normal text-muted-foreground">(optional, up to {MAX_FOCUS})</span></legend>
              <div className="mt-2 flex flex-wrap gap-1.5">{FOCUS_CHOICES.map((item) => <button key={item} type="button" aria-pressed={focus.includes(item)} disabled={!focus.includes(item) && focus.length >= MAX_FOCUS} onClick={() => toggleFocus(item)} className={`rounded-md border px-2 py-0.5 text-xs font-medium disabled:opacity-40 ${focus.includes(item) ? "border-[#0C7A8D] bg-[#0C7A8D] text-white" : "border-border bg-card text-muted-foreground hover:text-foreground"}`} style={mono}>{item}</button>)}</div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3"><button type="button" className={primaryButton} disabled={blocked || !unsaved} onClick={save}>Save starting point</button>{unsaved && <span className="text-xs text-muted-foreground">Not saved yet: the ideas below already reflect your answers.</span>}</div>
          </> : <div className="text-sm">
            {saved?.stage ? <p>Starting point: <strong>{START_STAGES.find((item) => item.id === saved.stage)?.summary}</strong></p> : <p className="text-muted-foreground">No starting point has been chosen yet. Here are ideas for an early drive; your supervisor can tailor them.</p>}
            {saved?.focus?.length ? <p className="mt-2 flex flex-wrap items-center gap-1.5">Focusing on: {saved.focus.map((item) => <SkillTag key={item} label={item} />)}</p> : null}
          </div>}
          <div>
            <p className="text-sm font-semibold">Where do you usually practise?</p>
            <div className="mt-2"><LocationPicker uid={uid} /></div>
          </div>
        </div>
      </Card>

      <div className="space-y-5">
        <Card aria-label="Next three steps">
          <CardHeader divided title="Your next three steps" subtitle={ideas.chosen ? ideas.stage.summary : "Answer the question on the left to tailor these"} />
          <ol className="space-y-5 p-5">
            <li>
              <h3 className="text-sm font-bold" style={heading}>1. Get set up</h3>
              <ul className="mt-2 space-y-1.5">
                <Step done>A learner space for {learnerName}</Step>
                {space.role === "manager" && <Step done={hasSupervisor === true}><button type="button" className={link} onClick={() => onNavigate("shared")}>Invite another supervisor</button> <span className="text-muted-foreground">(optional): another trusted adult who rides along</span></Step>}
                {(() => { const rule = ruleFor(space.practiceState); return rule
                  ? <Step><button type="button" className={link} onClick={() => onNavigate("requirements")}>Read {rule.name}'s requirements</button> <span className="text-muted-foreground">{rule.hours} supervised hours, including {rule.nightHours} at night</span></Step>
                  : <Step>Check your state's licensing agency for its practice requirements <span className="text-muted-foreground">(DriveReady covers Georgia and South Carolina so far)</span></Step>; })()}
                <Step done={!!location}>Tell us where you practise, to find routes nearby</Step>
              </ul>
            </li>
            <li>
              <h3 className="text-sm font-bold" style={heading}>2. Try this next drive</h3>
              <div className="mt-2 rounded-xl border border-[#0C7A8D]/20 bg-[#F4FAFB] p-4">
                <p className="text-sm"><strong>{ideas.stage.place}</strong> · {ideas.stage.minutes}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{ideas.stage.when}</p>
                <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" style={mono}>Skills to try</p>
                <div className="mt-1 flex flex-wrap gap-1.5">{ideas.skills.map((item) => <SkillTag key={item} label={item} />)}</div>
                <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" style={mono}>Conditions</p>
                <div className="mt-1 flex flex-wrap gap-1.5">{ideas.conditions.map((item) => <SkillTag key={item} label={item} />)}</div>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{ideas.stage.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className={primaryButton} onClick={() => onFindRoutes({ skill: firstSkill, sort: ideas.stage.communityLevel ? "easiest" : "newest", nearby: !!location })}><MapIcon size={14} aria-hidden="true" /> Find a community route</button>
                  {canEdit || space.role === "learner" ? <button type="button" className={ghostButton} onClick={() => onNavigate("routes")}><RouteIcon size={14} aria-hidden="true" /> {space.role === "learner" ? "Suggest a route" : "Draw your own"}</button> : null}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Community routes are shared by other families{location ? `; we'll look near ${location.label} first` : ""}. They aren't checked for safety, so look at a route on the map before you go.</p>
              </div>
            </li>
            <li>
              <h3 className="text-sm font-bold" style={heading}>3. Before and after the drive</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>Talk through the route and the skills to try before starting the car.</li>
                <li>The supervisor or a passenger runs the <button type="button" className={link} onClick={() => onNavigate("dashboard")}><Timer size={12} className="inline" aria-hidden="true" /> drive timer</button>. The driver never touches the phone.</li>
                <li>Afterwards, log the drive and talk about one thing that went well and one thing to try next time.</li>
              </ul>
            </li>
          </ol>
        </Card>

        {drivesState === "ready" && ideas.driveCount > 0 && <Card aria-label="Not practised yet">
          <CardHeader title="Not practised yet" subtitle={`From ${ideas.driveCount} logged ${ideas.driveCount === 1 ? "drive" : "drives"}, for this starting point and earlier ones`} />
          <div className="px-5 pb-5">{ideas.notYet.skills.length + ideas.notYet.conditions.length ? <div className="flex flex-wrap gap-1.5">{[...ideas.notYet.skills, ...ideas.notYet.conditions].map((item) => <SkillTag key={item} label={item} muted />)}</div> : <p className="text-sm text-muted-foreground">Everything suggested so far has been practised at least once. Repeating skills in new places still helps.</p>}</div>
        </Card>}
        {drivesState === "error" && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Could not load this learner's drives, so the suggestions don't include what's been practised.</p>}
      </div>
    </div>}
    <p className="text-xs text-muted-foreground">These are suggestions from DriveReady, not a required plan, a lesson sequence or a check of whether {spaces.length ? learnerName : "a learner"} is ready to drive. Follow your state's rules and your own judgment.</p>
  </div>;
}
