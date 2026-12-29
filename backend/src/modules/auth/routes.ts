import { Router } from "express";
import { randomUUID } from "node:crypto";
import { accounts } from "../demo/catalog";
import { token } from "./session";
import { db } from "../../infrastructure/database";
import { check, HttpError } from "../../shared/errors";
import { point } from "../../shared/geo";
import { ping } from "../riders/location";
import type { Role } from "@prisma/client";
import { z } from "zod";
export const actors = Router();
export const enabled = process.env.ENABLE_DEMO === "true";
const count = z.number().int().min(0).max(500);
if (process.env.ENABLE_EVAL === "true") {
  actors.post("/eval/actors", async (req, res) => {
    const b = z
      .object({
        riders: count,
        restaurants: count,
        customers: count,
        near: point,
        rider_capacity: z.number().int().min(1).max(50).default(2),
      })
      .parse(req.body);
    const make = (role: Role, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...b.near,
        id: randomUUID(),
        role,
        name: role + " " + (i + 1),
        capacity: role === "RIDER" ? b.rider_capacity : 1,
      }));
    const all = await db.actor.createManyAndReturn({
      data: [
        ...make("RIDER", b.riders),
        ...make("RESTAURANT", b.restaurants),
        ...make("CUSTOMER", b.customers),
      ],
    });
    await Promise.all(
      all
        .filter((a) => a.role === "RIDER")
        .map((a) => ping(a.id, { lat: a.lat, lng: a.lng })),
    );
    const group = (role: Role) =>
      all
        .filter((a) => a.role === role)
        .map((a) => ({
          id: a.id,
          token: token(a),
          ...(role === "RIDER" ? { capacity: a.capacity } : {}),
        }));
    res.json({
      riders: group("RIDER"),
      customers: group("CUSTOMER"),
      restaurants: group("RESTAURANT"),
    });
  });
} else {
  actors.post("/eval/actors", (_, __, next) => {
    next(new HttpError(404, "EVAL_DISABLED"));
  });
}

export const roles = ["CUSTOMER", "RESTAURANT", "RIDER", "ADMIN"] as const;
if (enabled) {
  check(
    (process.env.DEMO_PASSWORD?.length ?? 0) >= 12,
    500,
    "SET_DEMO_PASSWORD",
  );
  actors.get("/demo/accounts", async (_, res) => {
    const list = await db.actor.findMany({
      where: { demo: true },
      select: { id: true, role: true, name: true, capacity: true },
      orderBy: { id: "asc" },
    });
    res.json({ accounts: list });
  });
  actors.post("/login", async (req, res) => {
    const { role, password, account_id } = z
      .object({ role: z.enum(roles), account_id: z.string().min(1).optional(), password: z.string() })
      .parse(req.body);
    check(password === process.env.DEMO_PASSWORD, 401, "INVALID_LOGIN");
    const a = await db.actor.findFirst({
      where: { id: account_id ?? "demo-" + role, role, demo: true },
    });
    check(a, 401, "INVALID_LOGIN");
    res.json({ ...a, token: token(a) });
  });
}
export async function seed() {
  if (!enabled) return;
  const rows = accounts();
  // One transaction uses one session even during a rolling deployment.
  await db.$transaction([
    db.actor.createMany({ data: rows, skipDuplicates: true }),
    ...rows.filter(a => a.id === "demo-" + a.role).map(a =>
      db.actor.updateMany({
        where: { id: a.id, demo: true, role: a.role },
        data: { name: a.name, lat: a.lat, lng: a.lng },
      })
    ),
  ]);
}
