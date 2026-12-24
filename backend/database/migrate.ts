import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, getPool } from '../src/config/database.js'
import { logger } from '../src/utils/logger.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.join(__dirname, 'migrations')

export async function runMigrations(): Promise<string[]> {
  const pool = getPool()
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)

  const existing = await pool.query<{ id: string }>('SELECT id FROM schema_migrations')
  const appliedSet = new Set(existing.rows.map((r) => r.id))

  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort()

  const newlyApplied: string[] = []

  for (const file of files) {
    if (appliedSet.has(file)) continue
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file])
      await client.query('COMMIT')
      newlyApplied.push(file)
      logger.info('Applied PostgreSQL migration', { migration: file })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  return newlyApplied
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then((applied) => {
      logger.info('Migration complete', { appliedCount: applied.length, applied })
    })
    .catch((err) => {
      logger.error('Migration failed', { error: (err as Error).message })
      process.exitCode = 1
    })
    .finally(async () => {
      await closePool()
    })
}
