import { db } from "../../src/infrastructure/database";
import { auditRun } from "./audit";

export async function snapshot(
  customers: string[], riders: string[], ids: string[], observed: Map<string, string>,
) {
  // Fresh customer IDs also find a committed placement whose HTTP response was lost.
  // Include every reservation held by the fresh riders, even unexpected external work.
  const data = await db.$transaction(async tx => {
    const orders = await tx.order.findMany({
      where: { customer: { in: customers } },
      select: {
        id: true, status: true, rider: true,
        events: { where: { kind: "ASSIGNED" }, select: { id: true } },
      },
      orderBy: { created: "asc" },
    });
    const offers = await tx.offer.findMany({
      where: { OR: [
        { orderId: { in: orders.map(o => o.id) } },
        { rider: { in: riders } },
      ] },
      select: {
        id: true, orderId: true, rider: true, slot: true, phase: true,
        created: true, acceptedAt: true, closedAt: true,
      },
      orderBy: { created: "asc" },
    });
    const actors = await tx.actor.findMany({
      where: { role: "RIDER", id: { in: riders } },
      select: { id: true, capacity: true },
    });
    return { orders, offers, actors };
  }, { isolationLevel: "RepeatableRead" });
  const audit = auditRun(data.orders, data.offers, data.actors, observed, ids, riders);
  return { ...audit, reservations: data.offers };
}
