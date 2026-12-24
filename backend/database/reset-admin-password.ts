import readline from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, withTransaction } from '../src/config/database.js'
import { hashPassword } from '../src/utils/crypto.js'
import { logger } from '../src/utils/logger.js'

function promptVisible(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    })
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive TTY is required for hidden password input.'))
      return
    }
    const stdin = process.stdin
    const stdout = process.stdout
    stdout.write(question)

    const wasRaw = stdin.isRaw
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    let input = ''
    const cleanup = () => {
      stdin.removeListener('data', onData)
      stdin.setRawMode(Boolean(wasRaw))
      stdin.pause()
      stdout.write('\n')
    }

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup()
          resolve(input)
          return
        }
        // Ctrl+C
        if (ch === '\u0003') {
          cleanup()
          reject(new Error('Password reset cancelled by user.'))
          return
        }
        // Backspace / Delete
        if (ch === '\u007f' || ch === '\b') {
          if (input.length > 0) input = input.slice(0, -1)
          continue
        }
        input += ch
      }
    }

    stdin.on('data', onData)
  })
}

export async function resetAdminPassword(emailInput: string, newPassword: string): Promise<{
  userId: string
  email: string
  revokedSessions: number
}> {
  const email = emailInput.trim().toLowerCase()
  if (!email) {
    throw new Error('Admin email is required.')
  }
  if (newPassword.length < 12) {
    throw new Error('New password must be at least 12 characters long.')
  }

  const passwordHash = await hashPassword(newPassword)

  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string; email: string }>(
      'SELECT id, email FROM admin_users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    )
    if (existing.rows.length === 0) {
      throw new Error(`No admin account found for email "${email}". No changes were made.`)
    }

    const user = existing.rows[0]

    // Update ONLY password_hash — preserves id, email, full_name, is_active, roles, and permissions
    await client.query(
      'UPDATE admin_users SET password_hash = $1 WHERE id = $2',
      [passwordHash, user.id]
    )

    // Revoke all active sessions for this user
    const revoked = await client.query(
      'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id',
      [user.id]
    )

    // Audit log without any password or hash data
    await client.query(
      `
      INSERT INTO audit_logs (actor_id, actor_email, action, resource_type, resource_id, details)
      VALUES ($1, $2, 'admin.password_reset_cli', 'admin_user', $3, $4::jsonb)
      `,
      [
        user.id,
        user.email,
        user.id,
        JSON.stringify({ source: 'cli', revokedSessions: revoked.rows.length })
      ]
    )

    return {
      userId: user.id,
      email: user.email,
      revokedSessions: revoked.rows.length
    }
  })
}

async function runCli(): Promise<void> {
  // Reject passwords passed as CLI arguments
  if (process.argv.slice(2).length > 0) {
    throw new Error('Do not pass email or password as command-line arguments. Run interactively with no arguments.')
  }

  const email = await promptVisible('Admin email to reset: ')
  if (!email) {
    throw new Error('Admin email cannot be empty.')
  }

  const password = await promptHidden('New password (min 12 chars, hidden): ')
  if (password.length < 12) {
    throw new Error('New password must be at least 12 characters long.')
  }

  const confirm = await promptHidden('Confirm new password (hidden): ')
  if (password !== confirm) {
    throw new Error('Passwords do not match. No changes were made.')
  }

  const result = await resetAdminPassword(email, password)
  logger.info('Admin password reset completed', {
    email: result.email,
    revokedSessions: result.revokedSessions
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
    .catch((err) => {
      logger.error('Admin password reset failed', { error: (err as Error).message })
      process.exitCode = 1
    })
    .finally(async () => {
      await closePool()
    })
}
