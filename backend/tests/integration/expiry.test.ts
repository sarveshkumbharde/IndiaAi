import test from "node:test";
import assert from "node:assert/strict";
import {
  api,
  fixtures,
  place,
  pay,
  step,
  offers,
  accept,
  sleep,
} from "../../scripts/client";
test(
  "nearest eligible rider, timeout and reassignment",
  { timeout: 150_000 },
  async (t) => {
    const near = { lat: -30 + Math.random() * 5, lng: 120 + Math.random() * 15 };
    const {
      customers: [c],
      restaurants: [r],
      riders: [first, second],
    } = await fixtures(2, near);
    const farther = { ...near, lng: near.lng + 0.01 };
    // Keep both riders online without leaving background timers after a failure.
    let nextPing = 0;
    async function refreshLocations() {
      t.signal.throwIfAborted();
      if (Date.now() < nextPing) return;
      await Promise.all([
        api("riders/" + first.id + "/location", first, near),
        api("riders/" + second.id + "/location", second, farther),
      ]);
      nextPing = Date.now() + 5_000;
    }

    const { id } = await place(c, r);
    await api("orders/" + id, first, undefined, {}, 404);
    await pay(id);
    await step(r, id, "READY", 409);
    await step(r, id, "ACCEPTED");
    await refreshLocations();
    await step(r, id, "READY");

    async function waitOffer(a: typeof first, stage: string) {
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        await refreshLocations();
        const [offer] = await offers(a);
        if (offer) {
          assert.equal(offer.order_id, id);
          return offer;
        }
        await sleep(500);
      }
      throw Error(stage + " timed out after 25s for order " + id);
    }

    const pending = await waitOffer(first, "Nearest rider dispatch");
    assert.equal((await offers(second)).length, 0);
    const expiresAt = Date.parse(pending.expires_at);
    assert.ok(Number.isFinite(expiresAt), "Missing or invalid offer expiry");
    while (Date.now() < expiresAt) {
      await refreshLocations();
      await sleep(Math.max(0, Math.min(nextPing, expiresAt) - Date.now()));
    }

    const next = await waitOffer(second, "Reassignment after expiry");
    assert.notEqual(next.offer_id, pending.offer_id);
    const [rejected, claimed] = await Promise.all([
      accept(first, pending.offer_id, 409),
      accept(second, next.offer_id),
    ]);
    assert.equal(rejected.error.code, "OFFER_EXPIRED");
    assert.equal(claimed.rider_id, second.id);
    await accept(first, pending.offer_id, 409);
    await step(second, id, "PICKED_UP");
    await step(second, id, "DELIVERED");
  },
);
