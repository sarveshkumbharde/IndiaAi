import type { User } from "../../types/models";
export const user: User | null = JSON.parse(
  sessionStorage.getItem("actor") || "null",
);
export const auth = () => ({ Authorization: "Bearer " + user?.token });
