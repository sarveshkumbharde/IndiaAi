import assert from "node:assert/strict";
import test from "node:test";
import { poolUrl } from "../../src/infrastructure/pool";

const DATABASE_URL = "postgresql://user:p%40ss@localhost/db?schema=tomato&sslmode=require&connection_limit=5";
test("API, worker and scripts use separate pools without losing URL parameters", () => {
  const settings = {
    DATABASE_URL,
    DB_API_CONNECTIONS: 16,
    DB_WORKER_CONNECTIONS: 14,
    DB_SCRIPT_CONNECTIONS: 6,
    DB_POOL_TIMEOUT_SECONDS: 15,
  };
  for (const [path, limit] of [
    ["D:\\IndiaAi\\backend\\src\\server.ts", "16"],
    ["/app/src/worker/index.ts", "14"],
    ["scripts/saturation.ts", "6"],
  ]) {
    const url = new URL(poolUrl(settings, path));
    assert.deepEqual(url.searchParams.getAll("connection_limit"), [limit]);
    assert.equal(url.searchParams.get("schema"), "tomato");
    assert.equal(url.searchParams.get("sslmode"), "require");
    assert.equal(url.searchParams.get("pool_timeout"), "15");
    assert.equal(url.password, "p%40ss");
  }
});

test("unconfigured deployments retain their original pool settings", () => {
  assert.equal(poolUrl({ DATABASE_URL }, "src/server.ts"), DATABASE_URL);
});
