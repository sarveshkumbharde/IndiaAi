type Schema = Record<string, unknown>;
const str = { type: "string" };
const int = { type: "integer" };
const positive = { type: "integer", minimum: 1 };
const obj = (properties: Schema, required = Object.keys(properties)) => ({
  type: "object", properties, ...(required.length ? { required } : {}),
});
const list = (items: Schema) => ({ type: "array", items });
const choice = (...values: string[]) => ({ ...str, enum: values });
const point = obj({
  lat: { type: "number", minimum: -85, maximum: 85 },
  lng: { type: "number", minimum: -180, maximum: 180 },
});
const actor = { id: str, token: str };
const count = { ...int, minimum: 0, maximum: 500 };
const state = choice("ACCEPTED", "READY", "PICKED_UP", "DELIVERED", "CANCELLED");
const order = { id: str, total: positive, status: choice("PLACED", ...state.enum),
  paid: { type: "boolean" }, rider_id: { ...str, nullable: true } };
const tracking = { eta_minutes: { ...int, nullable: true }, delay: str, location: { ...point, nullable: true } };
const ok = obj({ ok: { type: "boolean" } });
export const requests: Record<string, Schema> = {
  "/login": obj({ role: choice("CUSTOMER", "RESTAURANT", "RIDER", "ADMIN"), password: str, account_id: str }, ["role", "password"]),
  "/eval/actors": obj({ riders: count, customers: count, restaurants: count, near: point,
    rider_capacity: { ...positive, maximum: 50, default: 2 } }, ["riders", "customers", "restaurants", "near"]),
  "/orders": { ...obj({ restaurant_id: str, total: { ...positive, maximum: 100000000, description: "Amount in paise" },
    delivery_location: point, items: { ...list(obj({ id: { ...int, minimum: 0 }, quantity: { ...positive, maximum: 50 } })), minItems: 1, maxItems: 20 } },
    ["restaurant_id"]), anyOf: [{required:["items"]}, {required:["total"]}] },
  "/orders/{id}/status": obj({ status: state }),
  "/orders/{id}/route": obj({ approach: list(point), delivery: list(point) }, ["delivery"]),
  "/riders/{id}/location": obj({ ...point.properties, route: obj({ id: str, orderId: str,
    stage: choice("READY","PICKED_UP"), metresLeft: {type:"number",minimum:0} }) }, ["lat","lng"]),
  "/payments/webhook": obj({ id: str, type: choice("payment.succeeded"), data: obj({order_id: str, amount: positive}) }),
  "/support/ask": obj({ order_id: str, question: { ...str, minLength: 1, maxLength: 500 } }),
};
export const responses: Record<string, Schema> = {
  "/eval/actors": obj({ riders: list(obj({...actor, capacity: positive})), customers: list(obj(actor)), restaurants: list(obj(actor)) }),
  "post /orders": obj(order),
  "get /orders": obj({ orders: list(obj({ ...order, ...tracking })) }),
  "/orders/{id}": obj({ ...order, ...tracking, events: list(obj({kind: str, at: str})) }),
  "/orders/{id}/status": obj(order),
  "/riders/{id}/offers/{offerId}/accept": obj(order),
  "/riders/{id}/offers": obj({ offers: list(obj({ offer_id: str, order_id: str, expires_at: str, slot: positive })) }),
  "/riders/{id}/itinerary": obj({ distance_metres: int, stops: list(obj({ ...point.properties, action: choice("PICKUP","DROP"), order_id: str })) }),
  "/riders/{id}/location": ok,
  "/payments/webhook": ok,
  "/support/ask": obj({ ...tracking, answer: str, status: order.status, routing: choice("gemini","fallback"), tool: choice("classifyDelay","getTracking") }),
};
export const errorBody = obj({ error: obj({ code: str, message: str, request_id: str }) });
