import test from "node:test";
import assert from "node:assert/strict";
import { closeLoop, insertPoint, insertionIndex, isLoop, movePoint, removePoint, routeEnds } from "./routeShape.js";

const a = { lat: 33.47, lng: -82.02 }, b = { lat: 33.47, lng: -82.00 }, c = { lat: 33.49, lng: -82.00 }, d = { lat: 33.49, lng: -82.02 };

test("a new point goes between the neighbours it detours least from", () => {
  assert.equal(insertionIndex([a, b, c], { lat: 33.4701, lng: -82.01 }), 1);
  assert.equal(insertionIndex([a, b, c], { lat: 33.48, lng: -82.0001 }), 2);
  assert.deepEqual(insertPoint([a, b, c], { lat: 33.48, lng: -82.0001 }).map((p) => p.lat), [33.47, 33.47, 33.48, 33.49]);
});

test("closing a loop adds the start again; edits keep it closed", () => {
  const loop = closeLoop([a, b, c, d]);
  assert.ok(isLoop(loop) && loop.length === 5);
  assert.equal(closeLoop(loop).length, 5);
  assert.equal(closeLoop([a, b]).length, 2);
  const moved = movePoint(loop, 0, { lat: 33.46, lng: -82.03 });
  assert.deepEqual(moved[0], moved[4]);
  const removed = removePoint(loop, 0);
  assert.ok(isLoop(removed)); assert.deepEqual(removed[0], b); assert.equal(removed.length, 4);
  assert.deepEqual(removePoint([a, b, c], 1), [a, c]);
});

test("routes are described by their ends, or as joinable anywhere", () => {
  assert.equal(routeEnds({ start: "Park", destination: "Library", geometry: [a, b] }), "Park → Library");
  assert.equal(routeEnds({ start: "", destination: "", geometry: [a, b, c, a] }), "Loop, join anywhere");
  assert.equal(routeEnds({ start: "Park", destination: "", geometry: [a, b, c, a] }), "Loop from Park");
  assert.equal(routeEnds({ start: "", destination: "", geometry: [a, b] }), "Join anywhere along the route");
  assert.equal(routeEnds({ start: "Park", destination: "", geometry: [a, b] }), "From Park");
});
