import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { closeLoop, insertPoint, isLoop, movePoint, removePoint, routeEnds } from "./routeShape";
import { confirmDialog } from "./ConfirmDialog";
import type { DocumentSnapshot } from "firebase/firestore";
import { readSharedRoutes, sharedAccessRequest } from "./sharedClient";
import RouteMap, { type RoutePoint } from "./RouteMap";
import { decodeRoutePolyline } from "./routePolyline";
import { followRoads } from "./followRoads";
import { routeStatus } from "./routeStatus";
import { PracticeChoices } from "./PracticeChoices";
import { PRACTICE_CONDITIONS, PRACTICE_SKILLS } from "./practiceData";
import { ChevronDown, Globe2, Map as MapIcon, Navigation, Pencil, Plus } from "lucide-react";
import { Badge, Card, CardHeader, RouteSketch, dangerButton, ghostButton, heading, mono, primaryButton } from "./design";

function StatusBadge({ status }: { status: string }) {
  if (status === "proposed") return <span className="inline-block rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800" style={mono}>Awaiting approval</span>;
  if (status === "declined") return <span className="inline-block rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700" style={mono}>Not approved</span>;
  return null;
}

type Space = { id: string; learnerName: string; role: string };
type Route = { id: string; name: string; start: string; destination: string; geometry?: RoutePoint[]; roadPolyline?: string; createdByUid?: string; status?: string; declineReason?: string; publicRouteId?: string; revision?: number; sourcePublicRouteId?: string; sourceName?: string; basedOnName?: string };
type Draft = { spaceId: string; operationId: string; name: string; start: string; destination: string; geometry: string; roadPolyline: string; routeId?: string; expectedRevision?: string; updatePublic?: "yes" | "no" };
type Editing = { routeId: string; name: string; revision: number; publicRouteId?: string; communityName?: string };
const field = "w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm font-normal outline-none transition-all focus:border-[#0B6E4F] focus:ring-2 focus:ring-[#0B6E4F]/15";
const button = "rounded-lg border border-border bg-card px-3 py-2 text-sm disabled:opacity-50";

