export class AppError extends Error {
  public readonly statusCode: number
  public readonly code: string
  public readonly details?: unknown

  constructor(statusCode: number, message: string, code = 'APP_ERROR', details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

export function badRequest(message: string, code = 'BAD_REQUEST', details?: unknown): AppError {
  return new AppError(400, message, code, details)
}

export function unauthorized(message = 'Authentication required.', code = 'UNAUTHORIZED'): AppError {
  return new AppError(401, message, code)
}

export function forbidden(message = 'Forbidden.', code = 'FORBIDDEN'): AppError {
  return new AppError(403, message, code)
}

export function notFound(message = 'Resource not found.', code = 'NOT_FOUND'): AppError {
  return new AppError(404, message, code)
}

export function conflict(message: string, code = 'CONFLICT'): AppError {
  return new AppError(409, message, code)
}
