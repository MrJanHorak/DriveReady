import test from "node:test";
import assert from "node:assert/strict";
import { seedDocId, seedProblems, seedRouteFields, stopsKey } from "./seedRoutes.mjs";
import { decodeRoutePolyline } from "../src/app/routePolyline.js";

const entry = { slug: "test-loop", name: "Test loop", area: "Augusta", description: "Quiet streets.", practicedSkills: ["Turns", "Parking"], practicedConditions: ["Residential roads"], stops: ["Augusta Common, Augusta, GA", { lat: 33.48, lng: -82.02 }], reviewed: false };

test("seed entries are checked against the catalog and limits", () => {
  assert.deepEqual(seedProblems(entry), []);
  assert.equal(seedProblems({ ...entry, slug: "Bad Slug" }).length, 1);
  assert.match(seedProblems({ ...entry, practicedSkills: ["Drifting"] }).join(), /catalog labels/);
  assert.match(seedProblems({ ...entry, stops: ["only one"] }).join(), /stops/);
  assert.match(seedProblems({ ...entry, stops: ["ok place", { lat: 200, lng: 0 }] }).join(), /stops/);
  assert.match(seedProblems({ ...entry, reviewed: "yes" }).join(), /reviewed/);
});

test("the stops key changes with the stops; IDs are fixed per slug", () => {
  assert.equal(stopsKey(entry), stopsKey({ ...entry, name: "Renamed" }));
  assert.notEqual(stopsKey(entry), stopsKey({ ...entry, stops: [...entry.stops, "Another place, Augusta, GA"] }));
  assert.equal(seedDocId("test-loop"), "seed-test-loop");
});

test("fields are rounded, sampled and marked curated, with skills in catalog order", () => {
  const road = Array.from({ length: 30 }, (_, i) => ({ lat: 33.470001 + i * 0.001, lng: -82.010004 }));
  const fields = seedRouteFields(entry, road);
  assert.equal(fields.curated, true);
  assert.deepEqual(fields.practicedSkills, ["Turns", "Parking"]);
  assert.ok(fields.lengthKm > 3 && fields.lengthKm < 3.5);
  assert.equal(decodeRoutePolyline(fields.line)[0].lat, 33.47);
  assert.ok(Math.abs(fields.centerLat - 33.4845) < 0.001);
});
