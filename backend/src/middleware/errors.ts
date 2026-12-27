import { ErrorRequestHandler } from "express";
import { HttpError } from "../shared/errors";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
export const errors: ErrorRequestHandler = (e, req, res, next) => {
  if (res.headersSent) return next(e);
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2024") {
    console.error(res.locals.id, e.code, e.meta);
    res.set("Retry-After", "1");
    e = new HttpError(503, "DATABASE_BUSY");
  }
  const err =
    e instanceof HttpError
      ? e
      : e instanceof ZodError
        ? new HttpError(422, "INVALID_INPUT")
        : e instanceof Prisma.PrismaClientKnownRequestError &&
            e.code === "P2002"
          ? new HttpError(409, "DUPLICATE")
          : e instanceof SyntaxError || e.status === 413
            ? new HttpError(e.status ?? 400, "INVALID_BODY")
            : new HttpError(500, "INTERNAL_ERROR");
  if (err.status === 500) console.error(res.locals.id, e);
  res.status(err.status).json({
    error: {
      code: err.code,
      message: err.code.replaceAll("_", " ").toLowerCase(),
      request_id: res.locals.id,
      details: e instanceof ZodError ? e.issues : undefined,
    },
  });
};
