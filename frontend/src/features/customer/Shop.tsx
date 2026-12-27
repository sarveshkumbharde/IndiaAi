import { useState } from "react";
import { post } from "../../api/client";
import { user } from "../auth/session";
import { MapView } from "../../components/MapView";
import { api, type KitchenInfo } from "../../api/queries";
import { money } from "../../utils/format";
export function Shop({ created }: { created: (id: string) => void }) {
  const { data, isError } = api.useMenuQuery();
  const [id, choose] = useState("");
  const restaurant = data?.restaurants.find(k => k.id === id) ?? data?.restaurants[0];
  if (!restaurant) return <p>{isError ? "Menu unavailable" : "Loading menu…"}</p>;
  return <section className="panel">
    <small>PUNE • TODAY’S MENU</small>
    <label className="block mt-4">Restaurant
      <select value={restaurant.id} onChange={e => choose(e.target.value)}>
        {data?.restaurants.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
      </select>
    </label>
    <Cart key={restaurant.id} data={restaurant} created={created} />
  </section>;
}

function Cart({ data, created }: { data: KitchenInfo; created: (id: string) => void }) {
  const [destination, move] = useState({ lat: user!.lat, lng: user!.lng });
  const [cart, set] = useState(() => data.menu.map(() => 0)),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [key, rekey] = useState(() => crypto.randomUUID());

  const total = data.menu.reduce(
    (sum, item, i) => sum + cart[i] * item.price,
    0,
  );
  const change = (i: number, d: number) => {
    set(cart.map((q, j) => (i === j ? Math.max(0, Math.min(50, q + d)) : q)));
    rekey(crypto.randomUUID());
  };
  return (
    <>
      {data.menu.map((item, i) => (
        <div className="row item" key={item.name}>
          <div>
            <b>{item.name}</b>
            <p>{money(item.price)}</p>
          </div>
          <div>
            <button
              className="light"
              disabled={busy}
              onClick={() => change(i, -1)}
            >
              −
            </button>{" "}
            {cart[i]}{" "}
            <button
              className="light"
              disabled={busy}
              onClick={() => change(i, 1)}
            >
              +
            </button>
          </div>
        </div>
      ))}
      <b>Delivery location</b>
      <p>Tap the map to change the drop-off. The red marker shows the kitchen.</p>
      <MapView pin={destination} kitchens={[data]} onPick={p => {
        if (!busy) { move(p); rekey(crypto.randomUUID()); }
      }} />
      <p>{destination.lat.toFixed(5)}, {destination.lng.toFixed(5)}</p>
      <button
        className="mt-4 w-full"
        disabled={busy || !total}
        onClick={async () => {
          wait(true);
          try {
            const o = await post(
              "orders",
              {
                restaurant_id: data.id,
                delivery_location: destination,
                items: cart
                  .map((quantity, id) => ({ quantity, id }))
                  .filter((x) => x.quantity),
              },
              { "Idempotency-Key": key },
            );
            created(o.id);
            set(data.menu.map(() => 0));
            rekey(crypto.randomUUID());
            fail("");
          } catch (e) {
            fail(String(e));
          } finally {
            wait(false);
          }
        }}
      >
        Place order · {money(total)}
      </button>
      <p>{error}</p>
    </>
  );
}
