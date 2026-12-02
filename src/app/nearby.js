// Distance helpers for "routes near me". The searcher's location stays in the browser:
// the database query asks only for a band of latitudes, and distances are worked out here.
const EARTH_KM = 6371.0088;
export const KM_PER_MILE = 1.609344;
export const RADIUS_MILES = [5, 10, 25, 50];
// A public route is found by the centre of its bounding box. Searching this much
// further than the radius still finds routes that pass close by but are centred
// farther away (practice routes are rarely longer than 50 km).
export const ROUTE_REACH_KM = 25;

const toRad = (deg) => (deg * Math.PI) / 180;

export function distanceKm(a, b) {
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rounds to about 1 km so a saved or searched location never pinpoints a home. */
export const coarse = (value) => Math.round(value * 100) / 100;

export function validPoint(point) {
  return !!point && typeof point.lat === "number" && typeof point.lng === "number" && Number.isFinite(point.lat) && Number.isFinite(point.lng) && Math.abs(point.lat) <= 85 && Math.abs(point.lng) <= 180;
}

/** Centre of a line's bounding box, rounded to about 100 m. */
export function lineCenter(points) {
  if (!points?.length) return null;
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const { lat, lng } of points) {
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
  }
  return { lat: Math.round(((minLat + maxLat) / 2) * 1000) / 1000, lng: Math.round(((minLng + maxLng) / 2) * 1000) / 1000 };
}

/** Latitude band of route centres worth fetching for a search. */
export function latitudeBand(origin, radiusMiles) {
  const reach = (radiusMiles * KM_PER_MILE + ROUTE_REACH_KM) / 111.2;
  return { min: Math.max(-85, origin.lat - reach), max: Math.min(85, origin.lat + reach) };
}

/** Closest distance in miles from the searcher to any point of a route line. */
export function milesToLine(origin, points) {
  let best = Infinity;
  for (const point of points) best = Math.min(best, distanceKm(origin, point));
  return best / KM_PER_MILE;
}

/** Routes with a point within the radius, nearest first, each with a rounded distance. */
export function nearbyRoutes(origin, radiusMiles, routes, decodeLine) {
  return routes
    .map((route) => { let points = []; try { points = decodeLine(route.line); } catch { /* unreadable line */ } return { route, miles: points.length ? milesToLine(origin, points) : Infinity }; })
    .filter((item) => item.miles <= radiusMiles)
    .sort((a, b) => a.miles - b.miles)
    .map(({ route, miles }) => ({ ...route, distanceMiles: miles < 1 ? 0 : Math.round(miles) }));
}
