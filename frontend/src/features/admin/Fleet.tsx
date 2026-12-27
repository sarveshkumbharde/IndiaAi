import { MapView } from "../../components/MapView";
import { api } from "../../api/queries";
import { short } from "../../utils/format";

const time = (date: string) => new Date(date).toLocaleTimeString();

export function Fleet({ orderId }: { orderId?: string }) {
  const { data, isError } = api.useFleetQuery(undefined, { pollingInterval: 5000 });
  const { currentData: history } = api.useAuditQuery(orderId ?? "", {
    skip: !orderId, pollingInterval: 3500,
  });
  if (isError) return <p role="alert">Fleet metrics unavailable.</p>;
  if (!data) return <p>Loading dispatch activity…</p>;
  const { riders, metrics, loads, restaurants } = data;
  return (
    <>
      <section className="panel">
        <h2>{riders.length} riders online</h2>
        <div className="metrics">
          {([
            ["Awaiting rider", metrics.waiting],
            ["Open offers", metrics.pending],
            ["Assigned", metrics.active],
            ["Duplicate assignments", metrics.duplicates],
            ["Over capacity", metrics.overflow],
          ] as const).map(([label, n]) => <div key={label} className={["Duplicate assignments", "Over capacity"].includes(label) ? (n ? "risk" : "healthy") : ""}><strong>{n}</strong>{label}</div>)}
        </div>
        <MapView fleet={riders} kitchens={restaurants} />
        <p>Green riders · Red restaurants. Hover or tap a marker for its name.</p>
        <p>Duplicate assignments cover all recorded orders. Capacity includes current reservations.</p>
        {loads.map(a => (
          <div className="item" key={a.id}>
            <div className="row">
              <b>{a.name} {!a.location && "· offline"}</b>
              <small>{a.offers.length} / {a.capacity} slots</small>
            </div>
            <progress aria-label={a.name + " occupied slots"} value={a.offers.length} max={a.capacity} />
            {a.offers.map(s => <p key={s.slot}>Slot {s.slot} · {short(s.orderId)} · {s.phase}</p>)}
          </div>
        ))}
      </section>
      {orderId && <section className="panel" id="audit">
        <h2>Audit · {short(orderId)}</h2>
        {!history && <p>Loading history…</p>}
        {history?.events.map(e => <p key={e.id}>{time(e.at)} · {e.kind}</p>)}
        {history?.offers.map(o => <div className="item" key={o.id}>
          <b>{o.actor.name} · slot {o.slot} · {o.phase}</b>
          <p>Sent {time(o.created)} · deadline {time(o.expires)}</p>
          {o.acceptedAt && <p>Accepted {time(o.acceptedAt)}</p>}
          {o.closedAt && <p>Released {time(o.closedAt)}</p>}
        </div>)}
      </section>}
    </>
  );
}
