import { test } from "node:test";
import assert from "node:assert/strict";
import { itinerary } from "../../src/modules/riders/itinerary";

test("paired route picks the nearer pickup first and omits completed pickups", () => {
  const a = { id: "a", status: "READY" as const, pickupLat: 0, pickupLng: 0.006, lat: 0, lng: 0.02 };
  const b = { ...a, id: "b", pickupLng: 0.001, lng: 0.015 };
  const origin = {lat: 0, lng: 0};
  const plan = itinerary(origin, [a, b]);
  assert.deepEqual(plan.stops.map(s => s.order_id), ["b", "a", "b", "a"]);
  assert.equal(plan.distance_metres, 2224);
  const updated = itinerary(origin, [a, { ...b, status: "PICKED_UP" }]);
  assert.deepEqual(updated.stops.map(s => s.action), ["PICKUP", "DROP", "DROP"]);
});