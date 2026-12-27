import test from "node:test";
import assert from "node:assert/strict";
import { chooseTool } from "../../src/modules/support/gemini";

const model = "gemini-3.5-flash-lite";

test("selects a declared Gemini tool and ignores model-supplied arguments", async () => {
  const result = await chooseTool("What is holding it up?", "fake", model, async (url, init) => {
    assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent");
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "fake");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.toolConfig.functionCallingConfig.mode, "ANY");
    assert.deepEqual(body.contents[0].parts, [{ text: "What is holding it up?" }]);
    const parts = [{ text: "ignored" }, { functionCall: { name: "classifyDelay", args: { order_id: "other" } } }];
    return Response.json({ candidates: [{ content: { parts } }] });
  });
  assert.deepEqual(result, { routing: "gemini", tool: "classifyDelay" });
});

test("missing credentials reject the request before contacting Gemini", async () => {
  let contacted = false;
  await assert.rejects(
    chooseTool("Where is it?", "", model, async () => {
      contacted = true;
      return Response.error();
    }),
    { status: 503, code: "GEMINI_NOT_CONFIGURED" },
  );
  assert.equal(contacted, false);
});

test("provider failures and invalid tools never produce a selection", async () => {
  const parts = [{ functionCall: { name: "cancelOrder" } }];
  const cases = [
    [new Response(null, { status: 429 }), 503, "GEMINI_RATE_LIMITED"],
    [new Response(null, { status: 403 }), 502, "GEMINI_REQUEST_FAILED"],
    [Response.json({ candidates: [{ content: { parts } }] }), 502, "GEMINI_INVALID_RESPONSE"],
    [Response.json({}), 502, "GEMINI_INVALID_RESPONSE"],
    [new Response("invalid JSON"), 502, "GEMINI_INVALID_RESPONSE"],
  ] as const;
  for (const [response, status, code] of cases) {
    await assert.rejects(
      chooseTool("Why is it late?", "fake", model, async () => response),
      { status, code },
    );
  }
  await assert.rejects(
    chooseTool("Where is it?", "fake", model, async () => { throw new Error("offline"); }),
    { status: 503, code: "GEMINI_UNAVAILABLE" },
  );
});
