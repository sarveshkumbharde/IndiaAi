import { useEffect, useMemo, useRef, useState } from "react";
import { post } from "../../api/client";
import type { Order, Point } from "../../types/models";
import { MapView } from "../../components/MapView";
import { short } from "../../utils/format";
import { roadPath, router } from "../rider/route";
import { useTracking } from "./useTracking";

const phases = ["PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED"];
const labels = ["Placed", "Preparing", "Ready", "On the way", "Delivered"];
const delays: Record<string, string> = {
  RIDER_UNAVAILABLE: "No nearby rider is free yet. Dispatch will keep trying.",
  RESTAURANT_DELAY: "Preparation is taking longer than expected.",
  TRANSIT_DELAY: "The trip is taking longer than expected.",
  RIDER_LOCATION_STALE: "Location paused. The ETA will return with the next rider update.",
};

export function Tracker({ order }: { order: Order }) {
  const { data, online } = useTracking(order);
  const [answer, say] = useState("");
  const [asking, ask] = useState(false);
  const [preview, show] = useState<Point[]>([]);
  const [notice, tell] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const road = useMemo(() => data.road ? [...(data.road.approach ?? []), ...data.road.delivery] : [], [data.road]);
  const stage = phases.indexOf(data.status);
  const complete = stage === 4 || data.status === "CANCELLED";
  const rider = order.riderName || "Your rider";
  const message = delays[data.delay] ?? ({
    PLACED: data.paid ? "Waiting for the kitchen to confirm." : "Pay to send this order to the kitchen.",
    ACCEPTED: "The kitchen is preparing your food.",
    READY: data.rider ? rider + " is collecting your order." : "Looking for a nearby rider.",
    PICKED_UP: rider + " is on the way to you.",
    DELIVERED: "Delivered. Enjoy your meal!",
    CANCELLED: "This order was cancelled.",
  } as Record<string, string>)[data.status];
  const previewRoute = async () => {
    const controller = new AbortController();
    request.current = controller;
    tell("Finding roads…");
    try {
      const points = await roadPath({ lat: data.pickupLat, lng: data.pickupLng }, data, controller.signal);
      if (!controller.signal.aborted) { show(points); tell(""); }
    } catch {
      if (!controller.signal.aborted) tell("Road preview unavailable. Live tracking still works.");
    }
  };
  const at = data.location?.at;
  return (
    <section className="panel tracker" id="tracker" aria-label="Order tracking">
      <div className="row">
        <b>{order.restaurantName} · {short(data.id)}</b>
        <small className={online ? "positive" : ""}>{online ? "● LIVE" : "Reconnecting"}</small>
      </div>
      <div className="arrival" aria-live="polite">
        <h2>{data.status.replace("_", " ")}{data.eta_minutes ? " · " + data.eta_minutes + " min" : ""}</h2>
        <p>{message}</p>
      </div>
      {stage >= 0 && <ol className="steps" aria-label="Delivery progress">
        {labels.map((label, i) => <li key={label} className={i <= stage ? "reached" : ""}
          aria-current={i === stage ? "step" : undefined}>{label}</li>)}
      </ol>}
      <MapView order={data} route={road.length ? road : preview} preview={!road.length} />
      <div className="map-key">
        <span>Kitchen</span><span>Rider</span><span>Drop-off</span>
      </div>
      {!complete && <>
        {road.length > 0 ? <div className="trip-note">
          <b>{((data.remaining_metres ?? 0) / 1000).toFixed(2)} km left</b>
          <span>Green ahead · Gray traveled</span>
        </div> : preview.length ? <p>Dashed line shows the planned kitchen-to-door route. The rider may take a different path.</p> :
          <details className="preview">
            <summary>Preview the road route</summary>
            <p>Send the kitchen and drop-off pins to {router}. Use demo addresses only. Rider GPS stays private.</p>
            <button className="light" disabled={notice === "Finding roads…"} onClick={previewRoute}>Show road route</button>
            <p role="status">{notice}</p>
          </details>}
        {at && <p>Rider position updated at {new Date(at).toLocaleTimeString()} · ETA at regular speed</p>}
      </>}
      <div className="flex gap-2 flex-wrap mt-4">
        {["Where is my order?", "Why is it late?"].map(question => (
          <button className="light" key={question} disabled={asking} onClick={async () => {
            ask(true);
            say("Checking your order…");
            try { say((await post("support/ask", { question, order_id: data.id })).answer); }
            catch (e) { say(e instanceof Error ? e.message : "Support unavailable"); }
            finally { ask(false); }
          }}>{question}</button>
        ))}
      </div>
      <p aria-live="polite">{answer}</p>
    </section>
  );
}
