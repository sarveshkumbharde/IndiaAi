import { RequestHandler } from "express";
import { HttpError } from "../shared/errors";
import { redis } from "../infrastructure/redis";
export const limitActor: RequestHandler = async (req, res, next) => {
  const key =
    "limit:" +
    req.actor.id +
    ":" +
    Math.floor(Date.now() / 60000) +
    (req.path === "/support/ask" ? ":ai" : "");
  const n = Number(
    await redis.eval(
      "local n=redis.call('incr',KEYS[1]); if n==1 then redis.call('expire',KEYS[1],65) end; return n",
      1,
      key,
    ),
  );
  if (n > (key.endsWith(":ai") ? 30 : 3000)) {
    res.set("Retry-After", "60");
    throw new HttpError(429, "RATE_LIMITED");
  }
  next();
};
