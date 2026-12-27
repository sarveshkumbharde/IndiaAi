import { apiBase } from "./base";
import { auth } from "../features/auth/session";
export async function post(
  path: string,
  data: unknown = {},
  headers: Record<string, string> = {},
) {
  const res = await fetch(apiBase + path, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error.message);
  return json;
}
