import type { Order } from "../../types/models";

export function Kitchen({ active }: { active: Order[] }) {
  const paid = active.filter(o => o.paid);
  const incoming = paid.filter(o => o.status === "PLACED").length;
  const cooking = paid.filter(o => o.status === "ACCEPTED").length;
  const ready = paid.filter(o => o.status === "READY").length;
  return (
    <section className="panel">
      <div className="row"><b>Kitchen workload</b><small className="positive">Paid orders</small></div>
      <div className="metrics">
        <div><strong>{incoming}</strong>To confirm</div>
        <div><strong>{cooking}</strong>Cooking</div>
        <div><strong>{ready}</strong>For pickup</div>
      </div>
      <p>{incoming ? "Confirm incoming orders to start preparation." :
        cooking ? "Mark food ready once it’s packed. Dispatch will contact a rider." :
        ready ? "Check the rider’s name and order number before handoff." :
        "Your kitchen queue is clear. New paid orders appear automatically."}</p>
    </section>
  );
}
