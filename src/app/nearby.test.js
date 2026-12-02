import test from "node:test";
import assert from "node:assert/strict";
import { coarse, distanceKm, latitudeBand, lineCenter, milesToLine, nearbyRoutes, validPoint } from "./nearby.js";
import { encodeRoutePolyline, decodeRoutePolyline } from "./routePolyline.js";

const augusta = { lat: 33.4735, lng: -82.0105 };
const atlanta = { lat: 33.749, lng: -84.388 };

test("distances match known values", () => {
  const km = distanceKm(augusta, atlanta);
  assert.ok(km > 215 && km < 230, String(km));
  assert.equal(distanceKm(augusta, augusta), 0);
});

test("coarse rounding hides an exact location", () => {
  assert.equal(coarse(33.47354), 33.47);
  assert.equal(coarse(-82.01057), -82.01);
  assert.ok(validPoint({ lat: 33.4, lng: -82 }) && !validPoint({ lat: 99, lng: 0 }) && !validPoint(null));
});

test("route centre is the middle of its bounding box", () => {
  assert.deepEqual(lineCenter([{ lat: 33.4, lng: -82.1 }, { lat: 33.6, lng: -81.9 }, { lat: 33.5, lng: -82.0 }]), { lat: 33.5, lng: -82 });
  assert.equal(lineCenter([]), null);
});

test("the latitude band covers the radius plus route reach", () => {
  const band = latitudeBand(augusta, 10);
  assert.ok(band.min < augusta.lat - 0.3 && band.max > augusta.lat + 0.3);
  assert.ok(band.max - band.min < 1);
});

test("nearby routes are filtered by their closest point and sorted nearest first", () => {
  const near = { id: "near", line: encodeRoutePolyline([{ lat: 33.48, lng: -82.02 }, { lat: 33.5, lng: -82.05 }]) };
  const passing = { id: "passing", line: encodeRoutePolyline([{ lat: 33.6, lng: -82.3 }, { lat: 33.55, lng: -82.1 }]) };
  const far = { id: "far", line: encodeRoutePolyline([atlanta, { lat: 33.76, lng: -84.39 }]) };
  const broken = { id: "broken", line: "" };
  const result = nearbyRoutes(augusta, 10, [far, passing, near, broken], decodeRoutePolyline);
  assert.deepEqual(result.map((item) => item.id), ["near", "passing"]);
  assert.equal(result[0].distanceMiles, 0);
  assert.ok(result[1].distanceMiles >= 5 && result[1].distanceMiles <= 10);
  assert.ok(milesToLine(augusta, decodeRoutePolyline(far.line)) > 100);
});
