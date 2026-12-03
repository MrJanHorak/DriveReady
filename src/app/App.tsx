import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowLeft, ClipboardList, Compass, FileText, Globe2, LayoutDashboard, Map, MoreHorizontal, Navigation, Shield, UserCircle2, Users, X } from "lucide-react";
import Workspace from "./Workspace";
import StateRequirements from "./StateRequirements";
import Privacy from "./Privacy";
import { auth } from "./firebaseClient";
import { sharedAccessEnabled } from "./sharedClient";
import { loadPendingInvite, takeInviteFromLocation } from "./inviteLink";
import { heading, mono } from "./design";

type NavItem = { id: string; label: string; short?: string; icon: JSX.Element };
const navItems: NavItem[] = [
  { id: "start", label: "Where to start", short: "Start", icon: <Compass size={17} /> },
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={17} /> },
  { id: "routes", label: "Routes", icon: <Map size={17} /> },
  { id: "community", label: "Community", icon: <Globe2 size={17} /> },
  { id: "logs", label: "Driving Logs", short: "Logs", icon: <FileText size={17} /> },
  { id: "requirements", label: "State Requirements", icon: <ClipboardList size={17} /> },
  { id: "shared", label: "People & access", icon: <Users size={17} /> },
  { id: "account", label: "Account", icon: <UserCircle2 size={17} /> },
  { id: "privacy", label: "Privacy", icon: <Shield size={17} /> },
];
// The phone tab bar holds the pages used most; the rest open from More.
const PHONE_TABS = ["dashboard", "routes", "logs", "community"];

function Logo({ withName = true }: { withName?: boolean }) {
  return <span className="flex items-center gap-2.5">
    <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0C7A8D] to-[#12B5C9]"><Navigation size={14} className="text-white" aria-hidden="true" /></span>
    {withName && <span className="text-sm font-bold tracking-tight text-foreground" style={heading}>DriveReady</span>}
  </span>;
}

