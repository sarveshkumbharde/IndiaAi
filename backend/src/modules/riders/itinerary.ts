import { distance, type Point } from "../../shared/geo";
import type { Order } from "@prisma/client";

type Trip = Pick<Order, "id" | "status" | "pickupLat" | "pickupLng" | "lat" | "lng">;
type Stop = Point & { order_id: string; action: "PICKUP" | "DROP" };

// Enumerate both pickup sequences and both drop sequences for each pair.
// For larger capacities, complete one pair before starting the next.
export function itinerary(origin: Point, orders: Trip[]) {
  const stops: Stop[] = [];
  let km = 0;
  for (let i = 0; i < orders.length; i += 2) {
    const pair = orders.slice(i, i + 2);
    const pickups: Stop[] = pair.filter(o => o.status === "READY").map(o => ({
      order_id: o.id, action: "PICKUP", lat: o.pickupLat, lng: o.pickupLng,
    }));
    const drops: Stop[] = pair.map(o => ({
      order_id: o.id, action: "DROP", lat: o.lat, lng: o.lng,
    }));
    let best = Infinity;
    let plan: Stop[] = [];
    for (const first of [pickups, [...pickups].reverse()]) {
      for (const last of [drops, [...drops].reverse()]) {
        const path = [...first, ...last];
        const cost = path.reduce((sum, stop, j) => sum + distance(path[j - 1] ?? origin, stop), 0);
        if (cost < best) { best = cost; plan = path; }
      }
    }
    stops.push(...plan);
    origin = plan[plan.length - 1];
    km += best;
  }
  return { stops, distance_metres: Math.round(km * 1000) };
}
