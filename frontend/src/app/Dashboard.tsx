import { useState } from "react";
import { Brand } from "../components/Brand";
import { user } from "../features/auth/session";
import { Fleet } from "../features/admin/Fleet";
import { Kitchen } from "../features/restaurant/Kitchen";
import { OrderList } from "../features/orders/OrderList";
import { Rider } from "../features/rider/Rider";
import { Tracker } from "../features/customer/Tracker";
import { Shop } from "../features/customer/Shop";
import { api } from "../api/queries";
const role = user?.role;
export function Dashboard() {
  const { data, refetch, isError } = api.useOrdersQuery(undefined, {
    pollingInterval: 2500,
  });
  const [selected, select] = useState(""),
    [error, fail] = useState("");
  const orders = data?.orders ?? [],
    current = orders.find((o) => o.id === selected) ?? orders[0];
  const active = orders.filter(
    (o) => !["DELIVERED", "CANCELLED"].includes(o.status),
  );
  const refresh = () => {
    refetch();
    fail("");
  };
  return (
    <>
      <header>
        <Brand />
        <b>{user?.name}</b>
        <button
          className="light"
          onClick={() => {
            sessionStorage.clear();
            location.reload();
          }}
        >
          Sign out
        </button>
      </header>
      <main>
        <small>PUNE / {role}</small>
        <h1>
          {
            {
              CUSTOMER: "Your orders",
              RESTAURANT: "Kitchen queue",
              RIDER: "My deliveries",
              ADMIN: "Dispatch overview",
            }[role!]
          }
        </h1>
        <p role="alert">
          {isError
            ? "Unable to refresh. Sign in again if your session expired."
            : error}
        </p>
        <div className="columns">
          <div>
            {role === "CUSTOMER" && current && (
              <Tracker key={current.id} order={current} />
            )}
            {role === "CUSTOMER" && (
              <Shop
                created={(id) => {
                  select(id);
                  refresh();
                }}
              />
            )}
            {role === "RIDER" && <Rider refresh={refresh} active={active} />}
            {role === "ADMIN" && <Fleet orderId={current?.id} />}
            {role === "RESTAURANT" && <Kitchen active={active} />}{" "}
          </div>
          <OrderList
            active={active}
            orders={orders}
            select={id => {
              select(id);
              requestAnimationFrame(() => document.getElementById(role === "ADMIN" ? "audit" : "tracker")?.scrollIntoView({ block: "start" }));
            }}
            refresh={refresh}
            fail={fail}
          />{" "}
        </div>
      </main>
    </>
  );
}
