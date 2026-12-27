import { itinerary } from "./itinerary";
import { Router } from "express";
import { db, lockRider, locked } from "../../infrastructure/database";
import { notify, redis } from "../../infrastructure/redis";
import { check } from "../../shared/errors";
import { point } from "../../shared/geo";
import { progress } from "../tracking/routes";
import { ping } from "./location";
import { view } from "../orders/access";
export const riders = Router();
riders.post("/riders/:id/location", async (req, res) => {
  check(
    req.actor.role === "RIDER" && req.actor.id === req.params.id,
    403,
    "FORBIDDEN",
  );
  const position = point.extend({ route: progress.optional() }).parse(req.body);
  if (position.route) check(req.actor.demo, 403, "FORBIDDEN");
  await ping(req.actor.id, position);
  res.json({ ok: true });
});
riders.get("/riders/:id/offers", async (req, res) => {
  check(
    req.actor.id === req.params.id && req.actor.role === "RIDER",
    403,
    "FORBIDDEN",
  );
  const offers = await db.offer.findMany({
    include: { order: { select: { restaurantActor: { select: { name: true } } } } },
    where: {
      rider: req.actor.id,
      phase: "PENDING",
      expires: { gt: new Date() },
    },
  });
  res.json({
    offers: offers.map((o) => ({
      offer_id: o.id,
      order_id: o.orderId,
      expires_at: o.expires,
      slot: o.slot,
      restaurant: o.order.restaurantActor.name,
    })),
  });
});
riders.post("/riders/:id/offers/:offerId/accept", async (req, res) => {
  const rider = req.actor.id;
  check(
    req.actor.role === "RIDER" && req.params.id === rider,
    403,
    "FORBIDDEN",
  );
  const where = { id: req.params.offerId };
  const initial = await db.offer.findUnique({ where });
  check(initial?.rider === rider, 404, "OFFER_NOT_FOUND");
  const o = await db.$transaction(async (tx) => {
    const order = await locked(tx, initial.orderId);
    const capacity = await lockRider(tx, rider);
    const offer = await tx.offer.findUniqueOrThrow({ where });
    if (offer.phase === "ASSIGNED" && order.rider === rider) return order;
    check(offer.slot >= 1 && offer.slot <= capacity, 409, "CAPACITY_EXCEEDED");
    check(
      order.status === "READY" && !order.rider && offer.phase === "PENDING",
      409,
      "OFFER_EXPIRED",
    );
    check(await redis.exists("gps:" + rider), 409, "RIDER_OFFLINE");
    // Check the deadline in the write itself, even if the process paused after locking.
    const claimed = await tx.$executeRaw`UPDATE "Offer" SET phase='ASSIGNED'
      WHERE id=${offer.id} AND phase='PENDING' AND expires > clock_timestamp() AT TIME ZONE 'UTC'`;
    check(claimed === 1, 409, "OFFER_EXPIRED");
    return tx.order.update({
      where: { id: order.id },
      data: {
        rider,
        dispatchAt: null,
        events: { create: { kind: "ASSIGNED" } },
      },
    });
  });
  await notify(o.id);
  res.json(view(o));
});
riders.get("/riders/:id/itinerary", async (req, res) => {
  check(req.actor.role === "RIDER" && req.actor.id === req.params.id, 403, "FORBIDDEN");
  const gps = await redis.get("gps:" + req.actor.id);
  check(gps, 409, "RIDER_OFFLINE");
  const active = await db.order.findMany({
    where: { rider: req.actor.id, status: { in: ["READY", "PICKED_UP"] } },
    orderBy: [{ changed: "asc" }, { id: "asc" }],
  });
  res.json(itinerary(JSON.parse(gps), active));
});
