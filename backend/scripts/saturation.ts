import assert from "node:assert/strict";
import { api, fixtures, pay, place, step, offers, accept, sleep } from "./client";
import { db } from "../src/infrastructure/database";
import { redis } from "../src/infrastructure/redis";
import { dispatch } from "../src/worker/dispatch";

// Run against a dedicated evaluation stack. The API, worker and this process
// must all use the same database and Redis instance.
async function main() {
  const near = { lat: -40 + Math.random() * 5, lng: 140 };
  const { customers, restaurants, riders: [a] } = await fixtures(1, near, 2, 5, 10);
  const ids: string[] = [];
  const heartbeat = setInterval(() => {
    void api("riders/" + a.id + "/location", a, near).catch(console.error);
  }, 5000);
  try {
    for (let round = 0; round < 5; round++) {
      await Promise.all(customers.map(async (c, i) => {
        const r = restaurants[i % restaurants.length];
        const { id } = await place(c, r);
        await pay(id);
        await step(r, id, "ACCEPTED");
        ids.push(id);
      }));
    }
    const rows = await db.order.findMany({ where: { id: { in: ids } } });
    assert.equal(rows.length, 50, "Check the database and API target");
    await Promise.all(rows.map(row => step(restaurants.find(r => r.id === row.restaurant)!, row.id, "READY")));
    await Promise.all(ids.map(dispatch));
    const waiting = new Set(ids);
    let highWater = 0;
    while (waiting.size) {
      const pending: { offer_id: string; order_id: string }[] = await offers(a);
      if (!pending.length) {
        await Promise.all([...waiting].slice(0, 2).map(dispatch));
        await sleep(250);
        if (!(await offers(a)).length) throw Error("No progress. Check rider availability and worker.");
        continue;
      }
      assert.ok(pending.length <= 2);
      const claimed = await Promise.all(pending.map(o => accept(a, o.offer_id)));
      const load = await db.offer.count({ where: { rider: a.id, phase: { in: ["PENDING", "ASSIGNED"] } } });
      highWater = Math.max(highWater, load);
      assert.ok(load <= 2);
      for (const o of claimed) {
        assert.equal(o.rider_id, a.id);
        assert.ok(waiting.delete(o.id), "Duplicate assignment");
      }
      await Promise.all(claimed.map(async o => {
        await step(a, o.id, "PICKED_UP");
        await step(a, o.id, "DELIVERED");
      }));
    }
    const history = await db.offer.findMany({
      where: { orderId: { in: ids }, acceptedAt: { not: null } },
      orderBy: { created: "asc" },
    });
    assert.equal(history.length, 50);
    assert.equal(new Set(history.map(o => o.orderId)).size, 50);
    const lastRelease = new Map<number, number>();
    for (const o of history) {
      assert.ok(o.slot === 1 || o.slot === 2);
      assert.ok(o.closedAt && o.created.getTime() >= (lastRelease.get(o.slot) ?? 0));
      lastRelease.set(o.slot, o.closedAt.getTime());
    }
    console.log({ orders: ids.length, uniqueAssignments: history.length, highWater });
  } finally {
    clearInterval(heartbeat);
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  redis.disconnect();
  await db.$disconnect();
});
