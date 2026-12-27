import test from "node:test";
import assert from "node:assert/strict";
import { api, fixtures, place, step, pay } from "../../scripts/client";
test("ownership, idempotency conflict, invalid coordinates, cancellation and late payment", async () => {
  const {
    customers: [c],
    restaurants: [r],
    riders: [a],
  } = await fixtures(1, { lat: 0, lng: 0 });
  await api("orders", undefined, undefined, {}, 401);
  const { id } = await place(c, r, "cancel");
  await api(
    "orders",
    c,
    { restaurant_id: r.id, total: 123 },
    { "Idempotency-Key": "cancel" },
    409,
  );
  await api("riders/" + a.id + "/location", a, { lat: 91, lng: 0 }, {}, 422);
  await api("riders/" + a.id + "/offers", c, undefined, {}, 403);
  await api("support/ask", a, { order_id: id, question: "where?" }, {}, 403);
  await step(c, id, "ACCEPTED", 403);
  await step(c, id, "CANCELLED");
  await pay(id);
  const cancelled = await api("orders/" + id, c);
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.refundRequired, true);
  await step(r, id, "ACCEPTED", 409);
});
