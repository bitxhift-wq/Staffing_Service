import { Router } from 'express'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { loginRateLimiter } from '../../middleware/rate-limit.middleware.js'
import { handleLogin, handleLogout, handleMe, handleSetupStatus } from './auth.controller.js'

export const authRouter = Router()

authRouter.get('/setup-status', handleSetupStatus)
authRouter.post('/login', loginRateLimiter, handleLogin)
authRouter.post('/logout', requireAuth, requireCsrf, handleLogout)
authRouter.get('/me', requireAuth, handleMe)
