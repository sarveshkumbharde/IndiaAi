import { Queue } from "bullmq";
import { db } from "../infrastructure/database";
import { redis } from "../infrastructure/redis";
// GPS TTLs enforce freshness independently of index cleanup.
let nextMaintenance = 0;

export async function sweep(queue: Queue) {
  // The order row is a durable queue entry. A lease makes enqueue failures recoverable.
  const due = await db.$queryRaw<
    { id: string }[]
  >`UPDATE "Order" SET "dispatchAt"=clock_timestamp()+interval '3 seconds' WHERE id IN
(SELECT id FROM "Order" WHERE status='READY' AND rider IS NULL AND "dispatchAt"<=clock_timestamp() ORDER BY "dispatchAt" LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING id`;
  if (due.length)
    await queue.addBulk(
      due.map(({ id }) => ({
        name: "offer",
        data: { id },
        opts: { jobId: id, removeOnComplete: true, removeOnFail: true },
      })),
    );
  // One atomic statement per batch. Match acceptance's order-first lock order,
  // skip busy rows and recheck the offer before making dispatch eligible again.
  await db.$executeRaw`
    WITH due_offers AS (
      SELECT f.id FROM "Offer" f JOIN "Order" o ON o.id = f."orderId"
      WHERE f.phase = 'PENDING' AND f.expires <= (clock_timestamp() AT TIME ZONE 'UTC')
      ORDER BY f.expires LIMIT 100 FOR UPDATE OF o SKIP LOCKED
    ), expired AS (
      UPDATE "Offer" f SET phase = 'EXPIRED' FROM due_offers d
      WHERE f.id = d.id AND f.phase = 'PENDING'
        AND f.expires <= (clock_timestamp() AT TIME ZONE 'UTC')
      RETURNING f."orderId"
    )
    UPDATE "Order" o SET "dispatchAt" = clock_timestamp() AT TIME ZONE 'UTC'
    FROM expired WHERE o.id = expired."orderId" AND o.status = 'READY' AND o.rider IS NULL`;
  if (Date.now() < nextMaintenance) return;
  await redis.eval(
    "local ids=redis.call('zrangebyscore',KEYS[1],'-inf',ARGV[1],'LIMIT',0,500); for _,id in ipairs(ids) do redis.call('zrem',KEYS[2],id); redis.call('zrem',KEYS[1],id) end; return #ids",
    2,
    "seen",
    "geo",
    Date.now() - 60000,
  );
  await redis.set("worker:heartbeat", "ok", "EX", 15);
  nextMaintenance = Date.now() + 5000;
}
