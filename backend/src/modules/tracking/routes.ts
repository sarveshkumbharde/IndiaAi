import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { redis } from "../../infrastructure/redis";
import { distance, point } from "../../shared/geo";
import { check } from "../../shared/errors";
import { read } from "../orders/access";

export const routes = Router();
const leg = z.array(point).min(2).max(1200);
const plan = z.object({ approach: leg.optional(), delivery: leg });
export const progress = z.object({
  id: z.string().uuid(),
  orderId: z.string().max(80),
  stage: z.enum(["READY", "PICKED_UP"]),
  metresLeft: z.number().min(0).max(500000),
});
export const routeKey = (order: string, rider: string, id: string) =>
  "trip:" + order + ":" + rider + ":" + id;

// Only the assigned demo rider can publish geometry. Never request routing for GPS.
routes.post("/orders/:id/route", async (req, res) => {
  check(req.actor.demo && req.actor.role === "RIDER", 403, "FORBIDDEN");
  const o = await read(req.actor, req.params.id);
  check(o.rider === req.actor.id && ["READY", "PICKED_UP"].includes(o.status), 409, "INACTIVE_TRIP");
  const { approach, delivery } = plan.parse(req.body);
  const pickup = { lat: o.pickupLat, lng: o.pickupLng };
  check(distance(delivery[delivery.length - 1], o) < 0.025, 422, "INVALID_DESTINATION");
  if (o.status === "READY") {
    check(approach && distance(approach[approach.length - 1], pickup) < 0.025 &&
      distance(delivery[0], pickup) < 0.025, 422, "INVALID_PICKUP");
  }
  const id = randomUUID();
  await redis.set(routeKey(o.id, req.actor.id, id), JSON.stringify({ approach, delivery }), "EX", 7200);
  res.json({ id });
});
