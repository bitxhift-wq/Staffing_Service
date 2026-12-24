import type { NextFunction, Request, Response } from 'express'
import { forbidden, unauthorized } from '../utils/errors.js'

export function hasPermission(admin: Express.Request['admin'], permission: string): boolean {
  if (!admin) return false
  return admin.roles.includes('super_admin') || admin.permissions.includes(permission)
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.admin) {
      next(unauthorized('Authentication required.'))
      return
    }
    if (!hasPermission(req.admin, permission)) {
      next(forbidden(`Forbidden: missing permission "${permission}".`, 'FORBIDDEN'))
      return
    }
    next()
  }
}
