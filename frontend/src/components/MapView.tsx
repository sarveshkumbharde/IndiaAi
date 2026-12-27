import { useEffect, useRef } from "react";
import type { CircleMarker as LeafletCircle } from "leaflet";
import type { Order, Point } from "../types/models";
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap, useMapEvents, Polyline } from "react-leaflet";
import { advance, lengthOf, metres, segment } from "./path";
import "leaflet/dist/leaflet.css";

type Named = Point & { id?: string; name?: string };
type Props = {
  order?: Order;
  fleet?: Named[];
  kitchens?: Named[];
  pin?: Point;
  onPick?: (p: Point) => void;
  route?: Point[];
  preview?: boolean;
};

function Controls({ points, frame, onPick }: Pick<Props, "onPick"> & { points: Point[]; frame: string }) {
  const map = useMap();
  const last = useRef("");
  useEffect(() => {
    if (!points.length || frame === last.current) return;
    last.current = frame;
    map.fitBounds(points.map(p => [p.lat, p.lng] as [number, number]),
      { padding: [44, 42], maxZoom: onPick ? 14 : 16, animate: false });
  }, [frame, points, map, onPick]);
  useMapEvents({
    click({ latlng }) {
      onPick?.({ lat: latlng.lat, lng: latlng.wrap().lng });
    },
  });
  return null;
}

function MovingRider({ position, label, permanent, route, left, version }: {
  position: Point; label: string; permanent: boolean;
  route: Point[]; left: number; version?: string | null;
}) {
  const marker = useRef<LeafletCircle>(null);
  // React Leaflet must not reset the marker to the newest fix before interpolation.
  const origin = useRef([position.lat, position.lng] as [number, number]);
  const previous = useRef({ route, left, version });
  const { lat, lng } = position;
  const latest = useRef({ route, left, version });
  useEffect(() => { latest.current = { route, left, version }; }, [route, left, version]);
  useEffect(() => {
    const dot = marker.current;
    if (!dot) return;
    const old = previous.current;
    previous.current = latest.current;
    const from = dot.getLatLng(), to = { lat, lng };
    const gap = metres(from, to);
    if (gap < 1 || gap > 1000 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dot.setLatLng(to);
      return;
    }
    const bend = old.version === version && old.route.length > 1 && old.left > left
      ? segment(old.route, old.left, left) : [];
    const path = [from, ...bend, to];
    const distance = lengthOf(path);
    const start = performance.now();
    let frame = 0;
    const move = (now: number) => {
      const fraction = Math.min(1, Math.max(0, (now - start) / 4800));
      dot.setLatLng(fraction === 1 ? to : advance(path, distance * fraction)[0]);
      if (fraction < 1) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [lat, lng, left, version]);
  return <CircleMarker ref={marker} center={origin.current} radius={10} className="live-rider"
    pathOptions={{ color: "#fff", weight: 3, fillColor: "#007956", fillOpacity: 1 }}>
    <Tooltip permanent={permanent} direction="top" offset={[0, -10]}>{label}</Tooltip>
  </CircleMarker>;
}

export function MapView({ order, fleet = [], kitchens = [], pin, onPick, route = [], preview }: Props) {
  const dots = kitchens.map(p => ({ point: p as Point, label: p.name || "Kitchen", color: "#d73620" }));
  if (pin) dots.push({ point: pin, label: "Drop-off", color: "#181f32" });
  if (order) {
    dots.push({ point: { lat: order.pickupLat, lng: order.pickupLng }, label: "Kitchen", color: "#d73620" });
    dots.push({ point: order, label: "Drop-off", color: "#181f32" });
  }
  const points = [...dots.map(d => d.point), ...fleet, ...route];
  if (order?.location) points.push(order.location);
  const frame = order ? [order.id, order.status, order.route_id, !!order.location, !!route.length, preview].join("/")
    : JSON.stringify([dots.map(d => [d.point.lat, d.point.lng]), fleet.map(f => f.id || f.name), !!onPick]);
  const riders: Named[] = order?.location ? [{ ...order.location, name: "Rider", id: order.rider ?? order.id }] : fleet;
  const left = order?.remaining_metres ?? lengthOf(route);
  const done = !preview && route.length > 1 && left < lengthOf(route)
    ? segment(route, lengthOf(route), left) : [];
  return (
    <MapContainer center={[18.52, 73.856]} zoom={13} style={{ height: onPick ? 210 : 330, borderRadius: 16 }}>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" />
      <Controls points={points} frame={frame} onPick={onPick} />
      {route.length > 1 && <>
        <Polyline positions={route} color="white" opacity={0.94} weight={9} />
        <Polyline className="planned-road" positions={route} color="#08664d" weight={5} dashArray={preview ? "7 8" : undefined} />
        {done.length > 1 && <Polyline positions={done} color="#83918f" weight={5} />}
      </>}
      {dots.map(({ point, label, color }, i) => (
        <CircleMarker key={label + i} center={[point.lat, point.lng]} radius={8}
          pathOptions={{ color: "white", fillColor: color, fillOpacity: 1 }}>
          <Tooltip permanent={!!order} direction="bottom" offset={[0, 8]}>{label}</Tooltip>
        </CircleMarker>
      ))}
      {riders.map((r, i) => <MovingRider key={r.id ?? i} position={r} label={r.name ?? "Rider"}
        permanent={!!order} route={preview ? [] : route} left={preview ? 0 : left} version={order?.route_id} />)}
    </MapContainer>
  );
}
