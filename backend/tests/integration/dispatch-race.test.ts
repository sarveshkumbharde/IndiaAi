import { after, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../../src/infrastructure/database";
import { redis } from "../../src/infrastructure/redis";
import { dispatch, reserveNearest } from "../../src/worker/dispatch";
import { api, fixtures, place, pay, step, offers, accept, sleep, type Actor } from "../../scripts/client";

after(async () => {
  redis.disconnect();
  await db.$disconnect();
});

async function prepare(customer: Actor, restaurant: Actor) {
  const { id } = await place(customer, restaurant);
  await pay(id);
  await step(restaurant, id, "ACCEPTED");
  await step(restaurant, id, "READY");
  return id as string;
}

test("parallel dispatch and competing acceptances produce one assignment", async () => {
  const { customers: [c], restaurants: [r], riders } =
    await fixtures(20, { lat: 45 + Math.random(), lng: -100 });
  const id = await prepare(c, r);
  await Promise.all(Array.from({ length: 10 }, () => dispatch(id)));
  const live = await db.offer.findMany({ where: { orderId: id, phase: "PENDING" } });
  assert.equal(live.length, 1);
  const [offer] = live;
  const owner = riders.find(a => a.id === offer.rider)!;
  await Promise.all(riders.map(a => accept(a, offer.id, a.id === owner.id ? 200 : 404)));
  await Promise.all(Array.from({ length: 5 }, () => accept(owner, offer.id)));
  const order = await api("orders/" + id, c);
  assert.equal(order.rider_id, owner.id);
  assert.equal(order.events.filter((e: { kind: string }) => e.kind === "ASSIGNED").length, 1);
  assert.equal(await db.offer.count({ where: { orderId: id, acceptedAt: { not: null } } }), 1);
  await step(owner, id, "PICKED_UP");
  await step(owner, id, "DELIVERED");
  await dispatch(id);
  assert.equal(await db.offer.count({ where: { orderId: id } }), 1);
});

test("two restaurants share two slots and the database rejects a third slot", async () => {
  const { customers, restaurants, riders: [a] } = await fixtures(
    1, { lat: 34 + Math.random(), lng: -110 }, 2, 2, 2,
  );
  const ids = await Promise.all(Array.from({ length: 4 }, (_, i) =>
    prepare(customers[i % 2], restaurants[i % 2])));
  await Promise.all(ids.map(dispatch));
  const pending: { order_id: string; offer_id: string; slot: number }[] = await offers(a);
  assert.equal(pending.length, 2);
  assert.deepEqual(pending.map(o => o.slot).sort(), [1, 2]);
  const waiting = ids.filter(id => !pending.some(p => p.order_id === id));
  assert.equal(waiting.length, 2);
  await assert.rejects(db.offer.create({
    data: { orderId: waiting[0], rider: a.id, slot: 3, expires: new Date(Date.now() + 30000) },
  }), /Invalid rider capacity slot/);
  await Promise.all(pending.map(o => accept(a, o.offer_id)));
  const plan = await api("riders/" + a.id + "/itinerary", a);
  assert.deepEqual(plan.stops.map((s: { action: string }) => s.action), ["PICKUP", "PICKUP", "DROP", "DROP"]);
  assert.equal(new Set(plan.stops.map((s: {order_id: string}) => s.order_id)).size, 2);
  await api("riders/" + a.id + "/itinerary", customers[0], undefined, {}, 403);
  await Promise.all(waiting.map(dispatch));
  assert.equal(await db.offer.count({
    where: { rider: a.id, phase: { in: ["ASSIGNED", "PENDING"] } },
  }), 2);
  for (const o of pending) {
    await step(a, o.order_id, "PICKED_UP");
    await step(a, o.order_id, "DELIVERED");
  }
  await Promise.all(waiting.map(dispatch));
  const next = await offers(a);
  assert.deepEqual(next.map((o: {order_id: string}) => o.order_id).sort(), waiting.sort());
  for (const o of next) {
    await accept(a, o.offer_id);
    await step(a, o.order_id, "PICKED_UP");
    await step(a, o.order_id, "DELIVERED");
  }
});

test("a customer cancellation racing restaurant acceptance cannot overwrite a committed transition", async () => {
  const { customers: [c], restaurants: [r] } = await fixtures(0, { lat: 20, lng: -70 });
  const { id } = await place(c, r);
  await pay(id);
  const results = await Promise.allSettled([step(c, id, "CANCELLED"), step(r, id, "ACCEPTED")]);
  assert.equal(results.filter(x => x.status === "fulfilled").length, 1);
  const rejected = results.find(x => x.status === "rejected");
  assert.match(String(rejected?.reason), /409/);
  const order = await api("orders/" + id, c);
  assert.ok(["ACCEPTED", "CANCELLED"].includes(order.status));
  if (order.status === "ACCEPTED") await step(r, id, "CANCELLED");
});

test("admin cancellation races rider acceptance without leaking the slot", {
  skip: process.env.ENABLE_DEMO !== "true",
}, async () => {
  const admin = await api("login", undefined, { role: "ADMIN", password: process.env.DEMO_PASSWORD });
  const { customers: [c], restaurants: [r], riders: [a] } =
    await fixtures(1, { lat: 35 + Math.random(), lng: -90 }, 1);
  const id = await prepare(c, r);
  await dispatch(id);
  const [offer] = await offers(a);
  assert.equal(offer.order_id, id);
  const [cancelled, accepted] = await Promise.allSettled([
    step(admin, id, "CANCELLED"), accept(a, offer.offer_id),
  ]);
  assert.equal(cancelled.status, "fulfilled");
  if (accepted.status === "rejected") assert.match(String(accepted.reason), /409/);
  const audit = await api("admin/orders/" + id + "/audit", admin);
  assert.equal(audit.status, "CANCELLED");
  assert.equal(audit.offers.length, 1);
  assert.equal(audit.offers[0].phase, "CLOSED");
  assert.ok(audit.offers[0].closedAt);
  assert.equal(Boolean(audit.offers[0].acceptedAt), accepted.status === "fulfilled");
  await api("admin/orders/" + id + "/audit", c, undefined, {}, 403);
  assert.equal(await db.offer.count({
    where: { rider: a.id, phase: { in: ["ASSIGNED", "PENDING"] } },
  }), 0);
});

test("a failed GPS read rolls back and the worker recovers a lost dispatch lease", async () => {
  const { customers: [c], restaurants: [r], riders: [a] } =
    await fixtures(1, { lat: 25 + Math.random(), lng: -80 });
  const { id } = await place(c, r);
  await pay(id);
  await step(r, id, "ACCEPTED");
  // Reproduce the durable state after a process leases a job but dies before enqueueing.
  await db.order.update({
    where: { id },
    data: { status: "READY", dispatchAt: new Date(Date.now() + 60000) },
  });
  await assert.rejects(reserveNearest(id, async () => {
    throw Error("Injected GPS outage");
  }), /Injected GPS outage/);
  assert.equal(await db.offer.count({ where: { orderId: id } }), 0);
  await db.order.update({ where: { id }, data: { dispatchAt: new Date(0) } });
  for (let i = 0; i < 40; i++) {
    const [offer] = await offers(a);
    if (offer) {
      assert.equal(offer.order_id, id);
      await accept(a, offer.offer_id);
      await step(a, id, "PICKED_UP");
      await step(a, id, "DELIVERED");
      return;
    }
    await sleep(300);
  }
  assert.fail("The worker did not reclaim the abandoned order");
});

test("surge reaches a rider outside 5 km when local supply is exhausted", {
  skip: process.env.ENABLE_SURGE !== "true",
}, async () => {
  const { customers: [c], restaurants: [r], riders: [a] } = await fixtures(1, {lat: -45, lng: -68});
  await api("riders/" + a.id + "/location", a, {lat: -45.06, lng: -68});
  const id = await prepare(c, r);
  await dispatch(id);
  const [offer] = await offers(a);
  assert.equal(offer.order_id, id);
  await accept(a, offer.offer_id);
  await step(a, id, "PICKED_UP");
  await step(a, id, "DELIVERED");
});

test("support rate limit is scoped to one actor", async () => {
  const { customers: [a, b] } = await fixtures(0, {lat: 0, lng: 0}, 2, 1, 2);
  // Avoid straddling the fixed minute boundary during the burst.
  if (Date.now() % 60000 > 55000) await sleep(5100);
  for (let i = 0; i < 30; ++i) await api("support/ask", a, {}, {}, 422);
  await api("support/ask", a, {}, {}, 429);
  await api("support/ask", b, {}, {}, 422);
});
