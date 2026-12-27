import { post } from "../../api/client";
import type { Order } from "../../types/models";
import { user } from "../auth/session";
import { money, short } from "../../utils/format";
const role = user?.role;
type Props = {
  active: Order[];
  orders: Order[];
  select: (id: string) => void;
  refresh: () => void;
  fail: (message: string) => void;
};
export function OrderList({ active, orders, select, refresh, fail }: Props) {
  const action = (o: Order, status: string) => (
    <button
      onClick={() =>
        post("orders/" + o.id + (status === "Pay" ? "/pay" : "/status"), {
          status,
        })
          .then(refresh)
          .catch((e) => fail(e.message))
      }
    >
      {status.replace("_", " ")}
    </button>
  );
  return (
    <section className="panel">
      <h2>
        {active.length} active {role === "RIDER" ? " / " + user?.capacity : ""}
      </h2>
      {!orders.length && <p>No orders yet.</p>}
      {!!orders.length && !active.length && <p>All caught up. Your latest orders are below.</p>}
      {[...active, ...orders.filter((o) => !active.includes(o))].map((o) => (
        <article className="item" key={o.id}>
          <div className="row">
            <b>
              {short(o.id)} · {money(o.total)}
            </b>
            <small className={["PICKED_UP", "DELIVERED"].includes(o.status) ? "positive" : ""}>{o.status.replace("_", " ")}</small>
          </div>
          <p>{o.restaurantName} · {o.customerName}</p>
          <p>
            {o.items.map((i) => i.quantity + " × " + i.name).join(", ")} ·{" "}
            {o.paid ? "Paid" : "Unpaid"} ·{" "}
            {new Date(o.created).toLocaleTimeString()}
          </p>
          {role === "RESTAURANT" && o.status === "READY" &&
            <p>{o.riderName ? "Pickup by " + o.riderName : "Waiting for a rider"}</p>}
          {role === "CUSTOMER" && o.riderName && <p>Rider · {o.riderName}</p>}
          {role === "ADMIN" && (
            <p>
              {o.delay === "NO_CONFIRMED_DELAY" ? "No reported delay" : o.delay.replaceAll("_", " ").toLowerCase()} ·{" "}
              {o.riderName ?? "Unassigned"}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            {role === "ADMIN" && <button className="light" onClick={() => select(o.id)}>Audit</button>}
            {role === "CUSTOMER" && (
              <>
                <button className="light" onClick={() => select(o.id)}>
                  Track
                </button>
                {o.status === "PLACED" && (
                  <>
                    {!o.paid && action(o, "Pay")}
                    {action(o, "CANCELLED")}
                  </>
                )}
              </>
            )}
            {role === "RESTAURANT" &&
              o.paid &&
              (o.status === "PLACED"
                ? action(o, "ACCEPTED")
                : o.status === "ACCEPTED"
                  ? action(o, "READY")
                  : null)}
            {role === "RIDER" &&
              (o.status === "READY"
                ? action(o, "PICKED_UP")
                : o.status === "PICKED_UP"
                  ? action(o, "DELIVERED")
                  : null)}
            {role === "ADMIN" &&
              ["PLACED", "ACCEPTED", "READY"].includes(o.status) &&
              action(o, "CANCELLED")}
          </div>
        </article>
      ))}
    </section>
  );
}
