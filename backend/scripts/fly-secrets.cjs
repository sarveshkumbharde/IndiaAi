// Run from the repository root. Secrets go to flyctl on stdin, never in argv or logs.
const { readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const env = require("dotenv").parse(readFileSync(join(__dirname, "../.env.deployment")));
const keys = ["DATABASE_URL", "DIRECT_URL", "REDIS_URL", "JWT_SECRET", "WEBHOOK_SECRET", "DEMO_PASSWORD"];
for (const key of keys) {
  if (!env[key]?.trim()) throw Error("Missing " + key);
}
if (env.GEMINI_API_KEY) keys.push("GEMINI_API_KEY");
if (env.GEMINI_MODEL) keys.push("GEMINI_MODEL");
if (env.JWT_SECRET.length < 32 || env.DEMO_PASSWORD.length < 12 || env.WEBHOOK_SECRET.length < 12)
  throw Error("Check JWT, webhook and demo credential lengths");
if (!env.REDIS_URL.startsWith("rediss://")) throw Error("Hosted Redis requires TLS");
if (process.argv[2] === "--check") {
  console.log("Deployment variables validated locally");
} else if (process.argv[2] === "--stage") {
  const input = keys.map(k => k + "=" + JSON.stringify(env[k])).join("\n") + "\n";
  const result = spawnSync("flyctl", ["secrets", "import", "--stage"], {
    cwd: join(__dirname, "../.."), stdio: ["pipe", "inherit", "inherit"], input,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  throw Error("Pass --check to validate or --stage to upload the deployment secrets");
}