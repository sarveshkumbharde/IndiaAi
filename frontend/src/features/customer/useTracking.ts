import { apiBase } from "../../api/base";
import type { Order } from "../../types/models";
import { auth } from "../auth/session";
import { useState, useEffect } from "react";
export function useTracking(order: Order) {
  const [data, set] = useState(order),
    [online, connect] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function listen() {
      while (!controller.signal.aborted) {
        try {
          const res = await fetch(apiBase + "orders/" + order.id + "/track", {
            headers: auth(),
            signal: controller.signal,
          });
          if (!res.ok) throw Error();
          const reader = res
            .body!.pipeThrough(new TextDecoderStream())
            .getReader();
          let buffer = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += value;
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop()!;
            for (const chunk of chunks) {
              if (chunk.startsWith("data: ")) {
                const next: Order = JSON.parse(chunk.slice(6));
                set(prev => ({
                  ...next,
                  road: next.road ?? (next.route_id && prev.route_id === next.route_id ? prev.road : undefined),
                }));
                connect(true);
              }
            }
          }
        } catch {}
        connect(false);
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
    listen();
    return () => controller.abort();
  }, [order.id]);
  return { data: online ? data : order, online };
}
