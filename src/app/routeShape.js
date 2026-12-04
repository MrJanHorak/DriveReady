// Small helpers for drawing and describing routes.

const same = (a, b) => !!a && !!b && a.lat === b.lat && a.lng === b.lng;

/** A loop ends where it starts. */
export const isLoop = (points) => Array.isArray(points) && points.length >= 3 && same(points[0], points[points.length - 1]);

/** How a route is joined, for lists and cards: "A → B", "Loop", or "Join anywhere". */
export function routeEnds(route) {
  const start = route?.start?.trim?.() ?? "", destination = route?.destination?.trim?.() ?? "";
  const loop = isLoop(route?.geometry);
  if (start && destination) return loop && start === destination ? `Loop from ${start}` : `${start} → ${destination}`;
  if (start) return loop ? `Loop from ${start}` : `From ${start}`;
  if (destination) return `To ${destination}`;
  return loop ? "Loop, join anywhere" : "Join anywhere along the route";
}

const toRad = (deg) => (deg * Math.PI) / 180;
function metres(a, b) {
  const x = toRad(b.lng - a.lng) * Math.cos(toRad((a.lat + b.lat) / 2)), y = toRad(b.lat - a.lat);
  return Math.sqrt(x * x + y * y) * 6371000;
}

/**
 * Where a new point clicked on the line belongs in the driving order: between the two
 * neighbouring points it adds the least detour to. Returns the index to insert at.
 */
export function insertionIndex(points, point) {
  if (!Array.isArray(points) || points.length < 2) return points?.length ?? 0;
  let best = 1, bestCost = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const cost = metres(points[i], point) + metres(point, points[i + 1]) - metres(points[i], points[i + 1]);
    if (cost < bestCost) { bestCost = cost; best = i + 1; }
  }
  return best;
}

/** Inserts, moves or removes a point, keeping a closed loop closed. */
export function insertPoint(points, point) {
  const index = insertionIndex(points, point);
  return [...points.slice(0, index), point, ...points.slice(index)];
}
export function movePoint(points, index, point) {
  const next = points.map((item, i) => i === index ? point : item);
  if (isLoop(points) && (index === 0 || index === points.length - 1)) { next[0] = point; next[next.length - 1] = point; }
  return next;
}
export function removePoint(points, index) {
  if (isLoop(points) && (index === 0 || index === points.length - 1)) {
    // Removing the loop's start: the next point becomes the start, and the loop stays closed.
    const inner = points.slice(1, -1);
    return inner.length >= 2 ? [...inner, inner[0]] : inner;
  }
  return points.filter((_, i) => i !== index);
}
export const closeLoop = (points) => points.length >= 3 && !isLoop(points) ? [...points, { ...points[0] }] : points;
