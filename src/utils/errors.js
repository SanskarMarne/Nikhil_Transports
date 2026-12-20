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
  if (error?.name === 'VersionError') {
    return 'Another browser version of Nikhil Transports updated the local database. Please close old tabs and reload.';
  }
  if (error?.name === 'InvalidStateError' || error?.name === 'TransactionInactiveError') {
    return 'Local storage connection was interrupted or closed. Please retry your action or reload the app.';
  }
  if (error?.name === 'UnknownError') {
    return 'Browser local IndexedDB storage is temporarily unavailable. Check available disk space and browser permissions.';
  }
  if (error?.name === 'AbortError') {
    return 'The local database operation was cancelled safely without modifying saved records.';
  }
  return error?.message || 'An unexpected error occurred.';
}