export default function SharedRoutes({ uid, spaces, blocked, run, createRequest, onCreated, onDeleted, activePage, refreshKey = 0, spaceId = "", onSelectSpace, onGuard }: { refreshKey?: number; spaceId?: string; onSelectSpace?: (spaceId: string) => void; onGuard?: (state: { dirty: boolean; locked: boolean }) => void; uid: string; spaces: Space[]; blocked: boolean; run: (action: () => Promise<void>) => Promise<void>; createRequest: { spaceId: string; nonce: string } | null; onCreated: (spaceId: string, routeId: string) => void; onDeleted?: () => void; activePage: boolean }) {
  const [selected, setSelected] = useState("");
  const [routes, setRoutes] = useState<Route[]>([]);
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const [error, setError] = useState(false);
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [destination, setDestination] = useState("");
  const [points, setPointsState] = useState<RoutePoint[]>([]);
  // The latest points, so quick clicks in a row each build on the one before.
  const pointsRef = useRef<RoutePoint[]>([]);
  const setPoints = (next: RoutePoint[] | ((existing: RoutePoint[]) => RoutePoint[])) => { pointsRef.current = typeof next === "function" ? next(pointsRef.current) : next; setPointsState(pointsRef.current); };
  const [roadPolyline, setRoadPolyline] = useState("");
  const [routing, setRouting] = useState(false);
  const [routingMessage, setRoutingMessage] = useState("");
  const routeRequest = useRef<AbortController | null>(null);
  const routeRequestVersion = useRef(0);
  const lastRouteRequest = useRef(0);
  const roadPath = useMemo(() => roadPolyline ? decodeRoutePolyline(roadPolyline) : undefined, [roadPolyline]);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [pending, setPending] = useState<Draft | null>(null);
  const pendingRef = useRef<Draft | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const alive = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const createCard = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState("");
  // The saved route being changed in the drawing form, if any.
  const [editing, setEditing] = useState<Editing | null>(null);
  const [updatePublic, setUpdatePublic] = useState(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current += 1; routeRequestVersion.current += 1; routeRequest.current?.abort(); }; }, []);
  useEffect(() => { setSelected((current) => spaces.some((space) => space.id === current) ? current : (pendingRef.current ? "" : spaces.some((space) => space.id === spaceId) ? spaceId : spaces[0]?.id ?? "")); }, [spaces]); // eslint-disable-line react-hooks/exhaustive-deps
  // The learner chosen in the top bar (which asks before discarding an unfinished route).
  useEffect(() => {
    if (!spaceId || spaceId === selected || pendingRef.current || !spaces.some((item) => item.id === spaceId)) return;
    generation.current += 1; setRoutes([]); setCursor(null); setActiveId(""); setSelected(spaceId); setMessage(""); if (editing) clearForm();
  }, [spaceId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!createRequest) return;
    if (pendingRef.current) { setMessage("Finish or discard the pending route save first."); return; }
    if (editing) clearForm();
    const switchTo = () => { setSelected(createRequest.spaceId); onSelectSpace?.(createRequest.spaceId); nameInput.current?.focus(); };
    if (selected !== createRequest.spaceId && (name || start || destination || points.length)) {
      void confirmDialog({ title: "Move the unfinished route?", message: "It will move to the selected learner’s space.", confirmLabel: "Move route" }).then((ok) => { if (ok && alive.current) switchTo(); });
      return;
    }
    switchTo();
  }, [createRequest]);
  useEffect(() => { if (createRequest && selected === createRequest.spaceId) nameInput.current?.focus(); }, [createRequest, selected]);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setRoutes([]); setCursor(null); setError(false); loadingMoreRef.current = false; setLoadingMore(false);
    if (!selected) return;
    try {
      const result = await readSharedRoutes(uid, selected);
      if (alive.current && request === generation.current) { setRoutes(result.routes as Route[]); setCursor(result.cursor); }
    } catch { if (alive.current && request === generation.current) setError(true); }
  }, [uid, selected]);
  useEffect(() => { void refresh(); }, [refresh]);
  // Coming back to the page quietly picks up routes added, approved or deleted elsewhere.
  useEffect(() => {
    if (!refreshKey || !activePage || !selected || loadingMoreRef.current) return;
    const request = ++generation.current;
    readSharedRoutes(uid, selected).then((result) => { if (alive.current && request === generation.current) { setRoutes(result.routes as Route[]); setCursor(result.cursor); setError(false); } }).catch(() => { /* keep the list shown */ });
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  async function loadMore() {
    if (!cursor || !selected || blocked || loadingMoreRef.current) return;
    const request = generation.current;
    loadingMoreRef.current = true; setLoadingMore(true); setError(false);
    try {
      const result = await readSharedRoutes(uid, selected, cursor);
      if (alive.current && request === generation.current) {
        setRoutes((existing) => [...existing, ...(result.routes as Route[]).filter((route) => !existing.some((item) => item.id === route.id))]);
        setCursor(result.cursor);
      }
    } catch {
      if (alive.current && request === generation.current) { setRoutes([]); setCursor(null); setError(true); }
    } finally {
      if (alive.current && request === generation.current) { loadingMoreRef.current = false; setLoadingMore(false); }
    }
  }
  const space = spaces.find((item) => item.id === selected);
  const routeDirty = !!(editing || name || start || destination || points.length);
  useEffect(() => { onGuard?.({ dirty: routeDirty, locked: !!pending }); }, [routeDirty, pending, onGuard]);
  const canCreate = space && ["manager", "supervisor", "learner"].includes(space.role);
  const isLearner = space?.role === "learner";
  const isManager = space?.role === "manager";
  const awaiting = routes.filter((route) => routeStatus(route) === "proposed");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [sharing, setSharing] = useState<{ routeId: string; name: string; area: string; description: string; skills: string[]; conditions: string[]; confirmed: boolean } | null>(null);
  function changePoints(update: (existing: RoutePoint[]) => RoutePoint[], announce = true) {
    routeRequestVersion.current += 1; routeRequest.current?.abort(); routeRequest.current = null;
    setRouting(false); setRoadPolyline(""); setRoutingMessage(announce && (roadPolyline || routing) ? "Points changed. Find roads again before saving." : ""); setPoints(update);
  }
  async function findRoadRoute(target: RoutePoint[] = pointsRef.current) {
    if (blocked || pendingRef.current || target.length < 2) return;
    if (Date.now() - lastRouteRequest.current < 1000) { setRoutingMessage("Wait a moment before trying again."); return; }
    lastRouteRequest.current = Date.now();
    const version = ++routeRequestVersion.current, controller = new AbortController();
    routeRequest.current?.abort();
    routeRequest.current = controller; setRouting(true); setRoadPolyline(""); setRoutingMessage("");
    try {
      const result = await followRoads(target, controller.signal);
      if (alive.current && version === routeRequestVersion.current) {
        // Pins move onto the road the line follows.
        if (result.snapped) setPoints(result.snapped);
        setRoadPolyline(result.encoded); setRoutingMessage("Road route found. Drag a pin, or click the line to add one, to fine-tune it. Then save the route.");
      }
    } catch (failure) {
      if (alive.current && version === routeRequestVersion.current && !controller.signal.aborted) setRoutingMessage(failure instanceof Error && failure.name !== "TypeError" && failure.message ? failure.message : "Could not reach the road routing service. Check your connection and try again.");
    } finally { if (alive.current && version === routeRequestVersion.current) { setRouting(false); routeRequest.current = null; } }
  }
  // Edits after roads were found keep following roads: the route is found again shortly
  // after the last change (the routing service allows about one request a second).
  const rerouteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (rerouteTimer.current) clearTimeout(rerouteTimer.current); }, []);
  function editPoints(update: (existing: RoutePoint[]) => RoutePoint[]) {
    if (blocked || pendingRef.current) return;
    const current = pointsRef.current, next = update(current);
    if (next === current || next.length > 50) return;
    const following = !!roadPolyline || !!rerouteTimer.current;
    if (rerouteTimer.current) { clearTimeout(rerouteTimer.current); rerouteTimer.current = null; }
    changePoints(() => next, !following);
    if (following && next.length >= 2) {
      setRoutingMessage("Updating the road route…");
      const wait = Math.max(0, 1000 - (Date.now() - lastRouteRequest.current)) + 400;
      rerouteTimer.current = setTimeout(() => { rerouteTimer.current = null; void findRoadRoute(next); }, wait);
    }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (blocked || routing || !selected || !canCreate) return;
    if (!pendingRef.current && (points.length < 2 || points.every((point) => point.lat === points[0].lat && point.lng === points[0].lng))) { setMessage("Choose at least two different points on the map."); return; }
    if (!pendingRef.current && !roadPolyline) { setMessage(""); void findRoadRoute(); return; }
    const draft: Draft = pendingRef.current ?? { spaceId: selected, operationId: crypto.randomUUID(), name, start: start.trim(), destination: isLoop(points) ? "" : destination.trim(), geometry: JSON.stringify(points), roadPolyline,
      ...(editing ? { routeId: editing.routeId, expectedRevision: String(editing.revision), updatePublic: editing.publicRouteId && isManager && updatePublic ? "yes" : "no" } : {}) };
    pendingRef.current = draft; setPending(draft); setMessage(""); setDiscarding(false);
    void run(async () => {
      const result = await sharedAccessRequest(uid, draft.routeId ? "editRoute" : "createRoute", draft);
      pendingRef.current = null; setPending(null); clearForm(); setActiveId(draft.routeId ?? "");
      await refresh();
      if (!alive.current) return;
      if (draft.routeId) setMessage(result.status === "proposed" ? "Changes sent for approval. The managing supervisor will review the route before it can be used for a drive again." : result.publicUpdated ? "Changes saved. The community version is updated too." : "Changes saved.");
      else { setMessage(result.status === "proposed" ? "Route sent for approval. The managing supervisor will review it before it can be used for a drive." : "Shared route saved."); if (result.status !== "proposed") onCreated(draft.spaceId, result.routeId); }
    });
  }
  function clearForm() {
    if (rerouteTimer.current) { clearTimeout(rerouteTimer.current); rerouteTimer.current = null; }
    setEditing(null); setUpdatePublic(true); setName(""); setStart(""); setDestination(""); changePoints(() => [], false); setLatitude(""); setLongitude("");
  }
  // Loads a saved route into the drawing form. It keeps following roads, so moving a
  // pin finds the road route again.
  async function startEdit(route: Route) {
    if (blocked || pendingRef.current) return;
    if (editing?.routeId !== route.id && (editing || name || start || destination || points.length) && !(await confirmDialog({ title: "Discard the unfinished route?", message: "The route in the drawing form hasn’t been saved. Editing this one replaces it.", confirmLabel: "Discard and edit" }))) return;
    if (!alive.current) return;
    clearForm();
    setEditing({ routeId: route.id, name: route.name, revision: route.revision ?? 0, publicRouteId: route.publicRouteId, communityName: route.sourcePublicRouteId ? route.sourceName || route.name : undefined });
    setName(route.name); setStart(route.start ?? ""); setDestination(route.destination ?? "");
    changePoints(() => Array.isArray(route.geometry) ? route.geometry.map(({ lat, lng }) => ({ lat, lng })) : [], false);
    setRoadPolyline(route.roadPolyline ?? ""); setRoutingMessage(""); setMessage(""); setActiveId(route.id);
    createCard.current?.scrollIntoView({ behavior: "smooth", block: "start" }); nameInput.current?.focus({ preventScroll: true });
  }
  async function cancelEdit() {
    if (blocked || pendingRef.current) return;
    if (await confirmDialog({ title: "Stop editing?", message: `Changes to “${editing?.name}” won’t be saved.`, confirmLabel: "Stop editing" }) && alive.current) clearForm();
  }
  async function removeRoute(route: Route) {
    if (blocked || pending || !(await confirmDialog({ title: `Delete “${route.name}”?`, message: "Drives already logged on it keep their copy of the route. This can’t be undone.", confirmLabel: "Delete route", danger: true }))) return;
    setMessage("");
    void run(async () => {
      await sharedAccessRequest(uid, "deleteRoute", { spaceId: selected, routeId: route.id });
      if (!alive.current) return;
      if (editing?.routeId === route.id) clearForm();
      setActiveId("");
      await refresh();
      onDeleted?.();
      if (alive.current) setMessage("Route deleted.");
    });
  }
  function reviewRoute(route: Route, decision: "approve" | "decline") {
    if (blocked || pending) return;
    setMessage("");
    const reason = (reasons[route.id] ?? "").trim();
    void run(async () => {
      await sharedAccessRequest(uid, "reviewRoute", { spaceId: selected, routeId: route.id, decision, ...(decision === "decline" && reason ? { reason } : {}) });
      if (!alive.current) return;
      await refresh();
      onDeleted?.();
      if (alive.current) setMessage(decision === "approve" ? `“${route.name}” approved. It can now be used to log drives.` : `“${route.name}” was not approved. The learner can see your reason.`);
    });
  }
  function publish(route: Route) {
    if (!sharing || sharing.routeId !== route.id || blocked || pending) return;
    const form = sharing;
    setMessage("");
    void run(async () => {
      await sharedAccessRequest(uid, "publishRoute", { spaceId: selected, routeId: route.id, name: form.name.trim(), area: form.area.trim(), description: form.description.trim(), practicedSkills: JSON.stringify(form.skills), practicedConditions: JSON.stringify(form.conditions), confirmPrivacy: form.confirmed ? "yes" : "no" });
      if (!alive.current) return;
      setSharing(null);
      await refresh();
      if (alive.current) setMessage(`“${form.name.trim()}” is now in the community library.`);
    });
  }
  async function unpublish(route: Route) {
    if (blocked || pending || !(await confirmDialog({ title: `Stop sharing “${route.name}”?`, message: "It will disappear from the community library. Families who already saved it keep their copy.", confirmLabel: "Stop sharing", danger: true }))) return;
    setMessage("");
    void run(async () => {
      await sharedAccessRequest(uid, "unpublishRoute", { spaceId: selected, routeId: route.id });
      if (!alive.current) return;
      await refresh();
      if (alive.current) setMessage(`“${route.name}” is no longer shared.`);
    });
  }
  const activeRoute = routes.find((route) => route.id === activeId) ?? routes[0];
  const activePath = useMemo(() => { try { return activeRoute?.roadPolyline ? decodeRoutePolyline(activeRoute.roadPolyline) : undefined; } catch { return undefined; } }, [activeRoute?.roadPolyline]);
  const activePoints = Array.isArray(activeRoute?.geometry) && activeRoute.geometry.length >= 2 ? activeRoute.geometry : null;
  const previewing = !!sharing && sharing.routeId === activeRoute?.id && !!activePath;
  if (!spaces.length && !pending) return null;
  return <section className="space-y-5 text-sm" aria-label="Shared routes">
    <h4 className="sr-only">Shared routes</h4>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground" style={mono}>{routes.length}{cursor ? "+" : ""} {routes.length === 1 ? "route" : "routes"}</span>{canCreate && <button type="button" className={primaryButton} disabled={blocked || !!pending} onClick={() => { if (editing) { void cancelEdit(); return; } createCard.current?.scrollIntoView({ behavior: "smooth", block: "start" }); nameInput.current?.focus({ preventScroll: true }); }}><Plus size={15} aria-hidden="true" /> {isLearner ? "Suggest a route" : "New route"}</button>}</div>
    </div>

    {isManager && awaiting.length > 0 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>{awaiting.length === 1 ? "1 route is" : `${awaiting.length} routes are`} waiting for your approval.</strong> {space?.learnerName} suggested {awaiting.length === 1 ? "it" : "them"}; open {awaiting.length === 1 ? "it" : "each one"} below to approve or decline.</p>}
    <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
      <Card className="flex min-w-0 flex-col overflow-hidden">
        <CardHeader divided title="Saved routes" subtitle={`Private to ${space?.learnerName ?? "this learner"}’s space`} />
        {error && <p role="status" className="px-5 pt-4">Could not load shared routes. Check access and refresh.</p>}
        {cursor && <p className="px-5 pt-4 text-xs text-muted-foreground">More routes are available.</p>}
        {space && !routes.length && !error && <p className="p-5 text-muted-foreground">No saved routes yet.{canCreate ? " Draw one on the map below." : ""}</p>}
        {space && <ul aria-label="Shared routes" className="max-h-[520px] space-y-2 overflow-y-auto p-3">{routes.map((route) => {
          const isActive = route.id === activeRoute?.id;
          return <li key={route.id}><details className={`group rounded-xl border transition-all duration-150 ${isActive ? "border-[#0B6E4F]/40 bg-[#F2F7F4] shadow-[inset_3px_0_0_#0B6E4F]" : "border-border hover:border-[#0B6E4F]/25 hover:bg-muted/40"}`} onToggle={(event) => { if (event.currentTarget.open) setActiveId(route.id); }}>
            <summary className="flex cursor-pointer list-none items-start gap-3 p-3 [&::-webkit-details-marker]:hidden" onClick={() => setActiveId(route.id)}>
              <RouteSketch geometry={route.geometry} roadPolyline={route.roadPolyline} width={72} height={52} label={`${route.name} route shape`} />
              <span className="min-w-0 flex-1"><strong className="block break-words text-sm text-foreground" style={heading}>{route.name}</strong><span className="mt-0.5 block break-words text-xs text-muted-foreground">{routeEnds(route)}</span><span className="mt-1.5 flex flex-wrap gap-1"><span className="inline-block rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground" style={mono}>{route.roadPolyline ? "Follows roads" : Array.isArray(route.geometry) ? "Drawn points" : "No map"}</span><StatusBadge status={routeStatus(route)} />{route.publicRouteId && <span className="inline-flex items-center gap-1 rounded-md border border-[#0B6E4F]/20 bg-[#E2EEE8] px-1.5 py-0.5 text-[10px] font-semibold text-[#0B6E4F]" style={mono}><Globe2 size={10} aria-hidden="true" />Shared publicly</span>}</span></span>
              <ChevronDown size={16} className="mt-1 flex-shrink-0 text-[#0B6E4F] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-1.5 border-t border-border px-3 py-2.5 text-xs">
              {route.sourcePublicRouteId && <p className="text-[#08523B]">Saved from the community. Editing the line makes it your own version; the community route doesn’t change.</p>}
              {route.basedOnName && <p className="text-[#08523B]">Your version of “{route.basedOnName}” from the community.</p>}
              {route.start || route.destination ? <>{route.start && <p><strong>Start:</strong> {route.start}</p>}{route.destination && <p><strong>Destination:</strong> {route.destination}</p>}</> : <p>{routeEnds(route)}</p>}
              <p className="text-muted-foreground">{route.roadPolyline ? <>Suggested road route by <a className="underline" href="https://project-osrm.org/" target="_blank" rel="noopener noreferrer">OSRM</a>. Review before use; this is not turn-by-turn navigation.</> : Array.isArray(route.geometry) ? "Drawn route: lines connect the selected points; this is not turn-by-turn navigation." : "This older route has no map points."}</p>
              {routeStatus(route) === "proposed" && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">{isManager ? "Suggested by the learner. Check it on the map, then approve it for practice or decline it." : isLearner ? "Waiting for the managing supervisor to approve it. It can be used for drives once approved." : "Suggested by the learner and waiting for the managing supervisor’s approval."}</p>}
              {routeStatus(route) === "declined" && <p className="rounded-lg bg-red-50 p-2 text-red-800">Not approved by the managing supervisor{route.declineReason ? `: “${route.declineReason}”` : "."}</p>}
              {isManager && routeStatus(route) !== "approved" && <div className="space-y-2 rounded-lg border border-border bg-card p-2">
                <button type="button" className={primaryButton} disabled={blocked || !!pending} onClick={() => reviewRoute(route, "approve")}>Approve route</button>
                {routeStatus(route) === "proposed" && <><label className="block font-medium">Reason if declining <span className="font-normal text-muted-foreground">(optional, the learner sees it)</span><input className={`${field} mt-1.5`} maxLength={300} value={reasons[route.id] ?? ""} disabled={blocked || !!pending} onChange={(event) => setReasons((current) => ({ ...current, [route.id]: event.target.value }))} /></label>
                <button type="button" className={dangerButton} disabled={blocked || !!pending} onClick={() => reviewRoute(route, "decline")}>Decline route</button></>}
              </div>}
              {isManager && routeStatus(route) === "approved" && route.roadPolyline && !route.sourcePublicRouteId && (route.publicRouteId
                ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#E2EEE8] p-2 text-[#08523B]"><Globe2 size={13} aria-hidden="true" /><span className="flex-1">Shared in the community library, without names or exact start and end points.</span><button type="button" className={ghostButton} disabled={blocked || !!pending} onClick={() => unpublish(route)}>Stop sharing</button></div>
                : sharing?.routeId === route.id
                  ? <form className="space-y-3 rounded-xl border border-[#0B6E4F]/30 bg-[#F2F7F4] p-3" aria-label="Share with the community" onSubmit={(event) => { event.preventDefault(); publish(route); }}>
                    <p className="text-sm font-bold" style={heading}>Share with the community</p>
                    <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground"><li>Any signed-in DriveReady family can see and save it.</li><li>{space?.learnerName}’s name and the start and destination descriptions are left out.</li><li>You can stop sharing at any time.</li></ul>
                    <label className="flex flex-col gap-1.5 font-medium">Public name<input className={`${field}`} maxLength={80} required value={sharing.name} onChange={(event) => setSharing({ ...sharing, name: event.target.value })} /></label>
                    <p className="-mt-2 text-[11px] text-muted-foreground">Avoid names like “Home to school”; describe the roads instead.</p>
                    <label className="flex flex-col gap-1.5 font-medium">General area<input className={`${field}`} maxLength={60} required placeholder="e.g. North Augusta" value={sharing.area} onChange={(event) => setSharing({ ...sharing, area: event.target.value })} /></label>
                    <label className="block font-medium">What’s it good for? <span className="font-normal text-muted-foreground">(optional)</span><textarea className={`${field} mt-1.5 min-h-16`} maxLength={300} value={sharing.description} onChange={(event) => setSharing({ ...sharing, description: event.target.value })} /></label>
                    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-amber-950" aria-label="Before you share">
                      <p className="font-semibold">Check the map before sharing</p>
                      <ul className="list-disc space-y-0.5 pl-4"><li>The whole line is shared, including where it starts and ends.</li><li>Share routes that start and end at a public place, such as a parking lot, park or store, not at home.</li><li>Make sure it doesn’t pass your home or school on a quiet street. If it does, draw a new route for sharing.</li></ul>
                    </div>
                    <PracticeChoices compact legend="Skills" choices={PRACTICE_SKILLS} selected={sharing.skills} onChange={(skills) => setSharing({ ...sharing, skills })} />
                    <PracticeChoices compact legend="Conditions" choices={PRACTICE_CONDITIONS} selected={sharing.conditions} onChange={(conditions) => setSharing({ ...sharing, conditions })} />
                    <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-amber-950"><input type="checkbox" className="mt-0.5 accent-[#0B6E4F]" checked={sharing.confirmed} onChange={(event) => setSharing({ ...sharing, confirmed: event.target.checked })} /><span>I’ve checked the map: this route doesn’t start, end or pass at our home, school or another private place.</span></label>
                    <div className="flex flex-wrap gap-2"><button className={primaryButton} disabled={blocked || !!pending || !sharing.confirmed}><Globe2 size={14} aria-hidden="true" />Share publicly</button><button type="button" className={ghostButton} onClick={() => setSharing(null)}>Cancel</button></div>
                  </form>
                  : <button type="button" className={ghostButton} disabled={blocked || !!pending} onClick={() => { setActiveId(route.id); setSharing({ routeId: route.id, name: route.name, area: "", description: "", skills: [], conditions: [], confirmed: false }); }}><Globe2 size={13} aria-hidden="true" />Share with the community…</button>)}
              {(space?.role === "manager" || route.createdByUid === uid) && <div className="flex flex-wrap gap-2 pt-1"><button type="button" className={ghostButton} disabled={blocked || !!pending || editing?.routeId === route.id} onClick={() => void startEdit(route)}><Pencil size={13} aria-hidden="true" />{editing?.routeId === route.id ? "Editing below" : "Edit route"}</button><button type="button" className={dangerButton} disabled={blocked || !!pending} onClick={() => removeRoute(route)}>Delete route</button></div>}
            </div>
          </details></li>;
        })}</ul>}
        {cursor && <div className="px-3 pb-3"><button type="button" className={`${button} w-full`} disabled={blocked || loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading routes…" : "Load more saved routes"}</button></div>}
      </Card>

      <Card className="flex min-w-0 flex-col overflow-hidden" aria-label="Selected route">
        <CardHeader divided title={previewing ? "Sharing preview" : activeRoute ? activeRoute.name : "Route map"} subtitle={previewing ? "Other families would see this whole line, start and end included." : activeRoute ? routeEnds(activeRoute) : "Select a saved route to see it here"} action={previewing ? <Badge>Not shared yet</Badge> : activeRoute?.roadPolyline ? <Badge>Follows roads</Badge> : undefined} />
        <div className="relative flex-1 p-3">
          {activePage && activePoints ? <RouteMap browse points={activePoints} path={activePath} heightClass="h-72 lg:h-[460px]" label={`${activeRoute!.name} on the map`} /> : <div className="flex h-72 flex-col items-center justify-center gap-2 rounded-xl bg-[#E2EEE8] text-[#0B6E4F] lg:h-[460px]"><MapIcon size={28} aria-hidden="true" /><span className="text-xs">{activeRoute ? "This older route has no map points." : "No route selected"}</span></div>}
          {activePoints && <div className="pointer-events-none absolute bottom-6 left-6 z-[500] rounded-xl border border-border bg-card/95 px-3 py-2 text-[11px] shadow-sm" style={mono}>{isLoop(activePoints) ? <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#0B6E4F]" />Loop start and end</span> : <><span className="mr-3 inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#0B6E4F]" />Start</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-[#262A2E] bg-[#F4C430]" />End</span></>}</div>}
        </div>
      </Card>
    </div>

    {canCreate && <Card className="overflow-hidden" aria-label="Create a route"><div ref={createCard} className="scroll-mt-4" />
      <CardHeader divided title={editing ? `Edit “${editing.name}”` : isLearner ? "Suggest a route" : "Create a route"} subtitle={editing ? (isLearner ? "Your managing supervisor approves the changes before the route can be used for a drive again." : "Drag pins, add or remove points, then save the changes. Drives already logged keep the route as it was.") : isLearner ? "Your managing supervisor approves it before it can be used for a drive. Points follow roads before saving." : `Saved to ${space?.learnerName ?? "this learner"}’s space. Points follow roads before saving.`} />
      <form className="grid gap-5 p-5 lg:grid-cols-[1fr_320px]" onSubmit={submit}>
        <h5 className="sr-only">{editing ? "Edit a route" : "Create a route"}</h5>
        <div className="min-w-0 space-y-3"><p className="text-sm text-muted-foreground">Click the map to add points in driving order. Drag the map to move around; that never adds a point. Drag a pin to move it, click the line to add a point in between, or select a pin to remove it.</p>{activePage && <RouteMap interactive points={points} path={roadPath} label="Route drawing map" onAddPoint={(point) => editPoints((existing) => existing.length < 50 ? [...existing, point] : existing)} onInsertPoint={(point) => editPoints((existing) => existing.length < 50 ? insertPoint(existing, point) : existing)} onMovePoint={(index, point) => editPoints((existing) => movePoint(existing, index, point))} onRemovePoint={(index) => editPoints((existing) => removePoint(existing, index))} />}<p className="text-xs text-muted-foreground">{roadPolyline ? "Suggested road route shown." : "Points connect in straight lines until roads are found."}</p><div className="flex flex-wrap items-center gap-2"><span className="mr-1 rounded-md bg-[#E2EEE8] px-2 py-1 text-xs font-semibold text-[#0B6E4F]" style={mono}>{(isLoop(points) ? points.length - 1 : points.length)} / 50 points{isLoop(points) ? ", loop" : ""}</span><button type="button" className={button} disabled={blocked || !!pending || !points.length} onClick={() => editPoints((existing) => existing.slice(0, -1))}>Undo point</button><button type="button" className={button} disabled={blocked || !!pending || points.length < 3 || points.length >= 50 || isLoop(points)} onClick={() => editPoints(closeLoop)}>{isLoop(points) ? "Loop closed" : "Close the loop"}</button><button type="button" className={button} disabled={blocked || !!pending || !points.length} onClick={() => { if (rerouteTimer.current) { clearTimeout(rerouteTimer.current); rerouteTimer.current = null; } changePoints(() => []); }}>Clear map</button><button type="button" className={`${button} border-[#0B6E4F]/40 font-semibold text-[#0B6E4F]`} disabled={blocked || !!pending || routing || points.length < 2} onClick={() => void findRoadRoute()}><Navigation size={13} className="mr-1 inline" aria-hidden="true" />{routing ? "Finding roads…" : "Follow roads"}</button></div><p className="text-xs text-muted-foreground">Finding roads or saving sends these points to the public OSRM demo. Use fictional places only. Review the result; it is not navigation.</p>{routingMessage && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${roadPolyline ? "bg-[#E2EEE8] text-[#08523B]" : "bg-amber-50 text-amber-900"}`}>{routingMessage}</p>}<details className="text-sm"><summary className="cursor-pointer text-[#0B6E4F]">Enter coordinates instead</summary><div className="mt-2 flex flex-wrap items-end gap-2"><label>Latitude<input type="number" step="any" min="-85" max="85" className={`${field} mt-1.5`} value={latitude} disabled={blocked || !!pending} onChange={(event) => setLatitude(event.target.value)} /></label><label>Longitude<input type="number" step="any" min="-180" max="180" className={`${field} mt-1.5`} value={longitude} disabled={blocked || !!pending} onChange={(event) => setLongitude(event.target.value)} /></label><button type="button" className={button} disabled={blocked || !!pending || points.length >= 50} onClick={() => { const lat = Number(latitude), lng = Number(longitude); if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -85 || lat > 85 || lng < -180 || lng > 180) { setMessage("Enter a valid latitude and longitude."); return; } changePoints((existing) => [...existing, { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) }]); setLatitude(""); setLongitude(""); setMessage(""); }}>Add point</button></div></details></div>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">Route name<input ref={nameInput} className={`${field}`} value={name} maxLength={80} required disabled={blocked || !!pending} onChange={(event) => setName(event.target.value)} /></label>
          <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
            <legend className="px-1 text-sm font-medium">Start and end <span className="font-normal text-muted-foreground">(optional)</span></legend>
            <p className="text-xs text-muted-foreground">Leave these blank for a loop or a route you can join anywhere.</p>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Start description<input className={`${field}`} value={start} maxLength={160} placeholder={isLoop(points) ? "Where the loop is easiest to join" : "A public place, e.g. the park entrance"} disabled={blocked || !!pending} onChange={(event) => setStart(event.target.value)} /></label>
            {!isLoop(points) && <label className="flex flex-col gap-1.5 text-sm font-medium">Destination description<input className={`${field}`} value={destination} maxLength={160} disabled={blocked || !!pending} onChange={(event) => setDestination(event.target.value)} /></label>}
          </fieldset>
          {editing?.communityName && <p className="rounded-xl border border-[#0B6E4F]/25 bg-[#F2F7F4] p-3 text-xs text-[#08523B]">This is your copy of “{editing.communityName}”. Changing the line makes it your own version, credited to the original. The community route doesn’t change.</p>}
          {editing?.publicRouteId && isManager && <label className="flex items-start gap-2 rounded-xl border border-[#0B6E4F]/25 bg-[#F2F7F4] p-3 text-xs"><input type="checkbox" className="mt-0.5 accent-[#0B6E4F]" checked={updatePublic} disabled={blocked || !!pending} onChange={(event) => setUpdatePublic(event.target.checked)} /><span><strong className="block text-sm">Also update the community version</strong>If the line changes, families see the new line marked as updated. Its ratings and tips stay, and families who already saved it keep their copy. Check that it still doesn’t start, end or pass at a private place.</span></label>}
          <ol className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
            <li className={points.length >= 2 ? "text-[#0B6E4F]" : ""}>{points.length >= 2 ? "✓" : "1."} Add at least two points</li>
            <li className={roadPolyline ? "text-[#0B6E4F]" : ""}>{roadPolyline ? "✓" : "2."} Follow roads and review the line</li>
            <li>3. {editing ? (isLearner ? "Send the changes for approval" : "Save the changes") : isLearner ? "Name it and send it for approval" : "Name it and save"}</li>
          </ol>
          <button className={`${primaryButton} justify-center`} disabled={blocked || routing}>{pending ? "Retry same route save" : editing ? (isLearner ? "Send changes for approval" : "Save changes") : isLearner ? "Send for approval" : "Save shared route"}</button>
          {editing && !pending && <button type="button" className={`${ghostButton} justify-center`} disabled={blocked} onClick={() => void cancelEdit()}>Cancel editing</button>}
          {message && <p role="status" className="text-sm">{message}</p>}
        </div>
      </form>
    </Card>}
    {pending && <div className="mt-3 rounded border border-amber-400 p-3"><p>The route may already have saved. Check the route list before retrying. Retry details last only while this page is open; review routes before re-entering after leaving.</p>{!discarding ? <button type="button" className={`${button} mt-2`} disabled={blocked} onClick={() => setDiscarding(true)}>Discard route retry details</button> : <div className="mt-2 flex gap-2"><button type="button" className={button} disabled={blocked} onClick={() => { pendingRef.current = null; setPending(null); setDiscarding(false); if (!canCreate) setSelected(spaces[0]?.id ?? ""); }}>Confirm discard route retry</button><button type="button" className={button} onClick={() => setDiscarding(false)}>Keep route retry details</button></div>}</div>}
    {!canCreate && message && <p role="status" className="mt-2">{message}</p>}
  </section>;
}
