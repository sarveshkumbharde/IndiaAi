import "dotenv/config";
import { z } from "zod";
export const env = z
  .object({
    DATABASE_URL: z
      .string()
      .url()
      .regex(/^postgres(ql)?:\/\//, "Expected a PostgreSQL connection URI"),
    DB_API_CONNECTIONS: z.coerce.number().int().positive().optional(),
    DB_WORKER_CONNECTIONS: z.coerce.number().int().positive().optional(),
    DB_SCRIPT_CONNECTIONS: z.coerce.number().int().positive().optional(),
    DB_POOL_TIMEOUT_SECONDS: z.coerce.number().int().positive().optional(),
    DB_TRANSACTION_WAIT_MS: z.coerce.number().int().positive().default(10000),
    DB_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
    REDIS_URL: z.string().url().refine((value) => {
      try {
        const url = new URL(value);
        const local = ["localhost", "127.0.0.1", "[::1]", "redis"].includes(url.hostname);
        return url.protocol === "rediss:" || (local && url.protocol === "redis:");
      } catch {
        return false;
      }
    }, "Use the Upstash rediss:// TCP URL, not the HTTPS REST endpoint"),
    GEMINI_API_KEY: z.string().trim().optional(),
    GEMINI_MODEL: z.string().trim().regex(/^gemini-[a-zA-Z0-9.-]+$/).default("gemini-3.5-flash-lite"),
    JWT_SECRET: z.string().min(32),
    WEBHOOK_SECRET: z.string().min(12),
    PORT: z.coerce.number().int().positive().default(4000),
    RADIUS_KM: z.coerce.number().positive().default(5),
    WORKER_CONCURRENCY: z.coerce.number().int().positive().default(12),
  })
  .parse(process.env);
