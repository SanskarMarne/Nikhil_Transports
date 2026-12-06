/**
 * Domain error types for clear validation and storage feedback without leaking internals.
 */
export class AppError extends Error {
  constructor(message, code = 'APP_ERROR', details = null) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, 'VALIDATION_ERROR', details);
  }
}

export class ConflictError extends AppError {
  constructor(message, details = null) {
    super(message, 'CONFLICT_ERROR', details);
  }
}

export class NotFoundError extends AppError {
  constructor(message, details = null) {
    super(message, 'NOT_FOUND_ERROR', details);
  }
}

export class DatabaseError extends AppError {
  constructor(message, details = null) {
    super(message, 'DATABASE_ERROR', details);
  }
}

export function getUserFriendlyErrorMessage(error) {
  if (error instanceof AppError) {
    return error.message;
  }
  if (error?.name === 'QuotaExceededError') {
    return 'Device browser storage quota is full. Please download and verify a backup before freeing space.';
  }
  if (error?.name === 'ConstraintError') {
    return 'A record with this unique identifier already exists.';
  }
  return error?.message || 'An unexpected error occurred.';
}
