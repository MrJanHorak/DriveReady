import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { tiles as tileProvider } from "./mapProviders";
import { isLoop } from "./routeShape";

export type RoutePoint = { lat: number; lng: number };
const initialCenter: L.LatLngExpression = [33.4735, -82.0105];

const round = (latlng: L.LatLng): RoutePoint => ({ lat: Number(latlng.lat.toFixed(5)), lng: Number(latlng.lng.toFixed(5)) });
// A pin people can grab: start in sign green, end in lane yellow, the rest white.
function pinIcon(kind: "start" | "end" | "via") {
  const style = kind === "start" ? "width:18px;height:18px;background:#0B6E4F;border:3px solid #fff" : kind === "end" ? "width:18px;height:18px;background:#F4C430;border:3px solid #262A2E" : "width:14px;height:14px;background:#fff;border:3px solid #0B6E4F";
  const size = kind === "via" ? 20 : 24;
  return L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2], html: `<span style="display:block;box-sizing:border-box;margin:${kind === "via" ? 3 : 3}px;border-radius:999px;box-shadow:0 1px 3px rgba(0,0,0,.35);${style}"></span>` });
}

// interactive: drawing map. A click (not a drag) adds a point; pins can be dragged; a
// click on the line inserts a point there; a click on a pin offers to remove it.
// browse: pan/zoom a saved route without drawing.
export default function RouteMap({ points, path, onAddPoint, onInsertPoint, onMovePoint, onRemovePoint, interactive = false, browse = false, heightClass, label }: { points: RoutePoint[]; path?: RoutePoint[]; onAddPoint?: (point: RoutePoint) => void; onInsertPoint?: (point: RoutePoint) => void; onMovePoint?: (index: number, point: RoutePoint) => void; onRemovePoint?: (index: number) => void; interactive?: boolean; browse?: boolean; heightClass?: string; label: string }) {
  const navigable = interactive || browse;
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const lines = useRef<L.LayerGroup | null>(null);
  const addPoint = useRef(onAddPoint);
  addPoint.current = onAddPoint;
  const handlers = useRef({ onInsertPoint, onMovePoint, onRemovePoint });
  handlers.current = { onInsertPoint, onMovePoint, onRemovePoint };
  // Maps start loading when they scroll near the screen; the drawing map loads at once so
  // its first click is never lost.
  const [visible, setVisible] = useState(interactive);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true); }, { rootMargin: "100px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !element.current) return;
    const instance = L.map(element.current, { zoomControl: navigable, dragging: navigable, scrollWheelZoom: navigable, doubleClickZoom: navigable, touchZoom: navigable, boxZoom: navigable, keyboard: navigable, attributionControl: true }).setView(initialCenter, 13);
    element.current.dataset.zoom = String(instance.getZoom());
    instance.on("zoomend", () => { if (element.current) element.current.dataset.zoom = String(instance.getZoom()); });
    const tiles = L.tileLayer(tileProvider.url, { maxZoom: 19, attribution: tileProvider.attribution });
    let loadedTiles = 0, failedTiles = 0;
    tiles.on("loading", () => { loadedTiles = 0; failedTiles = 0; });
    tiles.on("tileload", () => { loadedTiles += 1; setMapUnavailable(false); });
    tiles.on("tileerror", () => { failedTiles += 1; });
    tiles.on("load", () => { if (failedTiles && !loadedTiles) setMapUnavailable(true); });
    tiles.addTo(instance);
    const group = L.layerGroup().addTo(instance);
    if (interactive) {
      // Moving the map must never drop a pin: ignore the click that ends a drag, or one
      // where the pointer travelled more than a few pixels.
      // Screen coordinates, so the page scrolling under a still pointer doesn't count.
      let downAt: { x: number; y: number } | null = null, dragged = false;
      const screen = (event: L.LeafletMouseEvent) => ({ x: event.originalEvent.screenX, y: event.originalEvent.screenY });
      instance.on("mousedown", (event: L.LeafletMouseEvent) => { downAt = screen(event); dragged = false; });
      instance.on("dragstart zoomstart", () => { dragged = true; });
      instance.on("click", (event: L.LeafletMouseEvent) => {
        const up = screen(event);
        const moved = downAt ? Math.hypot(up.x - downAt.x, up.y - downAt.y) > 6 : false;
        downAt = null;
        if (dragged || moved) { dragged = false; return; }
        addPoint.current?.(round(event.latlng));
      });
    }
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    map.current = instance; lines.current = group;
    return () => { observer.disconnect(); map.current = null; lines.current = null; instance.remove(); };
  }, [visible, interactive, navigable]);
  useEffect(() => {
    const instance = map.current, group = lines.current;
    if (!instance || !group) return;
    group.clearLayers();
    if (!points.length) return;
    const coordinates = (path ?? points).map((point) => [point.lat, point.lng] as L.LatLngTuple);
    const loop = isLoop(points);
    if (interactive) {
      L.polyline(coordinates, { color: "#0B6E4F", weight: 5, opacity: 0.9, interactive: false }).addTo(group);
      if (points.length >= 2) {
        // A wide, invisible line on top makes the route easy to click to insert a point.
        const hit = L.polyline(coordinates, { color: "#000", weight: 22, opacity: 0, bubblingMouseEvents: false, className: "cursor-copy" }).addTo(group);
        hit.on("click", (event: L.LeafletMouseEvent) => { L.DomEvent.stopPropagation(event); handlers.current.onInsertPoint?.(round(event.latlng)); });
        hit.bindTooltip("Click to add a point here", { sticky: true, direction: "top", offset: [0, -8] });
      }
      points.forEach((point, index) => {
        if (loop && index === points.length - 1) return; // the closing point sits on the start
        const kind = index === 0 ? "start" : index === points.length - 1 ? "end" : "via";
        const name = kind === "start" ? (loop ? "Start and end of the loop" : "Start") : kind === "end" ? "End" : `Point ${index + 1}`;
        const marker = L.marker([point.lat, point.lng], { icon: pinIcon(kind), draggable: true, title: `${name}. Drag to move, or select to remove.`, alt: name, autoPan: true }).addTo(group);
        marker.on("dragend", () => handlers.current.onMovePoint?.(index, round(marker.getLatLng())));
        const box = document.createElement("div");
        box.style.cssText = "display:flex;flex-direction:column;gap:6px;font:14px 'Atkinson Hyperlegible',sans-serif";
        const title = document.createElement("strong"); title.textContent = name; box.appendChild(title);
        const remove = document.createElement("button");
        remove.type = "button"; remove.textContent = "Remove point";
        remove.style.cssText = "border:1px solid #F3B5AE;color:#B42318;background:#fff;border-radius:8px;padding:6px 10px;font:700 13px 'Atkinson Hyperlegible',sans-serif;cursor:pointer";
        remove.addEventListener("click", () => { instance.closePopup(); handlers.current.onRemovePoint?.(index); });
        box.appendChild(remove);
        marker.bindPopup(box, { closeButton: false, offset: [0, -6] });
      });
    } else {
      L.polyline(coordinates, { color: "#0B6E4F", weight: navigable ? 5 : 4, opacity: 0.9 }).addTo(group);
      points.forEach((point, index) => {
        if (loop && index === points.length - 1) return;
        L.circleMarker([point.lat, point.lng], { radius: navigable ? 6 : 4, color: index === points.length - 1 ? "#262A2E" : "#fff", weight: 2, fillColor: index === 0 ? "#0B6E4F" : index === points.length - 1 ? "#F4C430" : "#0B6E4F", fillOpacity: 1 }).addTo(group);
      });
    }
    if (!interactive) instance.fitBounds(L.latLngBounds(coordinates), { padding: browse ? [40, 40] : [20, 20], maxZoom: browse ? 16 : 15, animate: false });
    else if (points.length === 1) instance.setView(coordinates[0], Math.max(instance.getZoom(), 13), { animate: false });
  }, [points, path, visible, interactive, browse]);
  return <div className={`relative z-0 overflow-hidden rounded-xl bg-[#e3ece8] ${heightClass ?? (interactive ? "h-72 sm:h-96" : "h-32 sm:h-36")}`}><div ref={element} role="region" aria-label={label} className="h-full w-full" />{mapUnavailable && <span role="status" className="absolute right-2 top-2 z-[500] rounded bg-white/95 px-2 py-1 text-xs text-slate-700 shadow">Map unavailable</span>}</div>;
}
