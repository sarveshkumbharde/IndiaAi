import { redis } from "../../infrastructure/redis";
import { distance } from "../../shared/geo";
import { Order } from "@prisma/client";
export const active = (o: Order) =>
  o.status === "READY" || o.status === "PICKED_UP";
export async function tracking(o: Order) {
  const gps =
    o.rider && active(o)
      ? JSON.parse((await redis.get("gps:" + o.rider)) ?? "null")
      : null;
  const route = gps?.route?.orderId === o.id && gps.route.stage === o.status ? gps.route : null;
  const pickup = { lat: o.pickupLat, lng: o.pickupLng };
  const km = gps
    ? o.status === "PICKED_UP"
      ? distance(gps, o)
      : distance(gps, pickup) + distance(pickup, o)
    : distance(pickup, o);
  const elapsed = (Date.now() - o.changed.getTime()) / 60000;
  const extra = active(o)
    ? o.rider
      ? o.status === "READY"
        ? 2
        : 0
      : 5
    : Math.max(2, 15 - elapsed);
  const delay =
    o.status === "DELIVERED" || o.status === "CANCELLED"
      ? "COMPLETE"
      : o.rider && !gps
        ? "RIDER_LOCATION_STALE"
        : o.status === "READY" && !o.rider && elapsed > 3
          ? "RIDER_UNAVAILABLE"
          : o.status === "ACCEPTED" && elapsed > 15
            ? "RESTAURANT_DELAY"
            : o.status === "PICKED_UP" && elapsed > 20
              ? "TRANSIT_DELAY"
              : "NO_CONFIRMED_DELAY";
  return {
    location: gps ? { lat: gps.lat, lng: gps.lng, at: gps.at } : null,
    route_id: route?.id ?? null,
    remaining_metres: route?.metresLeft ?? null,
    eta_minutes:
      delay === "COMPLETE" || delay === "RIDER_LOCATION_STALE"
        ? null
        : Math.max(1, Math.ceil(((route ? route.metresLeft / 1000 : km * 1.3) * 60) / 24 + extra)),
    delay,
  };
}
