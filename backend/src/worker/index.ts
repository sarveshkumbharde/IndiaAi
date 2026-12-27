import { Queue, Worker } from "bullmq";
import { db } from "../infrastructure/database";
import { redis } from "../infrastructure/redis";
import { env } from "../config/env";
import { dispatch } from "./dispatch";
import { sweep } from "./scheduler";
const connection = { url: env.REDIS_URL };
const queue = new Queue("dispatch", { connection });
const worker = new Worker("dispatch", (job) => dispatch(job.data.id), {
  connection,
  concurrency: env.WORKER_CONCURRENCY,
  drainDelay: 15, // Seconds to block while idle. New jobs wake the worker.
});
worker.on("failed", (_, e) => console.error(e));
worker.on("error", console.error);
let stopping = false;
async function loop() {
  while (!stopping) {
    await sweep(queue).catch(console.error);
    await new Promise((r) => setTimeout(r, 350));
  }
}
loop();
for (const sig of ["SIGTERM", "SIGINT"])
  process.once(sig, async () => {
    stopping = true;
    await worker.close();
    await queue.close();
    await db.$disconnect();
    redis.disconnect();
  });
