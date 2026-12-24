import pg from 'pg'
import { env } from './env.js'
import { logger } from '../utils/logger.js'

const { Pool } = pg

let pool: pg.Pool | null = null

export function createPool(connectionString = env.DATABASE_URL): pg.Pool {
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not configured. Set your Neon PostgreSQL connection string in environment variables.'
    )
  }

  const created = new Pool({
    connectionString,
    max: process.env.VERCEL ? Math.min(env.DB_POOL_MAX, 5) : env.DB_POOL_MAX,
    idleTimeoutMillis: process.env.VERCEL ? 10_000 : env.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
    allowExitOnIdle: Boolean(process.env.VERCEL),
    ssl: env.useSsl ? { rejectUnauthorized: true } : undefined
  })

  created.on('error', (err) => {
    logger.error('Unexpected PostgreSQL pool error', { error: err.message })
  })

  return created
}

export function getPool(): pg.Pool {
  if (!pool) {
    pool = createPool()
  }
  return pool
}

export function setPoolForTests(testPool: pg.Pool | null): void {
  pool = testPool
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params)
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number }> {
  if (!env.DATABASE_URL && !pool) {
    return { ok: false, latencyMs: 0 }
  }
  const start = Date.now()
  try {
    await getPool().query('SELECT 1')
    return { ok: true, latencyMs: Date.now() - start }
  } catch (err) {
    logger.warn('Database health check failed', { error: (err as Error).message })
    return { ok: false, latencyMs: Date.now() - start }
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    const active = pool
    pool = null
    await active.end()
  }
}
