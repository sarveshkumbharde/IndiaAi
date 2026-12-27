import "dotenv/config";
import { createHmac, randomUUID } from "node:crypto";
export type Actor = { id: string; token: string };
export const base =
  process.env.API_URL ?? "http://localhost:" + (process.env.PORT ?? 4000);
export async function api(
  path: string,
  a?: Actor,
  body?: unknown,
  headers: Record<string, string> = {},
  expected = 0,
) {
  const res = await fetch(base + "/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(a ? { Authorization: "Bearer " + a.token } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (path === "eval/actors" && (data?.error?.code === "EVAL_DISABLED" || res.status === 401)) {
    throw new Error(
      "The target API did not expose POST /api/eval/actors. Set ENABLE_EVAL=true in " +
      "backend/.env, restart the API and worker, and check API_URL points to the test server.",
    );
  }
  if (expected ? res.status !== expected : !res.ok)
    throw Error(path + " " + res.status + " " + JSON.stringify(data));
  return data;
}
export async function fixtures(
  n: number,
  near: { lat: number; lng: number },
  capacity = 2,
  restaurants = 1,
  customers = 1,
): Promise<{ riders: Actor[]; restaurants: Actor[]; customers: Actor[] }> {
  return api("eval/actors", undefined, {
    riders: n,
    restaurants,
    customers,
    near,
    rider_capacity: capacity,
  });
}
export function pay(id: string, expected = 200) {
  const body = {
    id: "payment-" + id,
    type: "payment.succeeded",
    data: { order_id: id, amount: 10000 },
  };
  const t = Math.floor(Date.now() / 1000);
  const hash = createHmac("sha256", process.env.WEBHOOK_SECRET!)
    .update(t + "." + JSON.stringify(body))
    .digest("hex");
  return api(
    "payments/webhook",
    undefined,
    body,
    { "X-Signature": "t=" + t + ",v1=" + hash },
    expected,
  );
}
export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
export const place = (
  customer: Actor,
  restaurant: Actor,
  key: string = randomUUID(),
) =>
  api(
    "orders",
    customer,
    { restaurant_id: restaurant.id, total: 10000 },
    { "Idempotency-Key": key },
  );
export const step = (a: Actor, id: string, status: string, expected = 200) =>
  api("orders/" + id + "/status", a, { status }, {}, expected);
export const offers = (a: Actor) =>
  api("riders/" + a.id + "/offers", a).then((x) => x.offers);
export const accept = (a: Actor, id: string, expected = 200) =>
  api("riders/" + a.id + "/offers/" + id + "/accept", a, {}, {}, expected);
