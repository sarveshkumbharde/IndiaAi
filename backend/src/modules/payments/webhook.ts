import { Request } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env";
import { db, locked } from "../../infrastructure/database";
import { notify } from "../../infrastructure/redis";
import { check } from "../../shared/errors";
import { z } from "zod";
export async function payment(id: string, orderId: string, amount: number) {
  await db.$transaction(async (tx) => {
    const o = await locked(tx, orderId);
    check(amount === o.total, 422, "AMOUNT_MISMATCH");
    check(!o.paid, 409, "PAYMENT_REPLAY");
    await tx.payment.create({ data: { id, orderId } });
    await tx.order.update({
      where: { id: orderId },
      data: {
        paid: true,
        refundRequired: o.status === "CANCELLED",
        events: { create: { kind: "PAID" } },
      },
    });
  });
  await notify(orderId);
}
export async function webhook(req: Request) {
  const m = /^t=(\d{1,12}),v1=([a-fA-F0-9]{64})$/.exec(
    req.header("X-Signature") ?? "",
  );
  check(
    m &&
      Math.abs(Date.now() / 1000 - Number(m[1])) <= 300 &&
      Buffer.isBuffer(req.body),
    401,
    "INVALID_SIGNATURE",
  );
  const sig = createHmac("sha256", env.WEBHOOK_SECRET)
    .update(m[1] + ".")
    .update(req.body)
    .digest();
  check(
    timingSafeEqual(sig, Buffer.from(m[2], "hex")),
    401,
    "INVALID_SIGNATURE",
  );
  const event = z
    .object({
      id: z.string().min(1),
      type: z.literal("payment.succeeded"),
      data: z.object({
        order_id: z.string(),
        amount: z.number().int().positive(),
      }),
    })
    .parse(JSON.parse(req.body.toString()));
  await payment(event.id, event.data.order_id, event.data.amount);
}
