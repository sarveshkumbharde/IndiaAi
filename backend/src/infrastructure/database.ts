import { Order, Prisma, PrismaClient } from "@prisma/client";
import { check } from "../shared/errors";
import { env } from "../config/env";
import { poolUrl } from "./pool";
export const db = new PrismaClient({
  datasourceUrl: poolUrl(env, process.argv[1] ?? ""),
  transactionOptions: {
    maxWait: env.DB_TRANSACTION_WAIT_MS,
    timeout: env.DB_TRANSACTION_TIMEOUT_MS,
  },
});
export type Tx = Prisma.TransactionClient;
export async function locked(tx: Tx, id: string) {
  const [o] = await tx.$queryRaw<Order[]>`SELECT * FROM "Order" WHERE id=${id} FOR UPDATE`;
  check(o, 404, "ORDER_NOT_FOUND");
  return o;
}
export async function lockRider(tx: Tx, id: string) {
  const [actor] = await tx.$queryRaw<{ capacity: number }[]>`SELECT capacity FROM "Actor" WHERE id=${id} AND role='RIDER' FOR UPDATE`;
  check(actor, 409, "RIDER_NOT_FOUND");
  return actor.capacity;
}
export async function now(tx: Tx) {
  return (await tx.$queryRaw<{ t: Date }[]>`SELECT clock_timestamp() AS t`)[0]
    .t;
}
