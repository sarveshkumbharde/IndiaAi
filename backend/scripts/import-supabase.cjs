// Run from backend with npm run db:import. Only the local container is writable.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const { parse } = require("dotenv");

function docker(args, env = {}, input = "ignore", output = "pipe") {
  const result = spawnSync("docker", args, {
    env: { ...process.env, ...env },
    stdio: [input, output, "inherit"],
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("Docker database operation failed. See the error above.");
  return result.stdout?.toString().trim();
}

const tables = ["Actor", "Order", "Event", "Offer", "Payment", "_prisma_migrations"];

// PostgreSQL collations can sort the leading underscore differently.
function parseCounts(output) {
  const counts = new Map();
  for (const row of output.trim().split(/\r?\n/)) {
    const [table, count, ...extra] = row.split("|");
    if (!tables.includes(table) || counts.has(table) || extra.length || !/^\d+$/.test(count))
      throw Error("Unexpected row count output: " + row);
    counts.set(table, count);
  }
  for (const table of tables)
    if (!counts.has(table)) throw Error("Missing row count for " + table);
  return counts;
}

function compareCounts(source, local) {
  const expected = parseCounts(source);
  const actual = parseCounts(local);
  const differences = tables.filter(t => expected.get(t) !== actual.get(t));
  if (differences.length)
    throw Error("Row counts differ. " + differences.map(t =>
      t + " Supabase=" + expected.get(t) + " local=" + actual.get(t)).join(", "));
}

function main() {
  const verifyOnly = process.argv[2] === "--verify";
  if (process.argv.length > 2 && !verifyOnly) throw Error("Unknown import option");
  const local = parse(fs.readFileSync(".env"));
  const deployment = parse(fs.readFileSync(".env.deployment"));
  const source = new URL(deployment.DIRECT_URL);
  if (!local.TOMATO_PASSWORD) throw Error("Missing local TOMATO_PASSWORD.");
  if (!["postgres:", "postgresql:"].includes(source.protocol) ||
      !/\.(supabase\.com|supabase\.co)$/.test(source.hostname) ||
      (source.port && source.port !== "5432") ||
      source.searchParams.get("schema") !== "tomato" || !source.password)
    throw Error("Expected a Supabase direct or session URI on port 5432 for schema tomato.");
  for (const key of ["DATABASE_URL", "DIRECT_URL", "REDIS_URL"]) {
    if (process.env[key] && process.env[key] !== local[key])
      throw Error("Remove the shell override for " + key + " first.");
    const url = new URL(local[key]);
    if (url.hostname !== "127.0.0.1" || (key === "REDIS_URL"
      ? url.port !== "6380"
      : url.port !== "5433" || url.pathname !== "/tomato" || url.searchParams.get("schema") !== "tomato"))
      throw Error("Expected the local Docker configuration in .env");
  }

  const container = docker(["compose", "-p", "tomato-local", "-f", "compose.yaml", "ps", "-q", "postgres"]);
  if (!/^[a-f0-9]{12,64}$/.test(container)) throw Error("Start local Compose services first.");
  const remote = {
    PGHOST: source.hostname, PGPORT: "5432",
    PGUSER: decodeURIComponent(source.username),
    PGDATABASE: decodeURIComponent(source.pathname.slice(1)),
    PGPASSWORD: decodeURIComponent(source.password),
    PGSSLMODE: "require", PGCONNECT_TIMEOUT: "20",
    PGOPTIONS: "-c default_transaction_read_only=on",
  };
  const target = {
    PGHOST: "127.0.0.1", PGPORT: "5432", PGUSER: "tomato",
    PGDATABASE: "tomato", PGPASSWORD: local.TOMATO_PASSWORD,
  };
  // Pass libpq settings by variable name. Never put passwords on the command line.
  function pg(env, args, input, output) {
    return docker(["exec", "-i", ...Object.keys(env).flatMap(k => ["-e", k]), container, ...args],
      env, input, output);
  }
  const query = (env, sql) => pg(env, ["psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-c", sql]);
  if (!verifyOnly && query(target, "SELECT 1 FROM pg_namespace WHERE nspname='tomato'"))
    throw Error("Local tomato schema exists. Refusing to overwrite it. Import only into a fresh volume.");

  const counts = tables.map(t => `SELECT '${t}', count(*) FROM tomato."${t}"`).join(" UNION ALL ") + " ORDER BY 1";
  const expected = query(remote, counts);
  console.log("Supabase row counts\n" + expected);
  if (!verifyOnly) {
    fs.mkdirSync("tmp", { recursive: true });
    const archive = "tmp/tomato-" + Date.now() + ".dump";
    const file = fs.openSync(archive + ".partial", "wx", 0o600);
    try {
      pg(remote, ["pg_dump", "--format=custom", "--schema=tomato", "--no-owner", "--no-privileges",
        "--no-publications", "--no-subscriptions", "--lock-wait-timeout=15s"], "ignore", file);
    } finally {
      fs.closeSync(file);
    }
    fs.renameSync(archive + ".partial", archive);
    console.log("Private backup saved to " + archive);
    const backup = fs.openSync(archive, "r");
    try {
      pg(target, ["pg_restore", "--dbname=tomato", "--single-transaction", "--exit-on-error",
        "--no-owner", "--no-privileges"], backup, "inherit");
    } finally {
      fs.closeSync(backup);
    }
  }
  const actual = query(target, counts);
  console.log("Local row counts\n" + actual);
  compareCounts(expected, actual);
  console.log("Counts match. Run npm run migrate next.");
}

module.exports = { compareCounts };
if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof TypeError ? "Check the connection URLs in both environment files." : err.message);
    process.exitCode = 1;
  }
}
