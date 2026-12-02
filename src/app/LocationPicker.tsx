import { useEffect, useState } from "react";
import { LocateFixed, MapPin } from "lucide-react";
import { currentDeviceLocation, forgetPracticeLocation, loadPracticeLocation, lookUpPlace, savePracticeLocation } from "./practiceLocation";
import { ghostButton, primaryButton } from "./design";

export type PracticeLocation = { label: string; lat: number; lng: number };

/** The saved practice location for this account in this browser, kept in sync across the page. */
export function usePracticeLocation(uid: string) {
  const [location, setLocation] = useState<PracticeLocation | null>(() => loadPracticeLocation(uid));
  useEffect(() => {
    setLocation(loadPracticeLocation(uid));
    const changed = (event: Event) => { if ((event as CustomEvent).detail === uid) setLocation(loadPracticeLocation(uid)); };
    window.addEventListener("driveready-location", changed);
    return () => window.removeEventListener("driveready-location", changed);
  }, [uid]);
  return location;
}

const field = "min-w-0 flex-1 rounded-xl border border-border bg-background px-3.5 py-2 text-sm outline-none transition-all focus:border-[#0C7A8D] focus:ring-2 focus:ring-[#0C7A8D]/15";

// Asks where the family usually practises. Rounded to about 1 km, kept in this browser.
export default function PracticeLocationPicker({ uid, onSaved }: { uid: string; onSaved?: (location: PracticeLocation) => void }) {
  const location = usePracticeLocation(uid);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "working">("idle");
  const [error, setError] = useState("");
  async function choose(find: () => Promise<PracticeLocation>) {
    setState("working"); setError("");
    try { const saved = savePracticeLocation(uid, await find()); setEditing(false); setText(""); onSaved?.(saved); }
    catch (problem) { setError((problem as Error).message || "Could not find that place."); }
    finally { setState("idle"); }
  }
  if (location && !editing) return <div className="flex flex-wrap items-center gap-2 text-sm">
    <MapPin size={15} className="text-[#0C7A8D]" aria-hidden="true" /><span>Practising around <strong>{location.label}</strong></span>
    <button type="button" className="text-xs text-[#0C7A8D] underline" onClick={() => setEditing(true)}>Change</button>
    <button type="button" className="text-xs text-muted-foreground underline" onClick={() => forgetPracticeLocation(uid)}>Forget</button>
  </div>;
  return <form className="space-y-2" aria-label="Practice location" onSubmit={(event) => { event.preventDefault(); void choose(() => lookUpPlace(text)); }}>
    <div className="flex flex-wrap gap-2">
      <label className="sr-only" htmlFor={`place-${uid}`}>Town, city or ZIP code</label>
      <input id={`place-${uid}`} className={field} value={text} maxLength={80} placeholder="Town, city or ZIP code" autoComplete="postal-code" onChange={(event) => setText(event.target.value)} />
      <button type="submit" className={primaryButton} disabled={state === "working" || text.trim().length < 2}>Look up</button>
      <button type="button" className={ghostButton} disabled={state === "working"} onClick={() => void choose(currentDeviceLocation)}><LocateFixed size={14} aria-hidden="true" /> Use my location</button>
      {location && <button type="button" className={ghostButton} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>}
    </div>
    {error && <p role="status" className="text-xs text-amber-900">{error}</p>}
    <p className="text-xs text-muted-foreground">Used only to find community routes nearby. It's rounded to about a kilometre and saved in this browser, not with your learner's information.</p>
  </form>;
}
