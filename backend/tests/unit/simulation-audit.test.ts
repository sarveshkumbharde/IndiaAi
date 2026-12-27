import assert from "node:assert/strict";
import test from "node:test";
import { auditRider, auditRun } from "../../scripts/simulation/audit";

const rider = { id: "r", capacity: 2 };
const other = { id: "s", capacity: 2 };
const order = { id: "o", rider: "r", status: "DELIVERED" as const, events: [{ id: 1 }] };
const offer = {
  id: "a", orderId: "o", rider: "r", slot: 1, phase: "CLOSED" as const,
  created: new Date(10), acceptedAt: new Date(12), closedAt: new Date(25),
};
const expired = {
  ...offer, id: "b", phase: "EXPIRED" as const,
  created: new Date(1), acceptedAt: null, closedAt: new Date(10),
};
const observed = new Map([["o", "r"]]);

test("expired offer and immediate slot reuse are legal, idle riders are reported", () => {
  const audit = auditRun([order], [offer, expired], [rider, other], observed, ["o"], ["r", "s"]);
  assert.equal(audit.summary.assignmentIssues, 0);
  assert.equal(audit.summary.riderIssues, 0);
  assert.equal(audit.perRider[0].peakReserved, 1);
  assert.equal(audit.perRider[0].expired, 1);
  assert.equal(audit.perRider[1].offers, 0);
});

test("a past capacity breach includes pending slots even when all reservations are now closed", () => {
  const report = auditRider(rider, [
    offer, { ...offer, id: "c", orderId: "p", slot: 2 },
    { ...expired, orderId: "q", closedAt: new Date(16) },
  ], new Set());
  assert.equal(report.peakReserved, 3);
  assert.equal(report.peakAccepted, 2);
  assert.equal(report.openSlotsUsed, 0);
  assert.match(report.problems.join(" "), /Over capacity/);
});

test("an open reservation cannot share a slot even below the capacity limit", () => {
  const report = auditRider(rider, [
    offer, { ...expired, phase: "PENDING", closedAt: null },
  ], new Set());
  assert.equal(report.peakReserved, 2);
  assert.equal(report.openSlotsUsed, 1);
  assert.match(report.problems.join(" "), /Overlapping/);
});

test("multiple riders accepting one order fail even with a single event", () => {
  const audit = auditRun([order], [offer, { ...offer, id: "c", rider: "s" }],
    [rider, other], observed, ["o"], ["r", "s"]);
  assert.equal(audit.summary.duplicateAssignments, 1);
  assert.equal(audit.summary.assignmentIssues, 1);
});

test("missing rows, outside work and conflicting owner or event records fail the audit", () => {
  const audit = auditRun([{ ...order, events: [] }], [offer, { ...expired, orderId: "outside" }],
    [rider], new Map([["o", "s"]]), ["o", "missing"], ["r", "s"]);
  assert.equal(audit.summary.scopeIssues, 3);
  assert.equal(audit.perOrder[0].problems.length, 2);
});
