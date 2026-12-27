import { apiBase } from "../../api/base";
import { useEffect, useRef, useState } from "react";
import { post } from "../../api/client";
import { api } from "../../api/queries";
import { MapView } from "../../components/MapView";
import { auth, user } from "../auth/session";
import { short } from "../../utils/format";
import type { Order, Point } from "../../types/models";
import { roadPath, router } from "./route";
import { advance, metres, lengthOf } from "../../components/path";

const actor = user?.id;
const endpoint = "riders/" + actor;

export function Rider({ refresh, active }: { refresh: () => void; active: Order[] }) {
  const [mode, start] = useState("Offline");
  const [error, fail] = useState("");
  const [selected, select] = useState("");
  const [roads, useRoads] = useState(false);
  const [auto, automate] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [path, showPath] = useState<Point[]>([]);
  const [notice, setNotice] = useState("");
  const [, tick] = useState(0);
  const [position, move] = useState<Point>({ lat: user!.lat, lng: user!.lng });
  const lastPlan = useRef<{ orderId: string; version: string; delivery: Point[] } | null>(null);
  const options = useRef({ speed, auto });
  useEffect(() => { options.current = { speed, auto }; }, [speed, auto]);
  const demo = useRef(position);
  const { data, refetch } = api.useOffersQuery(undefined, { pollingInterval: 2000 });
  const [stops, setStops] = useState<{order_id: string; action: string}[]>([]);
  const assignments = active.map(o => o.id + o.status).join();
  useEffect(() => {
    setStops([]);
    if (active.length < 2 || mode === "Offline") return;
    const controller = new AbortController();
    fetch(apiBase + endpoint + "/itinerary", { headers: auth(), signal: controller.signal })
      .then(async res => {
        if (!res.ok) return;
        const plan = await res.json();
        if (controller.signal.aborted) return;
        setStops(plan.stops);
        if (plan.stops.length) select(plan.stops[0].order_id);
      }).catch(() => { /* Manual navigation remains available offline. */ });
    return () => controller.abort();
  }, [assignments, mode]);
  const current = active.find(o => o.id === selected) ?? active[active.length - 1];
  const id = current?.id;
  const status = current?.status;
  const lat = status === "READY" ? current?.pickupLat : current?.lat;
  const lng = status === "READY" ? current?.pickupLng : current?.lng;
  const dropLat = current?.lat, dropLng = current?.lng;
  const reset = (p: Point) => {
    demo.current = p;
    move(p);
  };

  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const stopped = () => controller.signal.aborted;
    let remaining: Point[] = [];
    let sending = false;
    let finished = false;
    let previous = performance.now();
    showPath([]);
    setNotice("");
    if (mode === "Offline") return;
    const target = lat == null || lng == null ? undefined : { lat, lng };
    let version: string | undefined;
    let afterPickup = 0;
    if (mode === "Demo ride" && target && id && status) {
      if (roads) {
        setNotice("Planning the road route…");
        const plan = async () => {
          const from = demo.current;
          const pickup = status === "READY";
          const destination = { lat: dropLat!, lng: dropLng! };
          const cached = lastPlan.current;
          if (!pickup && cached?.orderId === id && metres(from, cached.delivery[0]) < 10) {
            version = cached.version;
            remaining = cached.delivery;
          } else {
            const leg = (a: Point, b: Point) => metres(a, b) < 10
              ? Promise.resolve([a, b]) : roadPath(a, b, controller.signal);
            const approach = pickup ? await leg(from, target) : undefined;
            if (stopped()) return;
            // Space public routing requests apart. Reuse the delivery leg at pickup.
            if (approach) await new Promise(resolve => setTimeout(resolve, 1100));
            if (stopped()) return;
            const delivery = await leg(pickup ? target : from, destination);
            if (stopped()) return;
            const uploaded = await post("orders/" + id + "/route", { approach, delivery });
            if (stopped()) return;
            version = uploaded.id;
            lastPlan.current = { orderId: id, version: uploaded.id, delivery };
            remaining = approach ?? delivery;
            afterPickup = approach ? lengthOf(delivery) : 0;
          }
          previous = performance.now();
          showPath(remaining);
          setNotice("Following road route");
        };
        plan().then(() => {
          // Publish the first fix with the plan before advancing around a bend.
          if (!stopped() && version) void send(demo.current);
        }).catch(() => {
          if (!stopped()) setNotice("Road route unavailable. Turn off Follow roads to continue in a straight line.");
        });
      } else {
        remaining = [demo.current, target];
        showPath(remaining);
        setNotice("Direct simulation");
      }
    }
    const send = async (p: Point) => {
      if (stopped() || sending) return;
      sending = true;
      try {
        const route = version && remaining.length ? {
          id: version, orderId: id, stage: status,
          metresLeft: Math.round(lengthOf(remaining) + afterPickup),
        } : undefined;
        await post(endpoint + "/location", { lat: p.lat, lng: p.lng, route });
        if (stopped()) return;
        move(p);
        if (mode === "Demo ride" && target && remaining.length === 1) {
          setNotice(status === "READY" ? "At restaurant" : "At drop-off");
          if (options.current.auto && !finished && id) {
            finished = true;
            await post("orders/" + id + "/status", {
              status: status === "READY" ? "PICKED_UP" : "DELIVERED",
            });
            refresh();
          }
        }
      } catch (e) {
        if (!stopped()) fail(String(e));
      } finally {
        sending = false;
      }
    };
    const ping = () => {
      if (mode === "GPS") {
        if (!navigator.geolocation) return fail("GPS requires a secure browser context.");
        navigator.geolocation.getCurrentPosition(
          p => void send({ lat: p.coords.latitude, lng: p.coords.longitude }),
          () => { if (!stopped()) fail("GPS permission unavailable"); },
          { timeout: 4500 },
        );
      } else {
        const now = performance.now();
        if (remaining.length && !sending) {
          remaining = advance(remaining, (now - previous) / 1000 * options.current.speed * (24 / 3.6));
          demo.current = remaining[0];
          showPath(remaining);
        }
        previous = now;
        void send(demo.current);
      }
    };
    ping();
    const timer = setInterval(ping, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [mode, id, status, lat, lng, roads, dropLat, dropLng]);

  const pending = data?.offers.filter(o => Date.parse(o.expires_at) > Date.now()) ?? [];
  return (
    <section className="panel">
      <div className="row"><h2>Location sharing</h2><small className={mode === "Offline" ? "" : "positive"}>{mode === "Offline" ? "Sharing off" : "Sharing on"}</small></div>
      <div className="flex gap-2 flex-wrap">
        {["Offline", "Demo ride", "GPS"].map(m => (
          <button key={m} className={mode === m ? "" : "light"} aria-pressed={mode === m} onClick={() => {
            fail("");
            if (m !== "GPS") move(demo.current);
            start(m);
          }}>{m}</button>
        ))}
      </div>
      <p>{mode === "Offline" ? "Tap the map to set a demo start. Last ping expires after 60 seconds."
        : "Sending a position every 5 seconds."}</p>
      <div className="metrics">
        <div><strong>{active.length}</strong>Assigned</div>
        <div><strong>{pending.length}</strong>Offers</div>
        <div><strong>{Math.max(0, (user?.capacity ?? 0) - active.length - pending.length)} / {user?.capacity}</strong>Free slots</div>
      </div>
      {stops.length > 0 && <p>Suggested route · {stops.map(s =>
        (s.action === "PICKUP" ? "Pick up " : "Deliver ") + short(s.order_id)).join(" → ")}</p>}
      {pending.map(o => (
        <div className="row item" key={o.offer_id}>
          <span>{short(o.order_id)} · {o.restaurant} · slot {o.slot}</span>
          <button onClick={async () => {
            try {
              await post(endpoint + "/offers/" + o.offer_id + "/accept");
              fail("");
              select(o.order_id);
              refresh();
            } catch (e) { fail(String(e)); }
            finally { void refetch(); }
          }}>Accept · {Math.max(0, Math.ceil((Date.parse(o.expires_at) - Date.now()) / 1000))}s</button>
        </div>
      ))}
      <p role="alert">{error}</p>
      {current && <label>Navigate to
        <select value={current.id} onChange={e => select(e.target.value)}>
          {active.map(o => <option value={o.id} key={o.id}>{short(o.id)} · {o.status === "READY" ? o.restaurantName : o.customerName}</option>)}
        </select>
      </label>}
      {mode === "Demo ride" && <>
        <label className="toggle"><input type="checkbox" checked={roads} onChange={e => useRoads(e.target.checked)} /> Follow roads</label>
        <p>Share the road route with your customer. Use demo pins only. Routing by {router}.</p>
        <label className="toggle"><input type="checkbox" checked={auto} onChange={e => automate(e.target.checked)} /> Auto pickup and delivery on arrival</label>
        <select aria-label="Simulation speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
          {[1, 5, 10, 20].map(n => <option key={n} value={n}>{n}× speed</option>)}
        </select>
        <p>{notice || "Waiting for an assignment"}</p>
      </>}
      {current && <div className="trip-note"><b>{current.status === "READY" ? "Pick up at " + current.restaurantName : "Deliver to " + current.customerName}</b>
        <span>{path.length ? (lengthOf(path) / 1000).toFixed(2) + " km to stop" : short(current.id)}</span></div>}
      <MapView
        order={current && { ...current, location: position, remaining_metres: lengthOf(path) }}
        fleet={current ? [] : [{ ...position, name: user?.name }]}
        onPick={mode === "Offline" ? reset : undefined}
        route={path}
      />
    </section>
  );
}
