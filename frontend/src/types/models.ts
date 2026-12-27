export type Point = { lat: number; lng: number };
export type Road = { approach?: Point[]; delivery: Point[] };
export type Order = Point & {
  id: string;
  restaurantName: string;
  customerName: string;
  riderName?: string;
  status: string;
  paid: boolean;
  total: number;
  rider: string | null;
  location: (Point & { at?: number }) | null;
  road?: Road;
  route_id?: string | null;
  remaining_metres?: number | null;
  eta_minutes: number | null;
  pickupLat: number;
  pickupLng: number;
  delay: string;
  items: { quantity: number; name: string }[];
  created: string;
};
export type User = Point & {
  name: string;
  id: string;
  role: string;
  token: string;
  capacity: number;
};
