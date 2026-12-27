import { HttpError } from "../../shared/errors";

const declarations = [
  {
    name: "getTracking",
    description: "Get the current order status, rider location and estimated arrival time.",
  },
  {
    name: "classifyDelay",
    description: "Check why delivery is late, slow or delayed, using recorded order events.",
  },
];

type Selection = {
  tool: "getTracking" | "classifyDelay";
  routing: "gemini";
};

// The model selects a tool. The server controls the order ID and generates the answer.
export async function chooseTool(
  question: string,
  key: string | undefined,
  model: string,
  request: typeof fetch = fetch,
): Promise<Selection> {
  if (!key?.trim()) throw new HttpError(503, "GEMINI_NOT_CONFIGURED");
  const signal = AbortSignal.timeout(5000);

  try {
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) + ":generateContent";
    const result = await request(url, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: question }] }],
        tools: [{ functionDeclarations: declarations }],
        toolConfig: { functionCallingConfig: { mode: "ANY" } },
      }),
    });
    if (result.status === 429) throw new HttpError(503, "GEMINI_RATE_LIMITED");
    if (!result.ok) throw new HttpError(502, "GEMINI_REQUEST_FAILED");

    const parts = (await result.json())?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        const tool = part?.functionCall?.name;
        if (tool === "getTracking" || tool === "classifyDelay") {
          return { tool, routing: "gemini" };
        }
      }
    }
    throw new HttpError(502, "GEMINI_INVALID_RESPONSE");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (signal.aborted) throw new HttpError(504, "GEMINI_TIMEOUT");
    if (error instanceof SyntaxError) throw new HttpError(502, "GEMINI_INVALID_RESPONSE");
    throw new HttpError(503, "GEMINI_UNAVAILABLE");
  }
}
