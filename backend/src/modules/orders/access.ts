import { Actor, Order, Prisma } from "@prisma/client";
import { check } from "../../shared/errors";
import { db } from "../../infrastructure/database";
export function scope(a: Actor): Prisma.OrderWhereInput {
  switch (a.role) {
    case "CUSTOMER":
      return { customer: a.id };
    case "RESTAURANT":
      return { restaurant: a.id };
    case "RIDER":
      return { rider: a.id };
    case "ADMIN":
      return {};
  }
}
export async function read(a: Actor, id: string) {
  const o = await db.order.findFirst({ where: { ...scope(a), id } });
  check(o, 404, "ORDER_NOT_FOUND");
  return o;
}
export function view(o: Order) {
  const { key, hash, ...rest } = o;
  return { ...rest, restaurant_id: o.restaurant, rider_id: o.rider };
}
