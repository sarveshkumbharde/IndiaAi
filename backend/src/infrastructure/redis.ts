import Redis from "ioredis";
import { env } from "../config/env";
export const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
export const notify = (id: string) =>
  redis.publish("live", "order:" + id).catch(console.error);
