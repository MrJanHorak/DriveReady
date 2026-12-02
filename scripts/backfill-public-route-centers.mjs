// Adds centerLat/centerLng to community routes shared before "routes near me" existed,
// so the near-me search can find them. Safe to repeat: routes that already have a
// centre are skipped. Dry run by default; pass --write to save.
//
//   node scripts/backfill-public-route-centers.mjs [--write]
// The project and key come from your settings (see scripts/adminEnv.mjs).
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { decodeRoutePolyline } from "../src/app/routePolyline.js";
import { lineCenter } from "../src/app/nearby.js";
import { adminSettings } from "./adminEnv.mjs";

const { projectId, emulator } = adminSettings();
const write = process.argv.includes("--write");
const app = initializeApp({ projectId, ...(emulator ? {} : { credential: applicationDefault() }) });
const db = getFirestore(app);

let checked = 0, missing = 0, unreadable = 0;
const snapshot = await db.collection("publicRoutes").get();
let batch = db.batch(), pending = 0;
for (const item of snapshot.docs) {
  checked += 1;
  const data = item.data();
  if (typeof data.centerLat === "number" && typeof data.centerLng === "number") continue;
  let center = null;
  try { center = lineCenter(decodeRoutePolyline(data.line)); } catch { /* unreadable line */ }
  if (!center) { unreadable += 1; continue; }
  missing += 1;
  if (!write) continue;
  batch.update(item.ref, { centerLat: center.lat, centerLng: center.lng });
  if (++pending === 400) { await batch.commit(); batch = db.batch(); pending = 0; }
}
if (write && pending) await batch.commit();
console.log(`${projectId}: checked ${checked} public routes; ${missing} ${write ? "updated" : "need a centre (run again with --write)"}; ${unreadable} unreadable.`);
