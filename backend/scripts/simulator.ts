import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { db } from "../src/infrastructure/database";
import { snapshot } from "./simulation/snapshot";
import {
  api,
  fixtures,
  pay,
  sleep,
  place,
  step,
  offers,
  accept,
} from "./client";
async function main() {
  const n = Number(process.argv[2] ?? 200),
    duration = Number(process.argv[3] ?? 120) * 1000;
  if (!Number.isSafeInteger(n) || n < 1 || !Number.isFinite(duration) || duration <= 0)
    throw Error("Expected a positive order count and duration in seconds");
  const runId = randomUUID();
  console.log("Simulation", runId);
  // Spread synthetic runs across distinct cells so back-to-back runs do not
  // inherit still-online riders from the previous 60-second GPS window.
  const cell = parseInt(runId.slice(0, 6), 16);
  const near = { lat: 10 + (cell % 64) * 0.25, lng: 72 + (Math.floor(cell / 64) % 64) * 0.25 };
  const {
    customers,
    restaurants,
    riders,
  } = await fixtures(100, near, 2, 5, 10);
  const start = Date.now(),
    ready = new Map<string, number>(),
    assigned = new Map<string, string>(),
    latency: number[] = [];
  const owners = new Map<string, (typeof customers)[number]>();
  let delivered = 0;
  // Wait for in-flight work to finish even if one rider or producer fails.
  const results = await Promise.allSettled([
    ...Array.from({ length: 10 }, async (_, i) => {
      for (let k = i; k < n; k += 10) {
        await sleep(Math.max(0, start + (duration * 0.7 * k) / n - Date.now()));
        const c = customers[k % customers.length];
        const r = restaurants[Math.floor(k / 2) % restaurants.length];
        const { id } = await place(c, r);
        owners.set(id, c);
        await pay(id);
        await step(r, id, "ACCEPTED");
        ready.set(id, Date.now());
        await step(r, id, "READY");
      }
    }),
    ...riders.map(async (a, i) => {
      let ping = 0;
      const active = new Map<string, number>();
      while (Date.now() - start < duration && delivered < n) {
        const t = Date.now();
        if (t - ping >= 5000) {
          await api("riders/" + a.id + "/location", a, {
            lat: near.lat + Math.sin(i + t / 10000) * 0.01,
            lng: near.lng + i * 0.0001,
          });
          ping = t;
        }
        for (const [id, when] of active)
          if (t >= when) {
            await step(a, id, "DELIVERED");
            active.delete(id);
            delivered++;
          }
        for (const offer of await offers(a)) {
          const id = offer.order_id;
          if (!ready.has(id)) continue;
          const result = await accept(a, offer.offer_id);
          if (result.id !== id || result.rider_id !== a.id) throw Error("Wrong assignment");
          if (assigned.has(id) || active.size >= 2)
            throw Error("Assignment invariant violated for " + id + " on rider " + a.id);
          assigned.set(id, a.id);
          latency.push(Date.now() - ready.get(id)!);
          await step(a, id, "PICKED_UP");
          active.set(id, Date.now() + 12000);
        }
        await sleep(1700 + Math.random() * 500);
      }
    }),
  ]);
  const errors: string[] = [];
  for (const result of results) {
    if (result.status === "rejected") errors.push(String(result.reason));
  }
  const ids = [...owners.keys()];
  const audit = await snapshot(customers.map(c => c.id), riders.map(r => r.id), ids, assigned);

  // Keep the customer-facing check independent from the database snapshot.
  let audited = 0;
  for (let i = 0; i < ids.length; i += 10) {
    const checks = await Promise.allSettled(ids.slice(i, i + 10).map(async id => {
      const order = await api("orders/" + id, owners.get(id)!);
      const events = order.events.filter((e: { kind: string }) => e.kind === "ASSIGNED");
      if (order.id !== id || events.length !== 1 || order.rider_id !== assigned.get(id) ||
          order.status !== "DELIVERED")
        throw Error("Inconsistent customer history for " + id);
      audited++;
    }));
    for (const result of checks) {
      if (result.status === "rejected") errors.push(String(result.reason));
    }
  }

  latency.sort((a, b) => a - b);
  const summary = {
    requested: n, created: owners.size, ready: ready.size, audited,
    assigned: assigned.size, delivered, backlog: n - delivered,
    p95ReadyToAcceptMs: latency[Math.ceil(0.95 * latency.length) - 1] ?? null,
    ...audit.summary, simulationErrors: errors.length,
  };
  const passed = !errors.length && audited === n && delivered === n && assigned.size === n &&
    summary.ordersAudited === n && summary.deliveredInDb === n && summary.ridersAudited === 100 &&
    !summary.assignmentIssues && !summary.riderIssues && !summary.scopeIssues;
  const status = passed ? "PASS" : "FAIL";
  const path = `tmp/simulations/${runId}.json`;
  await mkdir("tmp/simulations", { recursive: true });
  await writeFile(path, JSON.stringify({
    runId, startedAt: new Date(start), durationSeconds: duration / 1000, status,
    ...audit, summary, errors,
  }, null, 2), { flag: "wx" });

  console.table(audit.perRider.map(({ problems, ...row }) => ({
    ...row, check: problems.length ? "FAIL" : "PASS",
  })));
  console.log("Simulation " + status, summary);
  console.log("Report: " + path);
  if (!passed) {
    for (const reason of [...errors, ...audit.scopeIssues].slice(0, 5)) console.error(reason);
    process.exitCode = 1;
  }
}

main().catch(e => {
  console.error("Simulation or audit failed", e);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
