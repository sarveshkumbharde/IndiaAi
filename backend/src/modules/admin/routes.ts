import { Router } from "express";
import { db } from "../../infrastructure/database";
import { redis } from "../../infrastructure/redis";
import { check } from "../../shared/errors";

export const admin = Router();
admin.use(["/fleet", "/admin"], (req, _, next) => {
  check(req.actor.role === "ADMIN", 403, "FORBIDDEN");
  next();
});

admin.get("/fleet", async (_, res) => {
  const ids = await redis.zrangebyscore("seen", Date.now() - 60000, "+inf");
  const [positions, actors, restaurants, [metrics]] = await Promise.all([
    ids.length ? redis.mget(...ids.map(id => "gps:" + id)) : [],
    db.actor.findMany({
      where: { role: "RIDER", OR: [
        { id: { in: ids } },
        { offers: { some: { phase: { in: ["PENDING", "ASSIGNED"] } } } },
      ] },
      select: {
        id: true, name: true, capacity: true,
        offers: {
          where: { phase: { in: ["PENDING", "ASSIGNED"] } },
          select: { orderId: true, phase: true, slot: true, expires: true },
          orderBy: { slot: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
    db.actor.findMany({
      where: { role: "RESTAURANT", demo: true },
      select: { id: true, name: true, lat: true, lng: true },
    }),
    db.$queryRaw<{ waiting: number; active: number; duplicates: number; overflow: number; pending: number }[]>`
      WITH live AS (
        SELECT rider,slot,phase,"orderId" FROM "Offer" WHERE phase IN ('PENDING','ASSIGNED')
      )
      SELECT
        (SELECT count(*)::int FROM "Order" WHERE status='READY' AND rider IS NULL) AS waiting,
        (SELECT count(*)::int FROM live WHERE phase='ASSIGNED') AS active,
        (SELECT count(*)::int FROM live WHERE phase='PENDING') AS pending,
        (SELECT count(*)::int FROM (
          SELECT "orderId" FROM "Offer" WHERE "acceptedAt" IS NOT NULL
          GROUP BY "orderId" HAVING count(*) > 1
        ) conflicts) AS duplicates,
        (SELECT count(*)::int FROM (
          SELECT l.rider FROM live l JOIN "Actor" a ON a.id=l.rider
          GROUP BY l.rider,a.capacity HAVING count(*)>a.capacity OR max(l.slot)>a.capacity
        ) overloaded) AS overflow`,
  ]);
  const points = new Map(ids.map((id, i) => [id, positions[i]]));
  const loads = actors.map(a => {
    const p = points.get(a.id);
    return { ...a, location: p ? JSON.parse(p) : null };
  });
  res.json({
    riders: loads.flatMap(a => a.location ? [{ ...a.location, id: a.id, name: a.name }] : []),
    restaurants, loads, metrics,
  });
});

admin.get("/admin/orders/:id/audit", async (req, res) => {
  const history = await db.order.findUnique({
    where: { id: req.params.id },
    select: {
      id: true, status: true, rider: true,
      events: { orderBy: { id: "asc" } },
      offers: {
        orderBy: { created: "asc" },
        include: { actor: { select: { name: true } } },
      },
    },
  });
  check(history, 404, "ORDER_NOT_FOUND");
  res.json(history);
});
