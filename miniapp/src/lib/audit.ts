import { PoolClient } from "pg";

/**
 * Inserts an audit row into `transaction_history` using UTC timestamp parity
 * with the Python bot (`datetime.utcnow()`).
 */
export async function recordTransaction(
  client: PoolClient,
  userId: number,
  amount: number,
  category: string,
  description: string
): Promise<void> {
  await client.query(
    `INSERT INTO transaction_history (user_id, amount, category, description, created_at)
     VALUES ($1, $2, $3, $4, (NOW() AT TIME ZONE 'UTC'))`,
    [userId, Math.trunc(amount), category.slice(0, 50), description.slice(0, 250)]
  );
}
