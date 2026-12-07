import { Pool, PoolClient, QueryResultRow } from "pg";

let pool: Pool | null = null;

function getDatabaseUrl(): string {
  const rawDbUrl = process.env.DATABASE_URL;
  if (!rawDbUrl) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Set DATABASE_URL in .env.local or your deployment environment."
    );
  }
  return rawDbUrl
    .replace("?sslmode=require", "")
    .replace("&sslmode=require", "");
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function getDbPool(): Pool {
  if (!pool) {
    const cleanDbUrl = getDatabaseUrl();
    const caCert = process.env.DB_CA_CERT?.replace(/\\n/g, "\n");
    const ssl = caCert
      ? { ca: caCert, rejectUnauthorized: true }
      : { rejectUnauthorized: false };
    try {
      const parsed = new URL(cleanDbUrl);
      console.info(`[DB] Pool initialized for host: ${parsed.hostname}`);
    } catch {
      console.info("[DB] Pool initialized");
    }
    pool = new Pool({
      connectionString: cleanDbUrl,
      ssl,
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
      keepAlive: true,
    });

    pool.on("error", (err) => {
      console.warn("PostgreSQL pool idle error:", err.message);
    });
  }
  return pool;
}

/**
 * Execute a parameterized query against PostgreSQL.
 */
export async function queryDb<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const p = getDbPool();
  const res = await p.query<T>(text, params);
  return res.rows;
}

/**
 * Execute a callback inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK) on a single client.
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const p = getDbPool();
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
