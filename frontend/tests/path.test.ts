import assert from "node:assert/strict";
import test from "node:test";
import { advance, lengthOf, metres, segment } from "../src/components/path";

const a = { lat: 18.52, lng: 73.856 };
const bend = { lat: 18.521, lng: 73.856 };
const b = { lat: 18.521, lng: 73.857 };
const path = [a, bend, b];

test("interpolation follows an L-shaped road through its corner", () => {
  const part = segment(path, lengthOf(path) - 15, 30);
  assert.ok(part.includes(bend));
  assert.ok(Math.abs(lengthOf(part) - (lengthOf(path) - 45)) < 0.01);
  assert.ok(metres(advance(part, metres(a, bend) - 15)[0], bend) < 0.01);
});

test("release and pickup at identical coordinates never produce an invalid position", () => {
  const joined = [a, bend, bend, b];
  assert.deepEqual(advance(joined, metres(a, bend))[0], bend);
  assert.deepEqual(advance(joined, 10000), [b]);
  assert.equal(lengthOf([a, a]), 0);
});

test("remaining distance distinguishes the two passes of a return trip", () => {
  const trip = [a, bend, b, bend, a];
  const last = segment(trip, metres(bend, a), 0);
  assert.ok(metres(last[0], bend) < 0.01);
  assert.ok(metres(last[last.length - 1], a) < 0.01);
  assert.ok(!last.includes(b));
});
