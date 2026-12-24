import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS, runMigrations } from './migrations.ts'
import { seedDatabase } from './seed.ts'

export interface DbContext {
  db: DatabaseSync
  dbPath: string
  uploadsDir: string
  resumesDir: string
}

function hasPendingMigrations(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'")
    .get() as { name?: string } | undefined
  if (!row?.name) return MIGRATIONS.length > 0
  const applied = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: string }>).map((r) => r.id)
  )
  return MIGRATIONS.some((m) => !applied.has(m.id))
}

export async function initDatabase(
  customDbPath?: string,
  customUploadsDir?: string,
  customResumesDir?: string
): Promise<DbContext> {
  const rootDir = process.cwd()
  const dbPath = customDbPath || process.env.CMS_DB_PATH || path.resolve(rootDir, 'data', 'cms.sqlite')
  const uploadsDir = customUploadsDir || process.env.CMS_UPLOADS_DIR || path.resolve(rootDir, 'data', 'uploads')
  const resumesDir =
    customResumesDir ||
    process.env.CMS_RESUMES_DIR ||
    path.resolve(path.dirname(uploadsDir), 'resumes')

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }
  fs.mkdirSync(uploadsDir, { recursive: true })
  fs.mkdirSync(resumesDir, { recursive: true })

  // Automatic backup before applying pending migrations to an existing DB
  if (dbPath !== ':memory:' && fs.existsSync(dbPath)) {
    const probe = new DatabaseSync(dbPath)
    let pending = false
    try {
      pending = hasPendingMigrations(probe)
    } finally {
      probe.close()
    }
    if (pending) {
      const backupDir = path.resolve(path.dirname(dbPath), 'backups')
      fs.mkdirSync(backupDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const backupPath = path.join(backupDir, `cms-pre-migration-${stamp}.sqlite`)
      const backupConn = new DatabaseSync(dbPath)
      try {
        backupConn.exec('PRAGMA wal_checkpoint(PASSIVE);')
        backupConn.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}';`)
      } finally {
        backupConn.close()
      }
      console.log(`[CMS Migration] Created pre-migration backup: ${backupPath}`)
    }
  }

  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec('PRAGMA busy_timeout = 5000;')

  const applied = runMigrations(db)
  if (applied.length > 0) {
    console.log(`[CMS Migration] Applied migrations: ${applied.join(', ')}`)
  }
  await seedDatabase(db)

  return { db, dbPath, uploadsDir, resumesDir }
}
