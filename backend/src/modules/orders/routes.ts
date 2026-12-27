import { Router } from "express";
import { kitchens } from "../demo/catalog";
import { Order, Status } from "@prisma/client";
import { createHash } from "node:crypto";
import { scope, view, read } from "./access";
import { db, locked } from "../../infrastructure/database";
import { notify } from "../../infrastructure/redis";
import { check } from "../../shared/errors";
import { point } from "../../shared/geo";
import { tracking } from "../tracking/eta";
import { z } from "zod";
export const orders = Router();
orders.get("/menu", async (req, res) => {
  check(req.actor.demo, 403, "DEMO_ONLY");
  const rows = await db.actor.findMany({
    where: { demo: true, role: "RESTAURANT" },
    orderBy: { id: "asc" },
  });
  const restaurants = rows.flatMap(({ id, name, lat, lng }) => {
    const kitchen = kitchens.find(k => k.id === id);
    return kitchen ? [{ id, name, lat, lng, menu: kitchen.menu }] : [];
  });
  res.json({ restaurants, restaurant_id: restaurants[0]?.id, menu: restaurants[0]?.menu });
});
const create = z.object({
  restaurant_id: z.string().min(1),
  delivery_location: point.optional(),
  items: z
    .array(
      z.object({
        id: z.number().int().min(0),
        quantity: z.number().int().positive().max(50),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  total: z.number().positive().max(100000000).optional(),
});
orders.post("/orders", async (req, res) => {
  const a = req.actor;
  check(a.role === "CUSTOMER", 403, "CUSTOMER_ONLY");
  const key = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .parse(req.header("Idempotency-Key"));
  const body = create.parse(req.body);
  const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const restaurant = await db.actor.findFirst({
    where: { id: body.restaurant_id, role: "RESTAURANT", demo: a.demo },
  });
  check(restaurant, 404, "RESTAURANT_NOT_FOUND");
  const menu = kitchens.find(k => k.id === restaurant.id)?.menu ?? kitchens[0].menu;
  const items = body.items?.map(({ id, quantity }) => {
    check(id < menu.length, 422, "INVALID_MENU_ITEM");
    return { ...menu[id], quantity };
  }) ?? [];
  const total = items.length
    ? items.reduce((s, i) => s + i.quantity * i.price, 0)
    : !a.demo
      ? body.total
      : undefined;
  check(total && Number.isSafeInteger(total), 422, "INVALID_TOTAL_OR_ITEMS");
  const dest = body.delivery_location ?? a;
  const o = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${a.id + key},0))`;
    const prior = await tx.order.findUnique({
      where: { customer_key: { customer: a.id, key } },
    });
    if (prior) {
      check(hash === prior.hash, 409, "IDEMPOTENCY_CONFLICT");
      return prior;
    }
    return tx.order.create({
      data: {
        customer: a.id,
        restaurant: restaurant.id,
        lat: dest.lat,
        lng: dest.lng,
        pickupLat: restaurant.lat,
        pickupLng: restaurant.lng,
        key,
        hash,
        items,
        total,
        events: { create: { kind: "PLACED" } },
      },
    });
  });
  res.status(201).json(view(o));
});
orders.get("/orders", async (req, res) => {
  const list = await db.order.findMany({
    where: scope(req.actor),
    include: {
      restaurantActor: { select: { name: true } },
      riderActor: { select: { name: true } },
      customerActor: { select: { name: true } },
    },
    orderBy: { created: "desc" },
    take: 100,
  });
  res.json({
    orders: await Promise.all(
      list.map(async ({ restaurantActor, riderActor, customerActor, ...o }) => ({
        ...view(o), ...(await tracking(o)),
        restaurantName: restaurantActor.name,
        customerName: customerActor.name,
        riderName: riderActor?.name,
      })),
    ),
  });
});
orders.get("/orders/:id", async (req, res) => {
  const o = await read(req.actor, req.params.id);
  res.json({
    ...view(o),
    ...(await tracking(o)),
    events: await db.event.findMany({
      where: { orderId: o.id },
      orderBy: { id: "asc" },
    }),
  });
});
const next: Partial<Record<Status, Status>> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "READY",
  READY: "PICKED_UP",
  PICKED_UP: "DELIVERED",
};
orders.post("/orders/:id/status", async (req, res) => {
  const a = req.actor,
    status = z.nativeEnum(Status).parse(req.body?.status);
  const o = await db.$transaction(async (tx) => {
    const order = await locked(tx, req.params.id);
    const admin = a.role === "ADMIN";
    if (status === "CANCELLED") {
      check(
        admin || a.id === order.customer || a.id === order.restaurant,
        403,
        "FORBIDDEN",
      );
      check(
        order.status === "PLACED" ||
          (order.status === "ACCEPTED" && a.id !== order.customer) ||
          (admin && order.status === "READY"),
        409,
        "INVALID_TRANSITION",
      );
    } else {
      check(
        admin ||
          a.id ===
            (["READY", "ACCEPTED"].includes(status)
              ? order.restaurant
              : order.rider),
        403,
        "FORBIDDEN",
      );
      check(order.paid, 409, "PAYMENT_REQUIRED");
      check(
        next[order.status] === status &&
          (status !== "PICKED_UP" || order.rider),
        409,
        "INVALID_TRANSITION",
      );
    }
    if (status === "CANCELLED" || status === "DELIVERED") {
      await tx.offer.updateMany({
        where: { orderId: order.id, phase: { in: ["ASSIGNED", "PENDING"] } },
        data: { phase: "CLOSED" },
      });
    }
    // The row stays locked through validation, update and event recording.
    // Use one database timestamp and one round trip for both writes.
    const [updated] = await tx.$queryRaw<Order[]>`
      WITH stamp AS (SELECT clock_timestamp() AT TIME ZONE 'UTC' AS ts),
      changed_order AS (
        UPDATE "Order" SET status = ${status}::"Status", changed = stamp.ts,
          "dispatchAt" = CASE WHEN ${status === "READY"} THEN stamp.ts ELSE NULL END,
          "refundRequired" = ${status === "CANCELLED" && order.paid}
        FROM stamp WHERE id = ${order.id} RETURNING "Order".*
      ), recorded AS (
        INSERT INTO "Event" ("orderId", kind, at)
        SELECT id, status::text, changed FROM changed_order
      )
      SELECT * FROM changed_order`;
    return updated;
  });
  await notify(o.id);
  res.json(view(o));
});
