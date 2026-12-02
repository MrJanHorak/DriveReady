// Curated community routes from a seed file (see seed/README.md).
//
//   node scripts/seed-routes.mjs prepare seed/augusta-routes.json
//     Looks up each place, snaps the stops to roads and writes a map preview
//     (seed/augusta-routes.preview.html) plus the snapped lines (….resolved.json).
//     Runs on your computer; needs internet. Nothing is written to Firebase.
//
//   node scripts/seed-routes.mjs import seed/augusta-routes.json [--write]
//     Imports entries marked "reviewed": true into the community library as
//     "Added by DriveReady". Dry run unless --write. Re-importing updates them.
//
// Place search: OpenStreetMap Nominatim, or GEOCODING_URL / VITE_GEOCODING_URL.
// Road snapping: the public OSRM demo, or ROUTING_URL / VITE_ROUTING_URL.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { geocodeRequest, geocodingBase, parseGeocode } from "../src/app/practiceLocation.js";
import { routingBase, routingRequest } from "../src/app/mapProviders.js";
import { decodeRoutePolyline } from "../src/app/routePolyline.js";
import { NEW_ROUTE_COUNTERS, seedDocId, seedProblems, seedRouteFields, stopsKey } from "../server/seedRoutes.mjs";
import { adminSettings } from "./adminEnv.mjs";

const [command, file] = process.argv.slice(2);
if (!["prepare", "import"].includes(command) || !file) {
  console.log("Usage: node scripts/seed-routes.mjs prepare <seed.json>\n       node scripts/seed-routes.mjs import <seed.json> [--write]");
  process.exit(1);
}
const resolvedFile = file.replace(/\.json$/, "") + ".resolved.json";
const previewFile = file.replace(/\.json$/, "") + ".preview.html";
const entries = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(entries)) throw new Error("The seed file must be a JSON array of routes.");
let invalid = false;
const slugs = new Set();
for (const [index, entry] of entries.entries()) {
  const problems = seedProblems(entry);
  if (slugs.has(entry?.slug)) problems.push("slug is used twice");
  slugs.add(entry?.slug);
  if (problems.length) { invalid = true; console.error(`Entry ${index + 1} (${entry?.slug ?? "no slug"}): ${problems.join("; ")}`); }
}
if (invalid) process.exit(1);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const userAgent = `DriveReady seed import${process.env.SEED_CONTACT_EMAIL ? ` (${process.env.SEED_CONTACT_EMAIL})` : ""}`;

