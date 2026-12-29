import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../../scripts/client";

test("the API root redirects visitors to public Swagger documentation", async () => {
  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/docs/");
  const docs = await fetch(base + "/docs/");
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /swagger-ui-bundle\.js/);
});
