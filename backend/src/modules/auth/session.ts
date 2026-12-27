import { RequestHandler } from "express";
import { Actor } from "@prisma/client";
import { createSecretKey } from "node:crypto";
import { env } from "../../config/env";
import { check } from "../../shared/errors";
import jwt from "jsonwebtoken";
declare global {
  namespace Express {
    interface Request {
      actor: Actor;
    }
  }
}
const secret = createSecretKey(Buffer.from(env.JWT_SECRET));
export const token = (a: Actor) =>
  jwt.sign({ actor: a }, secret, {
    subject: a.id,
    expiresIn: "12h",
    algorithm: "HS256",
  });
export const auth: RequestHandler = async (req, res, next) => {
  let claims;
  try {
    claims = jwt.verify(
      req.header("Authorization")?.replace(/^Bearer /, "") ?? "",
      secret,
      { algorithms: ["HS256"] },
    );
  } catch {}
  check(
    claims &&
      typeof claims !== "string" &&
      claims.actor?.id === claims.sub &&
      claims.sub,
    401,
    "UNAUTHORIZED",
  );
  check(!claims.actor.demo || process.env.ENABLE_DEMO === "true", 401, "DEMO_DISABLED");
  req.actor = claims.actor;
  next();
};
