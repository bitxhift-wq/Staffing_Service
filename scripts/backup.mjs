import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const rootDir = process.cwd()
const dbPath = process.env.CMS_DB_PATH || path.resolve(rootDir, 'data', 'cms.sqlite')
const backupDir = path.resolve(path.dirname(dbPath), 'backups')

if (!fs.existsSync(dbPath)) {
  console.error(`[Backup] Database not found at ${dbPath}`)
  process.exit(1)
}

fs.mkdirSync(backupDir, { recursive: true })
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const outFile = path.join(backupDir, `cms-manual-${stamp}.sqlite`)

const db = new DatabaseSync(dbPath)
try {
  db.exec('PRAGMA wal_checkpoint(PASSIVE);')
  db.exec(`VACUUM INTO '${outFile.replace(/'/g, "''")}';`)
} finally {
  db.close()
}

const stats = fs.statSync(outFile)
console.log(`[Backup] Created consistent SQLite backup: ${outFile} (${(stats.size / 1024).toFixed(1)} KB)`)