async function prepare() {
  const geocoding = geocodingBase(process.env.GEOCODING_URL || process.env.VITE_GEOCODING_URL);
  const routing = routingBase(process.env.ROUTING_URL || process.env.VITE_ROUTING_URL);
  if (!geocoding.valid || !routing.valid) throw new Error("GEOCODING_URL or ROUTING_URL isn't a valid https address.");
  const previous = existsSync(resolvedFile) ? JSON.parse(readFileSync(resolvedFile, "utf8")).routes ?? {} : {};
  const routes = {};
  for (const entry of entries) {
    const key = stopsKey(entry);
    if (previous[entry.slug]?.stopsKey === key) { routes[entry.slug] = previous[entry.slug]; console.log(`✓ ${entry.slug}: unchanged`); continue; }
    try {
      const points = [];
      for (const stop of entry.stops) {
        if (typeof stop !== "string") { points.push({ lat: stop.lat, lng: stop.lng, label: `${stop.lat}, ${stop.lng}` }); continue; }
        // Nominatim's public service allows about one request a second.
        await sleep(1100);
        const response = await fetch(geocodeRequest(geocoding.url, stop), { headers: { "User-Agent": userAgent, Accept: "application/json" } });
        if (!response.ok) throw new Error(`place search answered ${response.status} for "${stop}"`);
        const results = await response.json();
        const found = parseGeocode(results);
        if (!found) throw new Error(`no place found for "${stop}". Add a town and state, or use {"lat", "lng"}`);
        // Keep full precision for snapping; parseGeocode rounds for privacy, which a public place doesn't need.
        points.push({ lat: Number(results[0].lat), lng: Number(results[0].lon), label: stop, found: String(results[0].display_name ?? "").slice(0, 200) });
      }
      const url = routingRequest(routing.url, points);
      url.searchParams.set("radiuses", points.map(() => "1000").join(";"));
      const response = await fetch(url, { headers: { "User-Agent": userAgent } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.code !== "Ok" || !body.routes?.[0]?.geometry) throw new Error(`road snapping failed (${body.code ?? response.status})`);
      const road = decodeRoutePolyline(body.routes[0].geometry);
      const fields = seedRouteFields(entry, road);
      routes[entry.slug] = { stopsKey: key, stops: points, line: fields.line, lengthKm: fields.lengthKm };
      console.log(`✓ ${entry.slug}: ${fields.lengthKm} km`);
    } catch (error) {
      console.error(`✗ ${entry.slug}: ${error.message}`);
    }
  }
  writeFileSync(resolvedFile, JSON.stringify({ generatedAt: new Date().toISOString(), routes }, null, 2) + "\n");
  writeFileSync(previewFile, previewPage(entries, routes));
  console.log(`\nWrote ${resolvedFile} and ${previewFile}. Open the preview in a browser, check each line, then set "reviewed": true for the routes to import.`);
}

function previewPage(list, routes) {
  const data = list.map((entry) => ({ slug: entry.slug, name: entry.name, area: entry.area, description: entry.description ?? "", skills: [...(entry.practicedSkills ?? []), ...(entry.practicedConditions ?? [])], reviewed: entry.reviewed === true, resolved: routes[entry.slug] ? { line: routes[entry.slug].line, lengthKm: routes[entry.slug].lengthKm, stops: routes[entry.slug].stops } : null }));
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DriveReady seed routes preview</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">
<style>body{margin:0;font:14px system-ui,sans-serif;display:flex;height:100vh}#list{width:360px;overflow:auto;border-right:1px solid #ddd;padding:12px;box-sizing:border-box}#map{flex:1}.item{border:1px solid #ddd;border-radius:10px;padding:10px;margin-bottom:8px;cursor:pointer}.item:hover{background:#f4fafb}.bad{border-color:#d33;background:#fff4f4}h1{font-size:16px}.tag{display:inline-block;font-size:11px;border:1px solid #ccc;border-radius:5px;padding:0 4px;margin:2px 2px 0 0}.ok{color:#08703a}.no{color:#a15c00}small{color:#555}</style></head>
<body><div id="list"><h1>Seed routes preview</h1><p><small>Check each line follows the roads you expect, starts and ends at public places, and that the skills fit. Then set "reviewed": true in the seed file and run the import.</small></p></div><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>
const routes = ${json};
const colours = ["#0C7A8D", "#c2410c", "#7c3aed", "#15803d", "#be123c", "#1d4ed8", "#a16207", "#0f766e"];
const map = L.map("map");
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
function decode(text) { let i = 0, lat = 0, lng = 0; const out = []; while (i < text.length) { for (const axis of [0, 1]) { let shift = 0, result = 0, b; do { b = text.charCodeAt(i++) - 63; result |= (b & 31) << shift; shift += 5; } while (b >= 32); const d = result & 1 ? ~(result >> 1) : result >> 1; if (axis === 0) lat += d; else lng += d; } out.push([lat / 1e5, lng / 1e5]); } return out; }
const all = L.featureGroup().addTo(map);
const list = document.getElementById("list");
routes.forEach((route, index) => {
  const item = document.createElement("div"); item.className = "item" + (route.resolved ? "" : " bad");
  const title = document.createElement("strong"); title.textContent = route.name; item.append(title);
  const meta = document.createElement("div"); meta.innerHTML = "<small></small>"; meta.firstChild.textContent = route.area + (route.resolved ? " · " + route.resolved.lengthKm + " km" : " · not prepared (see the command output)"); item.append(meta);
  const status = document.createElement("div"); status.className = route.reviewed ? "ok" : "no"; status.textContent = route.reviewed ? "Reviewed: will be imported" : "Not reviewed yet"; item.append(status);
  if (route.description) { const d = document.createElement("div"); d.textContent = route.description; item.append(d); }
  const tags = document.createElement("div"); route.skills.forEach((s) => { const t = document.createElement("span"); t.className = "tag"; t.textContent = s; tags.append(t); }); item.append(tags);
  list.append(item);
  if (!route.resolved) return;
  const colour = colours[index % colours.length];
  const line = L.polyline(decode(route.resolved.line), { color: colour, weight: 5, opacity: 0.85 }).bindTooltip(route.name).addTo(all);
  route.resolved.stops.forEach((stop, n) => { const m = L.circleMarker([stop.lat, stop.lng], { radius: 6, color: colour, fillOpacity: 1 }).addTo(all); m.bindPopup(document.createTextNode((n + 1) + ". " + stop.label + (stop.found ? " → " + stop.found : ""))); });
  const sw = document.createElement("span"); sw.style.cssText = "display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;background:" + colour; title.prepend(sw);
  item.onclick = () => map.fitBounds(line.getBounds(), { padding: [30, 30] });
});
if (all.getLayers().length) map.fitBounds(all.getBounds(), { padding: [20, 20] }); else map.setView([33.47, -82.01], 11);
</script></body></html>
`;
}

async function importRoutes() {
  const write = process.argv.includes("--write");
  if (!existsSync(resolvedFile)) throw new Error(`Run "prepare" first: ${resolvedFile} doesn't exist.`);
  const resolved = JSON.parse(readFileSync(resolvedFile, "utf8")).routes ?? {};
  const { projectId, emulator } = adminSettings();
  const db = getFirestore(initializeApp({ projectId, ...(emulator ? {} : { credential: applicationDefault() }) }));
  let created = 0, updated = 0, skipped = 0;
  for (const entry of entries) {
    if (entry.reviewed !== true) { skipped += 1; console.log(`- ${entry.slug}: not reviewed, skipped`); continue; }
    const snapped = resolved[entry.slug];
    if (!snapped || snapped.stopsKey !== stopsKey(entry)) { skipped += 1; console.log(`- ${entry.slug}: stops changed or not prepared; run "prepare" again`); continue; }
    const fields = seedRouteFields(entry, decodeRoutePolyline(snapped.line));
    const ref = db.collection("publicRoutes").doc(seedDocId(entry.slug));
    if (!write) { console.log(`• ${entry.slug}: would import as ${ref.id} (${fields.lengthKm} km)`); continue; }
    const isNew = await db.runTransaction(async (tx) => {
      const current = await tx.get(ref);
      if (current.exists) { tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() }); return false; }
      tx.create(ref, { ...fields, ...NEW_ROUTE_COUNTERS, publishedAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (isNew) created += 1; else updated += 1;
    console.log(`✓ ${entry.slug}: ${isNew ? "added" : "updated"}`);
  }
  console.log(`\n${projectId}: ${write ? `${created} added, ${updated} updated` : "dry run, nothing written (add --write)"}; ${skipped} skipped.`);
}

await (command === "prepare" ? prepare() : importRoutes());
