import test from "node:test";
import assert from "node:assert/strict";
const { compareCounts } = require("../../scripts/import-supabase.cjs");

const rows = ["Actor|142", "Event|339", "Offer|26", "Order|75", "Payment|75"];
const migrations = "_prisma_migrations|4";
const source = [migrations, ...rows].join("\n");
const local = [...rows, migrations].join("\r\n");

test("restore verification tolerates different database collations and line endings", () => {
  assert.doesNotThrow(() => compareCounts(source, local));
});

test("restore verification reports changed, missing or duplicate counts", () => {
  assert.throws(() => compareCounts(source, local.replace("Order|75", "Order|74")),
    /Order Supabase=75 local=74/);
  assert.throws(() => compareCounts(source, rows.join("\n")), /Missing row count/);
  assert.throws(() => compareCounts(source, local + "\nActor|142"), /Unexpected/);
});
