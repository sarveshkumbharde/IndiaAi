import express from "express";
import { randomUUID } from "node:crypto";
import swagger from "swagger-ui-express";
import { rateLimit } from "express-rate-limit";
import { db } from "./infrastructure/database";
import { redis } from "./infrastructure/redis";
import { check, HttpError } from "./shared/errors";
import { actors, enabled } from "./modules/auth/routes";
import { auth } from "./modules/auth/session";
import { orders } from "./modules/orders/routes";
import { read } from "./modules/orders/access";
import { payment, webhook } from "./modules/payments/webhook";
import { admin } from "./modules/admin/routes";
import { riders } from "./modules/riders/routes";
import { routes } from "./modules/tracking/routes";
import { live } from "./modules/tracking/stream";
import { support } from "./modules/support/routes";
import { spec } from "./docs/openapi";
import { errors } from "./middleware/errors";
import { limitActor } from "./middleware/rateLimit";
export const app = express();
app.disable("x-powered-by");
if (process.env.FLY_APP_NAME || process.env.RENDER) app.set("trust proxy", 1);
const dashboard = process.env.FRONTEND_ORIGIN;
if (dashboard) app.use("/api", (req, res, next) => {
  res.vary("Origin");
  if (req.get("Origin") !== dashboard) return next();
  res.set("Access-Control-Allow-Origin", dashboard);
  if (req.method !== "OPTIONS") return next();
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key");
  res.set("Access-Control-Max-Age", "600");
  res.sendStatus(204);
});
if (process.env.WEB_DIST) app.use(express.static(process.env.WEB_DIST, { dotfiles: "deny" }));
app.use((req, res, next) => {
  res.locals.id = randomUUID();
  res.set("X-Request-Id", res.locals.id);
  next();
});
app.get("/health", async (req, res) => {
  await db.$queryRaw`SELECT 1`;
  const worker = !!(await redis.exists("worker:heartbeat"));
  res.status(worker ? 200 : 503).json({ worker });
});
app.get("/", (_, res) => res.redirect("/docs/"));
app.get("/openapi.json", (_, res) => res.json(spec));
app.use("/docs", swagger.serve, swagger.setup(spec));
app.post(
  "/api/payments/webhook",
  express.raw({ type: "*/*", inflate: false }),
  async (req, res) => {
    await webhook(req);
    res.json({ ok: true });
  },
);
app.use(express.json({ limit: "64kb" }));
app.use(
  ["/api/login", "/api/eval/actors"],
  rateLimit({
    limit: 30,
    windowMs: 60000,
    handler: (_, __, next) => next(new HttpError(429, "RATE_LIMITED")),
  }),
);
app.use("/api", actors, auth, limitActor);
if (enabled)
  app.post("/api/orders/:id/pay", async (req, res) => {
    check(req.actor.demo && req.actor.role === "CUSTOMER", 403, "FORBIDDEN");
    const o = await read(req.actor, req.params.id);
    check(o.status === "PLACED", 409, "INVALID_TRANSITION");
    await payment(randomUUID(), o.id, o.total);
    res.json({ ok: true });
  });
app.use("/api", orders, riders, routes, live, support);
app.use("/api", admin);
app.use((_, __, next) => next(new HttpError(404, "NOT_FOUND")));
app.use(errors);
