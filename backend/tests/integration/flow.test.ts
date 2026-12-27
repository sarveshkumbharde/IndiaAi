import test from "node:test";
import assert from "node:assert/strict";
import {
  api,
  base,
  fixtures,
  pay,
  sleep,
  place,
  step,
  offers,
  accept,
} from "../../scripts/client";
test("payment, parallel READY, capacity reservation, authenticated SSE and delivery", async () => {
  const near = { lat: 10 + Math.random() * 30, lng: 74 };
  const {
    customers: [c],
    restaurants: [r],
    riders: [a],
  } = await fixtures(1, near, 1);
  const copies = await Promise.all(
    Array.from({ length: 10 }, () => place(c, r, "retry")),
  );
  assert.equal(new Set(copies.map((o) => o.id)).size, 1);
  const id = copies[0].id;
  await step(r, id, "ACCEPTED", 409);
  await api(
    "payments/webhook",
    undefined,
    {},
    { "X-Signature": "t=1,v1=bad" },
    401,
  );
  const other = await place(c, r);
  await Promise.all(
    [id, other.id].map(async (key) => {
      await pay(key);
      await pay(key, 409);
      await step(r, key, "ACCEPTED");
      await step(r, key, "READY");
    }),
  );
  let pending = [];
  for (let i = 0; i < 50 && !pending.length; i++) {
    await sleep(200);
    pending = await offers(a);
  }
  await sleep(500);
  assert.equal((await offers(a)).length, 1);
  const { offer_id, order_id } = pending[0];
  const results = await Promise.all(
    Array.from({ length: 5 }, () => accept(a, offer_id)),
  );
  assert.ok(results.every((o) => o.rider_id === a.id));
  const stream = await fetch(base + "/api/orders/" + order_id + "/track", {
    headers: { Authorization: "Bearer " + c.token },
    signal: AbortSignal.timeout(6000),
  });
  const reader = stream.body!.getReader();
  assert.match(
    new TextDecoder().decode((await reader.read()).value),
    /eta_minutes/,
  );
  await api("riders/" + a.id + "/location", a, { ...near, lng: 74.001 });
  assert.match(new TextDecoder().decode((await reader.read()).value), /74.001/);
  await reader.cancel();
  await step(a, order_id, "PICKED_UP");
  const question = { order_id, question: "Where is my order?" };
  for (const [prompt, expected] of [[question.question, "getTracking"], ["Why is it late?", "classifyDelay"]]) {
    const reply = await api("support/ask", c, { order_id, question: prompt });
    assert.equal(reply.status, "PICKED_UP");
    assert.equal(reply.tool, expected);
    assert.equal(reply.delay, "NO_CONFIRMED_DELAY");
    assert.match(reply.answer, /PICKED_UP/);
    console.log(expected, reply.routing);
    if (!process.env.GEMINI_API_KEY?.trim()) assert.equal(reply.routing, "fallback");
  }
  await step(a, order_id, "DELIVERED");
  const remaining = order_id === id ? other.id : id;
  let next = [];
  for (let i = 0; i < 50 && !next.length; i++) {
    await sleep(200);
    next = await offers(a);
  }
  assert.equal(next[0].order_id, remaining);
  await accept(a, next[0].offer_id);
  await step(a, remaining, "PICKED_UP");
  await step(a, remaining, "DELIVERED");
});
