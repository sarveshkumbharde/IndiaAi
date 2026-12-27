import type { Point } from "../../types/models";

export const router = (import.meta.env.VITE_OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");

// Only synthetic demo pins may enter this function. Never pass a GPS fix.
export async function roadPath(from: Point, to: Point, signal: AbortSignal): Promise<Point[]> {
  const coords = [from, to].map(p => p.lng + "," + p.lat).join(";");
  const response = await fetch(router + "/route/v1/driving/" + coords +
    "?overview=full&geometries=geojson&steps=false", { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
  if (!response.ok) throw Error("Road routing unavailable");
  const line = (await response.json()).routes?.[0]?.geometry?.coordinates;
  if (!Array.isArray(line) || !line.length) throw Error("No road path found");
  const points: Point[] = line.map(([lng, lat]: number[]) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw Error("Invalid route");
    return { lat, lng };
  });
  // Bound the JSON upload while keeping endpoints exact.
  const stride = Math.max(1, Math.ceil(points.length / 600));
  return [{ lat: from.lat, lng: from.lng }, ...points.filter((_, i) => i % stride === 0),
    { lat: to.lat, lng: to.lng }];
}
