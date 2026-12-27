import { Prisma } from "@prisma/client";
import { db, locked, lockRider } from "../infrastructure/database";
import { redis } from "../infrastructure/redis";
import { env } from "../config/env";
import { distance } from "../shared/geo";
export async function dispatch(id: string) {
  return reserveNearest(id, rider => redis.get("gps:" + rider));
}

export async function reserveNearest(
  id: string,
  readPosition: (rider: string) => Promise<string | null>,
) {
  const order = await db.order.findUnique({ where: { id } });
  if (!order || order.status !== "READY" || order.rider) return;
  const surge = process.env.ENABLE_SURGE === "true";
  const local = env.RADIUS_KM;
  const radius = surge ? local * 2 : local;
  const near = (await redis.geosearch(
    "geo",
    "FROMLONLAT",
    order.pickupLng,
    order.pickupLat,
    "BYRADIUS",
    radius,
    "km",
    "ASC", "WITHDIST",
  )) as [string, string][];
  const distances = new Map(near.map(([key, km]) => [key, Number(km)]));
  if (!near.length) return;
  // Preserve GEO distance order and skip full riders without loading their order history.
  const candidates = await db.$queryRaw<{ id: string; free: number }[]>`
SELECT a.id, (a.capacity - busy.n)::int AS free FROM unnest(ARRAY[${Prisma.join(near.map(([key]) => key))}]::text[]) WITH ORDINALITY AS g(id,pos)
JOIN "Actor" a ON a.id=g.id
CROSS JOIN LATERAL (SELECT count(*) AS n FROM "Offer"
  WHERE rider=a.id AND phase IN ('PENDING','ASSIGNED')) busy
WHERE a.role='RIDER' AND a.demo=(SELECT demo FROM "Actor" WHERE id=${order.restaurant}) AND
 busy.n < a.capacity
 AND NOT EXISTS (SELECT 1 FROM "Offer" WHERE rider=a.id AND "orderId"=${id}
 AND created>now()-interval '60 seconds') ORDER BY g.pos`;
  let allowed = local;
  if (surge && candidates.some(a => distances.get(a.id)! > local)) {
    const supply = candidates.reduce((n, a) => n + (distances.get(a.id)! <= local ? a.free : 0), 0);
    const demand = await db.order.count({ where: {
      restaurant: order.restaurant, status: "READY", rider: null, dispatchAt: { not: null },
    } });
    if (demand > supply || Date.now() - order.changed.getTime() >= 60000) allowed = radius;
  }
  for (const a of candidates) {
    if (distances.get(a.id)! > allowed) break;
    const rider = a.id;
    const done = await db.$transaction(async (tx) => {
      const o = await locked(tx, id);
      if (
        o.status !== "READY" ||
        o.rider ||
        (await tx.offer.findFirst({ where: { orderId: id, phase: "PENDING" } }))
      )
        return true;
      const capacity = await lockRider(tx, rider);
      const slots = await tx.offer.findMany({
        where: { rider, phase: { in: ["PENDING", "ASSIGNED"] } },
        include: {
          order: {
            select: { lat: true, lng: true, pickupLat: true, pickupLng: true },
          },
        },
      });
      if (slots.length >= capacity) return false;
      if (
        process.env.ENABLE_BATCH === "true" &&
        slots.some(
          (s) =>
            distance(s.order, o) > 2 ||
            distance(
              { lat: s.order.pickupLat, lng: s.order.pickupLng },
              { lat: o.pickupLat, lng: o.pickupLng },
            ) > 1,
        )
      )
        return false;
      const gps = await readPosition(rider);
      if (!gps || distance(JSON.parse(gps), { lat: o.pickupLat, lng: o.pickupLng }) > allowed) return false;
      let slot = 1;
      while (slots.some((s) => s.slot === slot)) slot++;
      // PostgreSQL sets both timestamps at reservation time. The explicit value also
      // satisfies Prisma’s required expires field before the BEFORE INSERT trigger.
      const expires = new Date(Date.now() + 30000);
      await tx.offer.create({ data: { orderId: id, rider, slot, expires } });
      await tx.order.update({ where: { id }, data: { dispatchAt: null } });
      return true;
    });
    if (done) return;
  }
}