export default function App() {
  // Someone opening an invitation link lands on People & access to review it.
  const [activeNav, setActiveNav] = useState(() => loadPendingInvite() ? "shared" : "dashboard");
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [authState, setAuthState] = useState<"loading" | "in" | "out">(auth ? "loading" : "out");
  const signedIn = useRef(false);
  useEffect(() => {
    const opened = () => { if (takeInviteFromLocation()) setActiveNav("shared"); };
    window.addEventListener("hashchange", opened);
    return () => window.removeEventListener("hashchange", opened);
  }, []);
  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (user) => {
      // Arriving from the welcome screen goes to the Dashboard (or a pending invitation).
      if (user && !signedIn.current) setActiveNav((current) => ["account", "privacy", "requirements"].includes(current) ? (loadPendingInvite() ? "shared" : "dashboard") : current);
      signedIn.current = !!user;
      setAuthState(user ? "in" : "out");
    }, () => setAuthState("out"));
  }, []);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMoreOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [moreOpen]);

  if (authState === "loading") return <div className="flex h-full w-full items-center justify-center bg-background" style={{ fontFamily: "'Inter', sans-serif" }}><Logo /><span role="status" className="sr-only">Loading DriveReady</span></div>;

  // Signed out: a welcome page with sign-in, instead of the app's navigation.
  if (sharedAccessEnabled && authState === "out") {
    const page = ["privacy", "requirements"].includes(activeNav) ? activeNav : "welcome";
    return <div className="h-full w-full overflow-auto bg-background" style={{ fontFamily: "'Inter', sans-serif" }}>
      <header className="flex h-16 items-center justify-between border-b border-border bg-card px-5 sm:px-8">
        <Logo />
        {page !== "welcome" && <button type="button" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0C7A8D] hover:underline" onClick={() => setActiveNav("account")}><ArrowLeft size={15} aria-hidden="true" />Back to sign in</button>}
      </header>
      {page === "privacy" && <Privacy />}
      {page === "requirements" && <StateRequirements />}
      {page === "welcome" && <main className="mx-auto grid max-w-5xl gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[1fr_440px] lg:items-start lg:gap-12">
        <section aria-label="About DriveReady" className="max-w-xl">
          <h1 className="text-3xl font-bold leading-tight text-foreground sm:text-4xl" style={heading}>Practice driving together, one route at a time.</h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">DriveReady helps parents and other supervising adults plan practice routes, log supervised hours toward your state’s requirement, and find good practice routes that other families nearby have shared.</p>
          <ul className="mt-6 space-y-3 text-sm text-foreground">
            <li className="flex gap-3"><FileText size={18} className="mt-0.5 flex-shrink-0 text-[#0C7A8D]" aria-hidden="true" /><span><strong>Log every drive</strong>, with day and night hours and the skills you worked on.</span></li>
            <li className="flex gap-3"><Map size={18} className="mt-0.5 flex-shrink-0 text-[#0C7A8D]" aria-hidden="true" /><span><strong>Plan routes on a map</strong>, or save one another family shared.</span></li>
            <li className="flex gap-3"><Users size={18} className="mt-0.5 flex-shrink-0 text-[#0C7A8D]" aria-hidden="true" /><span><strong>Bring in a co-supervisor and your teen</strong>, so everyone sees the same progress.</span></li>
          </ul>
          <p className="mt-6 text-sm text-muted-foreground">Starting in the Augusta area, with Georgia and South Carolina requirements.</p>
          <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm"><button type="button" className="text-[#0C7A8D] underline" onClick={() => setActiveNav("requirements")}>State requirements</button><button type="button" className="text-[#0C7A8D] underline" onClick={() => setActiveNav("privacy")}>Privacy</button></p>
        </section>
        <Workspace page="account" onNavigate={setActiveNav} onBusyChange={setBusy} welcome />
      </main>}
    </div>;
  }

  // Without a shared service only the state requirements and account pages are useful.
  const nav = sharedAccessEnabled ? navItems : navItems.filter((item) => ["requirements", "account", "privacy"].includes(item.id));
  const page = nav.some((item) => item.id === activeNav) ? activeNav : "account";
  const title = nav.find((item) => item.id === page)?.label ?? "Dashboard";
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const tabs = nav.filter((item) => PHONE_TABS.includes(item.id));
  const more = nav.filter((item) => !PHONE_TABS.includes(item.id));
  const go = (id: string) => { setActiveNav(id); setMoreOpen(false); };

  return <div className="relative flex h-full w-full overflow-hidden bg-background" style={{ fontFamily: "'Inter', sans-serif" }}>
    <aside className="hidden w-[228px] flex-shrink-0 flex-col border-r border-border bg-card sm:flex">
      <div className="flex h-16 items-center border-b border-border px-5"><Logo /></div>
      <nav aria-label="Main navigation" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground" style={mono}>Main</p>
        {nav.map((item) => {
          const active = page === item.id;
          return <button key={item.id} title={item.label} aria-current={active ? "page" : undefined} disabled={busy} onClick={() => go(item.id)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all duration-150 disabled:opacity-50 ${active ? "bg-[#E4EFF2] text-[#0C7A8D]" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
            <span className={active ? "text-[#0C7A8D]" : "text-muted-foreground"} aria-hidden="true">{item.icon}</span><span>{item.label}</span>
            {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#0C7A8D]" aria-hidden="true" />}
          </button>;
        })}
      </nav>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-16 flex-shrink-0 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
        <span className="sm:hidden"><Logo withName={false} /></span>
        <div><h1 className="text-lg font-bold leading-none text-foreground" style={heading}>{title}</h1><p className="mt-1 hidden text-xs text-muted-foreground sm:block">{today}</p></div>
      </header>
      {page === "requirements" && <StateRequirements />}
      {page === "privacy" && <Privacy />}
      <Workspace page={page} onNavigate={go} onBusyChange={setBusy} />
    </div>

    {/* Phone: a tab bar for the main pages, with the rest under More. */}
    <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] sm:hidden">
      {tabs.map((item) => {
        const active = page === item.id;
        return <button key={item.id} aria-label={item.label} aria-current={active ? "page" : undefined} disabled={busy} onClick={() => go(item.id)} className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium disabled:opacity-50 ${active ? "text-[#0C7A8D]" : "text-muted-foreground"}`}>
          <span aria-hidden="true">{item.icon}</span>{item.short ?? item.label}
        </button>;
      })}
      {more.length > 0 && <button aria-label="More" aria-expanded={moreOpen} aria-haspopup="dialog" disabled={busy} onClick={() => setMoreOpen((open) => !open)} className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium disabled:opacity-50 ${more.some((item) => item.id === page) || moreOpen ? "text-[#0C7A8D]" : "text-muted-foreground"}`}>
        <MoreHorizontal size={17} aria-hidden="true" />More
      </button>}
    </nav>
    {moreOpen && <div className="fixed inset-0 z-50 sm:hidden">
      <button type="button" aria-label="Close" className="absolute inset-0 h-full w-full cursor-default bg-black/30" onClick={() => setMoreOpen(false)} />
      <div role="dialog" aria-modal="true" aria-label="More pages" className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-card px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 shadow-lg">
        <div className="flex items-center justify-between px-2 pb-2"><p className="text-sm font-bold" style={heading}>More</p><button type="button" aria-label="Close more pages" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" onClick={() => setMoreOpen(false)}><X size={17} aria-hidden="true" /></button></div>
        <ul>{more.map((item) => <li key={item.id}><button type="button" aria-current={page === item.id ? "page" : undefined} autoFocus={item === more[0]} onClick={() => go(item.id)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium ${page === item.id ? "bg-[#E4EFF2] text-[#0C7A8D]" : "text-foreground hover:bg-muted"}`}><span className="text-muted-foreground" aria-hidden="true">{item.icon}</span>{item.label}</button></li>)}</ul>
      </div>
    </div>}
  </div>;
}
