// Visual building blocks for the road-sign look: highway-sign green, lane-line yellow,
// asphalt and concrete; Overpass headings over Atkinson Hyperlegible text.
// Keep page components focused on data and behaviour; reuse these for the look.
import type { ReactNode } from "react";
import { decodeRoutePolyline } from "./routePolyline";
import type { RoutePoint } from "./RouteMap";

export const heading = { fontFamily: "Overpass, 'Arial Narrow', sans-serif", letterSpacing: "-0.01em" };
// Small labels, figures and tags use the body face (no monospace in this look).
export const mono = { fontFamily: "'Atkinson Hyperlegible', Verdana, sans-serif" };
export const ROAD = { green: "#0B6E4F", yellow: "#F4C430", asphalt: "#262A2E", concrete: "#ECEEEA", unpaved: "#C9CEC8", night: "#24346B" };

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return <section className={`rounded-2xl border border-border bg-card ${className}`} {...rest}>{children}</section>;
}

export function CardHeader({ title, subtitle, action, divided = false }: { title: string; subtitle?: string; action?: ReactNode; divided?: boolean }) {
  return <div className={`flex items-start justify-between gap-3 px-5 pb-4 pt-5 ${divided ? "border-b border-border" : ""}`}>
    <div className="min-w-0"><h2 className="text-base font-bold text-foreground" style={heading}>{title}</h2>{subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}</div>
    {action}
  </div>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#E2EEE8] px-2 py-0.5 text-xs font-bold text-[#08523B]" style={mono}>{children}</span>;
}

// Skills and conditions: one quiet style; colour is kept for meaning, not decoration.
export function SkillTag({ label, count, muted = false }: { label: string; count?: number; muted?: boolean }) {
  const colour = muted ? "border-dashed border-[#9AA09A] bg-transparent text-muted-foreground" : "border-[#262A2E]/15 bg-card text-foreground";
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[13px] ${colour}`} style={mono}>{label}{count ? <span className="text-muted-foreground">×{count}</span> : null}</span>;
}

/**
 * Hours as a road: paved (asphalt, yellow centre line) up to the hours logged, unpaved
 * beyond, a car where the learner is and green markers along the way. The SVG scales
 * to its container's width.
 */
export function RoadProgress({ value, max, unit = "hrs", markers = 4 }: { value: number; max: number; unit?: string; markers?: number }) {
  const W = 340, share = max > 0 ? Math.min(value / max, 1) : 0, x = Math.max(share * W, 0);
  const shown = Number.isInteger(value) ? value : value.toFixed(1);
  const stops = Array.from({ length: markers + 1 }, (_, i) => Math.round((max / markers) * i));
  const carX = Math.min(Math.max(x, 14), W - 14);
  return <svg viewBox={`0 0 ${W} 74`} className="block h-auto w-full" role="img" aria-label={`${shown} of ${max} ${unit}`}>
    <rect x="0" y="4" width={W} height="38" rx="4" fill={ROAD.unpaved} />
    <line x1="6" y1="23" x2={W - 6} y2="23" stroke="#fff" strokeWidth="3" strokeDasharray="12 10" />
    {x > 0 && <rect x="0" y="4" width={x} height="38" rx="4" fill={ROAD.asphalt} />}
    {x > 8 && <line x1="4" y1="23" x2={x - 4} y2="23" stroke={ROAD.yellow} strokeWidth="3" strokeDasharray="12 6" />}
    <g transform={`translate(${carX} 23)`}>
      <circle r="13" fill={ROAD.yellow} stroke={ROAD.asphalt} strokeWidth="2.5" />
      <path d="M-6 2.5h12M-5 2.5l1.6-4.5h6.8l1.6 4.5M-3.5 5.5v-3M3.5 5.5v-3" stroke={ROAD.asphalt} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    {stops.map((stop, i) => {
      const cx = Math.min(Math.max((stop / Math.max(max, 1)) * W, 12), W - 12);
      return <g key={i} transform={`translate(${cx} 0)`}><rect x="-12" y="50" width="24" height="18" rx="3" fill={ROAD.green} /><text y="63" textAnchor="middle" fontFamily="Overpass, sans-serif" fontWeight="800" fontSize="11" fill="#fff">{stop}</text></g>;
    })}
  </svg>;
}

/** A thin road for a smaller target, such as night hours. */
export function MiniRoad({ value, max, label, colour = ROAD.night }: { value: number; max: number; label: string; colour?: string }) {
  const W = 220, x = max > 0 ? Math.min(value / max, 1) * W : 0;
  return <svg viewBox={`0 0 ${W} 14`} className="block h-3.5 w-full" role="img" aria-label={label} preserveAspectRatio="none">
    <rect x="0" y="0" width={W} height="14" rx="3" fill={ROAD.unpaved} />
    {x > 0 && <rect x="0" y="0" width={x} height="14" rx="3" fill={colour} />}
    {x > 6 && <line x1="3" y1="7" x2={x - 3} y2="7" stroke={ROAD.yellow} strokeWidth="2" strokeDasharray="6 4" />}
  </svg>;
}

export function ProgressBar({ label, value, max, colour, unit = "hrs" }: { label: string; value: number; max: number; colour: string; unit?: string }) {
  const shown = Number.isInteger(value) ? value : value.toFixed(1);
  return <div className="space-y-1.5">
    <div className="flex items-center justify-between"><span className="text-sm font-medium text-foreground">{label}</span><span className="text-xs text-muted-foreground" style={mono}>{shown}/{max} {unit}</span></div>
    <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${max > 0 ? Math.min((value / max) * 100, 100) : 0}%`, backgroundColor: colour }} /></div>
  </div>;
}

