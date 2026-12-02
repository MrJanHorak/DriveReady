// Curated community routes added by the DriveReady team (scripts/seed-routes.mjs).
// They live in publicRoutes like family-shared routes, with curated: true and a fixed
// ID (seed-<slug>), so re-importing updates them instead of adding copies.
import { createHash } from "node:crypto";
import { PRACTICE_CONDITIONS, PRACTICE_SKILLS } from "../src/app/practiceData.js";
import { encodeRoutePolyline } from "../src/app/routePolyline.js";
import { lineLengthM, samplePoints } from "../src/app/publicLine.js";
import { lineCenter, validPoint } from "../src/app/nearby.js";

const oneLine = (value, min, max) => typeof value === "string" && value.trim().length >= min && value.length <= max && !/[\r\n\u2028\u2029\u0000-\u001f]/.test(value);
const validStop = (stop) => (typeof stop === "string" && oneLine(stop, 3, 120)) || validPoint(stop);

/** Problems with one entry of a seed file; an empty list means it can be prepared. */
export function seedProblems(entry) {
  const problems = [];
  if (!entry || typeof entry !== "object") return ["not an object"];
  if (typeof entry.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug) || entry.slug.length > 60) problems.push("slug must be lower-case words joined by hyphens");
  if (!oneLine(entry.name, 3, 80)) problems.push("name must be 3–80 characters on one line");
  if (!oneLine(entry.area, 2, 60)) problems.push("area must be 2–60 characters on one line");
  if (entry.description !== undefined && (typeof entry.description !== "string" || entry.description.length > 300)) problems.push("description must be at most 300 characters");
  for (const [field, choices] of [["practicedSkills", PRACTICE_SKILLS], ["practicedConditions", PRACTICE_CONDITIONS]]) {
    const list = entry[field] ?? [];
    if (!Array.isArray(list) || list.some((item) => !choices.includes(item))) problems.push(`${field} must use catalog labels: ${choices.join(", ")}`);
  }
  if (!Array.isArray(entry.stops) || entry.stops.length < 2 || entry.stops.length > 10 || !entry.stops.every(validStop)) problems.push("stops must be 2–10 places (\"Name, Town, ST\") or {\"lat\", \"lng\"} points");
  if (entry.reviewed !== undefined && typeof entry.reviewed !== "boolean") problems.push("reviewed must be true or false");
  return problems;
}

/** Changes whenever the stops change, so an import never uses a stale snapped line. */
export const stopsKey = (entry) => createHash("sha256").update(JSON.stringify(entry.stops)).digest("hex").slice(0, 16);
export const seedDocId = (slug) => `seed-${slug}`;

/** The public route's content fields, from an entry and its road-following line. */
export function seedRouteFields(entry, roadPoints) {
  const line = samplePoints(roadPoints.map(({ lat, lng }) => ({ lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 })), 1000);
  const center = lineCenter(line);
  return {
    name: entry.name.trim(), description: (entry.description ?? "").trim(), area: entry.area.trim(),
    practicedSkills: PRACTICE_SKILLS.filter((item) => (entry.practicedSkills ?? []).includes(item)),
    practicedConditions: PRACTICE_CONDITIONS.filter((item) => (entry.practicedConditions ?? []).includes(item)),
    line: encodeRoutePolyline(line), lengthKm: Math.round(lineLengthM(line) / 100) / 10,
    centerLat: center.lat, centerLng: center.lng, curated: true,
  };
}

/** Counters a new public route starts with (re-imports keep the existing ones). */
export const NEW_ROUTE_COUNTERS = { reportCount: 0, saveCount: 0, practicedCount: 0, driveCount: 0, ratingCount: 0, starsTotal: 0, difficultyTotal: 0, tipReportCount: 0 };
