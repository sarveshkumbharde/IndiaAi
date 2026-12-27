// Stream directly from the API origin so proxies cannot buffer tracking events.
const origin = import.meta.env.VITE_API_ORIGIN?.trim();
export const apiBase = (origin ? new URL(origin).origin : "") + "/api/";
