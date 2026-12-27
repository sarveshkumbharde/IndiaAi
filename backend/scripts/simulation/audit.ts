import type { Offer, Order } from "@prisma/client";

type Reservation = Pick<Offer, "id" | "orderId" | "rider" | "slot" | "phase" |
  "created" | "acceptedAt" | "closedAt">;
type Delivery = Pick<Order, "id" | "status" | "rider"> & { events: { id: number }[] };
type Rider = { id: string; capacity: number };

export function auditRider(rider: Rider, offers: Reservation[], delivered: Set<string>) {
  const problems: string[] = [];
  const times = new Set<number>();
  for (const o of offers) {
    if (o.slot < 1 || o.slot > rider.capacity)
      problems.push(`Invalid slot ${o.slot} on offer ${o.id}`);
    const open = o.phase === "PENDING" || o.phase === "ASSIGNED";
    if (open !== (o.closedAt === null) || (o.closedAt && o.closedAt < o.created) ||
        (o.acceptedAt && (o.acceptedAt < o.created || (o.closedAt && o.acceptedAt > o.closedAt))))
      problems.push("Invalid reservation history on offer " + o.id);
    times.add(o.created.getTime());
    if (o.acceptedAt) times.add(o.acceptedAt.getTime());
  }

  // Load can increase only at creation or acceptance. Count [created, closedAt)
  // so releasing a slot and reusing it at the same millisecond is legal.
  let peakReserved = 0, peakAccepted = 0;
  const collisions = new Set<number>();
  for (const time of [...times].sort((a, b) => a - b)) {
    const held = offers.filter(o => o.created.getTime() <= time &&
      (!o.closedAt || time < o.closedAt.getTime()));
    const carrying = held.filter(o => o.acceptedAt && o.acceptedAt.getTime() <= time);
    const slots = new Set<number>();
    for (const o of held) {
      if (slots.has(o.slot)) collisions.add(o.slot);
      slots.add(o.slot);
    }
    if (held.length > rider.capacity && peakReserved <= rider.capacity)
      problems.push(`Over capacity at ${new Date(time).toISOString()} on orders ${held.map(o => o.orderId).join(", ")}`);
    peakReserved = Math.max(peakReserved, held.length);
    peakAccepted = Math.max(peakAccepted, carrying.length);
  }
  for (const slot of collisions) problems.push("Overlapping reservations in slot " + slot);
  const accepted = offers.filter(o => o.acceptedAt);
  return {
    riderId: rider.id, capacity: rider.capacity, offers: offers.length,
    accepted: accepted.length, delivered: accepted.filter(o => delivered.has(o.orderId)).length,
    expired: offers.filter(o => o.phase === "EXPIRED").length,
    peakReserved, peakAccepted, openSlotsUsed: offers.filter(o => !o.closedAt).length, problems,
  };
}

export function auditRun(
  orders: Delivery[], offers: Reservation[], riders: Rider[],
  observed: Map<string, string>, expectedIds: string[], fixtureIds: string[],
) {
  const scopeIssues: string[] = [];
  const orderIds = new Set(orders.map(o => o.id));
  const expected = new Set(expectedIds);
  const fixtures = new Set(fixtureIds);
  const found = new Set(riders.map(r => r.id));
  for (const id of expected) if (!orderIds.has(id)) scopeIssues.push("Missing order " + id);
  for (const id of orderIds) if (!expected.has(id)) scopeIssues.push("Unconfirmed order " + id);
  for (const id of fixtures) if (!found.has(id)) scopeIssues.push("Missing rider " + id);
  for (const o of offers) {
    if (!orderIds.has(o.orderId)) scopeIssues.push("Outside order on simulation rider: " + o.orderId);
    if (!fixtures.has(o.rider)) scopeIssues.push("Outside rider on simulation order: " + o.rider);
  }
  const delivered = new Set(orders.filter(o => o.status === "DELIVERED").map(o => o.id));
  const perRider = riders.map(r => auditRider(r, offers.filter(o => o.rider === r.id), delivered));
  const perOrder = orders.map(o => {
    const history = offers.filter(f => f.orderId === o.id);
    const accepted = history.filter(f => f.acceptedAt !== null);
    const problems: string[] = [];
    if (accepted.length !== 1) problems.push("Accepted offers: " + accepted.length);
    if (o.events.length !== 1) problems.push("ASSIGNED events: " + o.events.length);
    if (!o.rider || o.rider !== accepted[0]?.rider || o.rider !== observed.get(o.id))
      problems.push("Database, offer and simulator rider IDs disagree");
    if (o.status === "DELIVERED" && history.some(f => !f.closedAt))
      problems.push("Delivered order still holds a slot");
    return {
      orderId: o.id, status: o.status, riderId: o.rider,
      assignedEvents: o.events.length, acceptedRiders: accepted.map(f => f.rider), problems,
    };
  });
  return {
    summary: {
      ordersAudited: orders.length, deliveredInDb: delivered.size, ridersAudited: riders.length,
      duplicateAssignments: perOrder.filter(o => o.acceptedRiders.length > 1 || o.assignedEvents > 1).length,
      assignmentIssues: perOrder.filter(o => o.problems.length).length,
      ridersOverCapacity: perRider.filter(r => r.peakReserved > r.capacity).length,
      riderIssues: perRider.filter(r => r.problems.length).length,
      scopeIssues: scopeIssues.length,
    },
    scopeIssues, perRider, perOrder,
  };
}
