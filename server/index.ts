import http from 'node:http'
import { initDatabase } from './db.ts'
import { createCmsHandler } from './app.ts'

async function main() {
  const port = Number(process.env.PORT || process.env.CMS_PORT || 4000)
  const host = process.env.HOST || '127.0.0.1'

  const ctx = await initDatabase()
  const handler = createCmsHandler(ctx, {
    serveStatic: process.env.CMS_SERVE_STATIC !== 'false'
  })

  const server = http.createServer((req, res) => {
    void handler(req, res)
  })

  server.listen(port, host, () => {
    console.log(`[SMRIKAAM CMS] Server listening at http://${host}:${port}`)
    console.log(`[SMRIKAAM CMS] SQLite DB: ${ctx.dbPath}`)
  })

  let shuttingDown = false
  const shutdown = (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[SMRIKAAM CMS] Received ${signal}, shutting down gracefully...`)
    server.close(() => {
      try {
        ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
        ctx.db.close()
      } catch {
        // ignore close errors
      }
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((err) => {
  console.error('[SMRIKAAM CMS] Fatal startup error:', err)
  process.exit(1)
})
