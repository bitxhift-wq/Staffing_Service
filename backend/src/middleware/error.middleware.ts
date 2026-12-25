import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import multer from 'multer'
import { env } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import { logger } from '../utils/logger.js'

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: 'API endpoint not found.',
    code: 'NOT_FOUND'
  })
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {})
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed.',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    })
    return
  }

  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400
    res.status(status).json({
      error: err.code === 'LIMIT_FILE_SIZE' ? 'Uploaded file exceeds maximum allowed size.' : err.message,
      code: err.code
    })
    return
  }

  const e = err as Error & { statusCode?: number; code?: string }
  if (e.code === 'CORS_FORBIDDEN') {
    res.status(403).json({
      error: 'Origin not allowed by CORS policy.',
      code: 'CORS_FORBIDDEN'
    })
    return
  }

  // Handle PostgreSQL unique violation cleanly
  if (e.code === '23505') {
    res.status(409).json({
      error: 'A record with that unique value already exists.',
      code: 'DUPLICATE_RECORD'
    })
    return
  }

  // Handle PostgreSQL invalid_text_representation (22P02)
  if (e.code === '22P02') {
    const msg = e.message || String(err)
    if (/uuid/i.test(msg)) {
      res.status(400).json({
        error: 'Invalid identifier format.',
        code: 'INVALID_ID'
      })
      return
    }
    if (/type integer/i.test(msg)) {
      logger.error('Database column expects integer — decimal migration may be pending', {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        pgCode: e.code,
        error: msg
      })
      res.status(503).json({
        error: 'Database schema does not yet accept decimal values for this field. Please apply pending migrations.',
        code: 'SCHEMA_MIGRATION_REQUIRED'
      })
      return
    }
    logger.warn('PostgreSQL invalid text representation', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      pgCode: e.code,
      error: msg
    })
    res.status(400).json({
      error: 'Invalid numeric or field value format.',
      code: 'INVALID_INPUT'
    })
    return
  }

  // Handle pending database migrations (missing table/column) without leaking SQL details
  if (e.code === '42P01' || e.code === '42703') {
    logger.error('Database schema mismatch — migration may be pending', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      pgCode: e.code,
      error: e?.message || String(err)
    })
    res.status(503).json({
      error: 'Database schema is out of date. Please apply pending migrations.',
      code: 'SCHEMA_MIGRATION_REQUIRED'
    })
    return
  }

  logger.error('Unhandled request error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    error: e?.message || String(err)
  })

  res.status(500).json({
    error: env.isProduction ? 'Internal server error.' : e?.message || 'Internal server error.',
    code: 'INTERNAL_ERROR'
  })
}
