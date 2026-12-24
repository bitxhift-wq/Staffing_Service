import { env } from './config/env.js'
import { closePool } from './config/database.js'
import { createApp } from './app.js'
import { logger } from './utils/logger.js'

const app = createApp()

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info('SMRIKAAM WORKFORCE Backend listening', {
    host: env.HOST,
    port: env.PORT,
    env: env.NODE_ENV,
    databaseConfigured: Boolean(env.DATABASE_URL),
    storageDriver: env.STORAGE_DRIVER
  })
})

let shuttingDown = false
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  logger.info('Graceful shutdown initiated', { signal })

  server.close(async () => {
    try {
      await closePool()
      logger.info('PostgreSQL pool closed cleanly')
      process.exit(0)
    } catch (err) {
      logger.error('Error closing PostgreSQL pool', { error: (err as Error).message })
      process.exit(1)
    }
  })

  setTimeout(() => {
    logger.error('Forced shutdown after timeout')
    process.exit(1)
  }, 10_000).unref()
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
