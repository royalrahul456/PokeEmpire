import { Pool, PoolClient, QueryResultRow } from "pg";

let pool: Pool | null = null;

function getDatabaseUrl(): string {
  const rawDbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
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
  return Boolean(process.env.DATABASE_URL || process.env.SUPABASE_DB_URL);
}

export function getDbPool(): Pool {
  if (!pool) {
    const cleanDbUrl = getDatabaseUrl();
    pool = new Pool({
      connectionString: cleanDbUrl,
      ssl: {
        rejectUnauthorized: false,
      },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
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
  try {
    const p = getDbPool();
    const res = await p.query<T>(text, params);
    return res.rows;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("Database query failed:", message);
    throw error;
  }
}

/**
 * Execute a callback inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK).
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
