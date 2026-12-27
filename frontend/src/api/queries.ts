import { apiBase } from "./base";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { auth, user } from "../features/auth/session";
import type { Order, Point } from "../types/models";

export type KitchenInfo = Point & {
  id: string;
  name: string;
  menu: { name: string; price: number }[];
};
type Slot = { orderId: string; slot: number; phase: string; expires: string };
type FleetData = {
  riders: (Point & { name: string })[];
  restaurants: (Point & { name: string })[];
  loads: { id: string; name: string; capacity: number; location: Point | null; offers: Slot[] }[];
  metrics: { waiting: number; active: number; pending: number; duplicates: number; overflow: number };
};
type Audit = {
  events: { id: number; kind: string; at: string }[];
  offers: (Slot & { id: string; actor: { name: string }; created: string; acceptedAt: string | null; closedAt: string | null })[];
};
type Pending = { order_id: string; offer_id: string; restaurant: string; slot: number; expires_at: string };
export const api = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: apiBase, headers: auth() }),
  endpoints: (b) => ({
    accounts: b.query<{ accounts: { id: string; role: string; name: string }[] }, void>({
      query: () => "demo/accounts",
    }),
    audit: b.query<Audit, string>({ query: id => "admin/orders/" + id + "/audit" }),
    orders: b.query<{ orders: Order[] }, void>({ query: () => "orders" }),
    menu: b.query<{ restaurants: KitchenInfo[] }, void>({ query: () => "menu" }),
    offers: b.query<{ offers: Pending[] }, void>({
      query: () => "riders/" + user?.id + "/offers",
    }),
    fleet: b.query<FleetData, void>({ query: () => "fleet" }),
  }),
});
