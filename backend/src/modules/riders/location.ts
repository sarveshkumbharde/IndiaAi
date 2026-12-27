import { redis } from "../../infrastructure/redis";
import { Point } from "../../shared/geo";
export async function ping(id: string, p: Point) {
  const at = Date.now();
  const results = await redis
    .multi()
    .geoadd("geo", p.lng, p.lat, id)
    .zadd("seen", at, id)
    .set("gps:" + id, JSON.stringify({ ...p, at }), "EX", 60)
    .publish("live", "gps:" + id)
    .exec();
  if (!results || results.some(([error]) => error)) throw Error("Location update failed");
}
