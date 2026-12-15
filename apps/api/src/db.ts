import pg from 'pg';

/** One connection pool per process. Later days add per-request transactions that set app.user_id for RLS. */
export function createPool(connectionString = process.env.DATABASE_URL): pg.Pool {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new pg.Pool({ connectionString, max: 10 });
}
