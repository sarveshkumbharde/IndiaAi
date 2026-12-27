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
  const limit = /(^|\/)worker\/index\.[jt]s$/.test(path)
    ? settings.DB_WORKER_CONNECTIONS
    : /(^|\/)server\.[jt]s$/.test(path)
      ? settings.DB_API_CONNECTIONS
      : settings.DB_SCRIPT_CONNECTIONS;
  const url = new URL(settings.DATABASE_URL);
  if (limit) url.searchParams.set("connection_limit", String(limit));
  if (settings.DB_POOL_TIMEOUT_SECONDS)
    url.searchParams.set("pool_timeout", String(settings.DB_POOL_TIMEOUT_SECONDS));
  return url.href;
}
