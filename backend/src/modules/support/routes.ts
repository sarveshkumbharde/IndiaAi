import { Router } from "express";
import { z } from "zod";
import { read } from "../orders/access";
import { tracking } from "../tracking/eta";
import { check, HttpError } from "../../shared/errors";
import { env } from "../../config/env";
import { chooseTool } from "./gemini";

export const support = Router();

support.post("/support/ask", async (req, res) => {
  const { question, order_id } = z
    .object({
      question: z.string().trim().min(1).max(500),
      order_id: z.string(),
    })
    .parse(req.body);
  check(
    req.actor.role === "CUSTOMER" || req.actor.role === "ADMIN",
    403,
    "FORBIDDEN",
  );
  await read(req.actor, order_id);
  const { tool, routing } = await chooseTool(question, env.GEMINI_API_KEY, env.GEMINI_MODEL).catch(error => {
    if (!(error instanceof HttpError)) throw error;
    const tool = /late|delay|slow|taking|held up|why/i.test(question)
      ? "classifyDelay" as const : "getTracking" as const;
    return { tool, routing: "fallback" as const };
  });
  const o = await read(req.actor, order_id);
  const tools = {
    getTracking: () => tracking(o),
    classifyDelay: () => tracking(o),
  };
  const data = await tools[tool]();
  const messages = {
    RIDER_LOCATION_STALE: "The rider GPS signal is stale.",
    RIDER_UNAVAILABLE:
      "Dispatch has been waiting over three minutes for a rider.",
    RESTAURANT_DELAY: "Preparation has exceeded 15 minutes.",
    TRANSIT_DELAY: "Transit has exceeded 20 minutes.",
    NO_CONFIRMED_DELAY: "There is no confirmed delay reason yet.",
    COMPLETE: "Tracking has ended.",
  };
  const answer = [
    "Order status: " + o.status + ".",
    o.status === "READY"
      ? o.rider
        ? "A rider is assigned."
        : "Waiting for a rider."
      : "",
    data.eta_minutes
      ? "Estimated arrival in " + data.eta_minutes + " min."
      : "",
    tool === "classifyDelay"
      ? messages[data.delay as keyof typeof messages]
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  res.json({ answer, status: o.status, tool, routing, ...data });
});
