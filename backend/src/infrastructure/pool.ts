type Settings = {
  DATABASE_URL: string;
  DB_API_CONNECTIONS?: number;
  DB_WORKER_CONNECTIONS?: number;
  DB_SCRIPT_CONNECTIONS?: number;
  DB_POOL_TIMEOUT_SECONDS?: number;
};

// Each Node process owns one pool. Preserve TLS, schema and pooler parameters.
export function poolUrl(settings: Settings, entry: string) {
  const path = entry.replaceAll("\\", "/");
  const worker = /(^|\/)worker\/index\.[jt]s$/.test(path);
  const api = /(^|\/)server\.[jt]s$/.test(path);
  let limit = worker ? settings.DB_WORKER_CONNECTIONS
    : api ? settings.DB_API_CONNECTIONS : settings.DB_SCRIPT_CONNECTIONS;
  const url = new URL(settings.DATABASE_URL);
  // Two overlapping API + worker revisions must fit the 15-session deployment.
  if (url.hostname.endsWith(".pooler.supabase.com") && (!url.port || url.port === "5432")) {
    const cap = worker || api ? 3 : 1;
    const configured = limit ?? Number(url.searchParams.get("connection_limit"));
    limit = Number.isInteger(configured) && configured > 0 ? Math.min(configured, cap) : cap;
  }
  if (limit) url.searchParams.set("connection_limit", String(limit));
  if (settings.DB_POOL_TIMEOUT_SECONDS)
    url.searchParams.set("pool_timeout", String(settings.DB_POOL_TIMEOUT_SECONDS));
  return url.href;
}

export function poolBusy(error: unknown) {
  return error instanceof Error && (error.message.includes("EMAXCONNSESSION") ||
    ("code" in error && error.code === "P2024"));
}