// A tile-free sketch of a saved route, styled like the Figma map thumbnails.
// It draws only the stored geometry, so no location is sent to a tile provider.
export function RouteSketch({ geometry, roadPolyline, width = 96, height = 68, label }: { geometry?: RoutePoint[]; roadPolyline?: string; width?: number; height?: number; label: string }) {
  let points: RoutePoint[] = [];
  try { points = roadPolyline ? decodeRoutePolyline(roadPolyline) : Array.isArray(geometry) ? geometry : []; } catch { points = Array.isArray(geometry) ? geometry : []; }
  points = points.filter((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng));
  const pad = 9;
  let path = "", startPoint: [number, number] | null = null, endPoint: [number, number] | null = null;
  if (points.length >= 2) {
    const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const spanX = Math.max((maxLng - minLng) * kx, 1e-6), spanY = Math.max(maxLat - minLat, 1e-6);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
    const offX = (width - spanX * scale) / 2, offY = (height - spanY * scale) / 2;
    const xy = points.map((p) => [offX + (p.lng - minLng) * kx * scale, height - offY - (p.lat - minLat) * scale] as [number, number]);
    path = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    startPoint = xy[0]; endPoint = xy[xy.length - 1];
  }
  return <div className="relative flex-shrink-0 overflow-hidden rounded-lg bg-[#E2EEE8]" style={{ width, height }} role="img" aria-label={label}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0" aria-hidden="true">
      {[1, 2].map((i) => <line key={`h${i}`} x1="0" y1={(height / 3) * i} x2={width} y2={(height / 3) * i} stroke="rgba(0,0,0,0.06)" />)}
      {[1, 2].map((i) => <line key={`v${i}`} x1={(width / 3) * i} y1="0" x2={(width / 3) * i} y2={height} stroke="rgba(0,0,0,0.06)" />)}
      {path && <path d={path} fill="none" stroke="#0B6E4F" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
      {startPoint && <circle cx={startPoint[0]} cy={startPoint[1]} r="3.5" fill="#0B6E4F" />}
      {endPoint && <circle cx={endPoint[0]} cy={endPoint[1]} r="3.5" fill="#24346B" />}
    </svg>
  </div>;
}

export const primaryButton = "inline-flex flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#0B6E4F] px-4 py-2 text-sm font-bold text-white transition-colors duration-150 hover:bg-[#08523B] disabled:opacity-50";
export const dangerButton = "inline-flex flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-red-200 bg-card px-3 py-1.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50";
export const ghostButton = "inline-flex flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50";
// The main action on a screen (Start drive timer): lane-line yellow on asphalt text.
export const actionButton = "inline-flex flex-shrink-0 items-center justify-center gap-2.5 whitespace-nowrap rounded-xl bg-[#F4C430] px-5 py-3 text-base font-extrabold text-[#262A2E] transition-colors duration-150 hover:bg-[#E5B41F] disabled:opacity-50";
