import { Router } from "express";
import { read, view } from "../orders/access";
import { routeKey } from "./routes";
import { active, tracking } from "./eta";
import { check } from "../../shared/errors";
import { redis } from "../../infrastructure/redis";
export const live = Router();
const listeners = new Map<string, Set<() => void>>();
function subscribe(topic: string, fn: () => void) {
  const group = listeners.get(topic) ?? new Set<() => void>();
  group.add(fn);
  listeners.set(topic, group);
  return () => {
    group.delete(fn);
    if (!group.size) listeners.delete(topic);
  };
}
const sub = redis.duplicate();
sub.subscribe("live");
sub.on("message", (_, topic) => listeners.get(topic)?.forEach((fn) => fn()));
live.get("/orders/:id/track", async (req, res) => {
  const id = req.params.id,
    a = req.actor;
  check(a.role === "CUSTOMER" || a.role === "ADMIN", 403, "FORBIDDEN");
  let o = await read(a, id);
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  let sentRoute: string | null = null;
  let watched: string | null = null;
  let stopGps: () => void = () => {};
  let busy = false,
    dirty = false;
  async function update() {
    dirty = true;
    if (busy) return;
    busy = true;
    try {
      while (dirty && !res.destroyed) {
        dirty = false;
        o = await read(a, id);
        if (res.destroyed) return;
        const rider = active(o) ? o.rider : null;
        if (watched !== rider) {
          stopGps();
          watched = rider;
          stopGps = rider ? subscribe("gps:" + rider, update) : () => {};
        }
        const data = { ...view(o), ...(await tracking(o)) };
        // Send geometry only once per version and again on reconnect.
        let road;
        if (!data.route_id) sentRoute = null;
        if (rider && data.route_id && sentRoute !== data.route_id) {
          const saved = await redis.get(routeKey(id, rider, data.route_id));
          if (saved) {
            road = JSON.parse(saved);
            sentRoute = data.route_id;
          }
        }
        if (!res.write("data: " + JSON.stringify({ ...data, road }) + "\n\n")) res.end();
      }
    } catch {
      res.end();
    } finally {
      busy = false;
    }
  }
  const stopOrder = subscribe("order:" + id, update);
  const timer = setInterval(update, 10000);
  res.once("close", () => {
    clearInterval(timer);
    stopOrder();
    stopGps();
  });
  await update();
});
