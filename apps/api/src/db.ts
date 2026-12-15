import pg from 'pg';

/** One connection pool per database user (api, auth, worker). */
export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10 });
}

/**
 * Runs fn in a transaction as the given user, so row-level security applies to every query
 * (Architecture.md §4 "Request flow", step 3). Must be used with the app_api pool.
 */
export async function withUser<T>(
  pool: pg.Pool,
  userId: string,
  fn: (client: pg.PoolClient) => Promise<T>,
  sourceType: string = 'staff',
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('app.user_id', $1, true), set_config('app.source_type', $2, true)`, [
      userId,
      sourceType,
    ]);
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
