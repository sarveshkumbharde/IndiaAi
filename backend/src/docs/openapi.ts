import { requests, responses, errorBody } from "./schemas";
const p = { lat: 18.52, lng: 73.856 };
const paths: Record<string, unknown> = {};
function route(
  method: string,
  path: string,
  summary: string,
  body?: unknown,
  header?: string,
  auth = true,
) {
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    name: m[1],
    in: "path",
    required: true,
    schema: { type: "string" },
  }));
  if (header)
    parameters.push({
      name: header,
      in: "header",
      required: true,
      schema: { type: "string" },
    });
  const stream = path.endsWith("/track");
  const status = method === "post" && path === "/orders" ? 201 : 200;
  paths["/api" + path] = {
    ...(paths["/api" + path] as object),
    [method]: {
      summary,
      parameters,
      security: auth ? [{ bearer: [] }] : [],
      requestBody: body
        ? {
            required: true,
            content: {
              "application/json": { schema: requests[path] ?? { type: "object" }, example: body },
            },
          }
        : undefined,
      responses: {
        [status]: {
          description: "Success",
          content: {
            [stream ? "text/event-stream" : "application/json"]: {
              schema: responses[method + " " + path] ?? responses[path] ?? { type: stream ? "string" : "object" },
            },
          },
        },
        default: {
          description: "Request rejected",
          content: {
            "application/json": {
              schema: errorBody,
              example: { error: { code: "INVALID_INPUT", message: "invalid input", request_id: "uuid" } },
            },
          },
        },
      },
    },
  };
}
route("get", "/demo/accounts", "Available demo identities", undefined, undefined, false);
route(
  "post",
  "/login",
  "Demo login",
  { role: "CUSTOMER", account_id: "demo-CUSTOMER", password: "demo password" },
  undefined,
  false,
);
route(
  "post",
  "/eval/actors",
  "Evaluation fixtures",
  { riders: 2, customers: 1, restaurants: 1, near: p, rider_capacity: 2 },
  undefined,
  false,
);
route("get", "/orders", "Latest orders visible to this actor");
route(
  "post",
  "/orders",
  "Create order in paise (demo uses items instead of total)",
  { restaurant_id: "uuid", delivery_location: p, total: 24900 },
  "Idempotency-Key",
);
route("get", "/orders/{id}", "Order details and history");
route(
  "post",
  "/orders/{id}/status",
  "ACCEPTED, READY, PICKED_UP, DELIVERED or CANCELLED",
  { status: "ACCEPTED" },
);
route("get", "/orders/{id}/track", "Live snapshots with ETA, remaining metres and road geometry when route_id changes");
route("post", "/orders/{id}/route", "Assigned demo rider shares a road route. Approach required before pickup.", {
  approach: [p, p], delivery: [p, p],
});
route("post", "/riders/{id}/location", "Update position. Demo riders may include route with id, orderId, stage (READY or PICKED_UP) and metresLeft.", p);
route("get", "/riders/{id}/itinerary", "Ordered pickup and drop stops from the rider's latest position");
route("get", "/riders/{id}/offers", "Pending delivery offers");
route(
  "post",
  "/riders/{id}/offers/{offerId}/accept",
  "Claim reserved delivery",
);
route(
  "post",
  "/payments/webhook",
  "Signed payment event",
  {
    id: "uuid",
    type: "payment.succeeded",
    data: { order_id: "uuid", amount: 24900 },
  },
  "X-Signature",
  false,
);
route("post", "/support/ask", "Order tracking and delay tools with Gemini or local fallback", {
  order_id: "uuid",
  question: "Why is it late?",
});
route("get", "/menu", "Demo menu");
route("get", "/fleet", "Admin fleet positions, slot occupancy and assignment integrity");
route("get", "/admin/orders/{id}/audit", "Admin event and offer history");
route("post", "/orders/{id}/pay", "Demo checkout");
export const spec = {
  openapi: "3.0.3",
  info: { title: "Tomato Live", version: "1.0.0" },
  components: {
    securitySchemes: {
      bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  paths,
};
