/**
 * The app's own errors. Messages are constants written in code and never contain request input,
 * so they are safe to return to the client and to log (rule 13 exception, DECISIONS.md).
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(readonly fields: readonly string[]) {
    super('VALIDATION_FAILED', 'Invalid request', 400);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = 'Authentication required') {
    super('UNAUTHENTICATED', message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden', code = 'FORBIDDEN') {
    super(code, message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super('NOT_FOUND', message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(code, message, 409);
  }
}

export class ProviderUnavailableError extends AppError {
  constructor(options?: { cause?: unknown }) {
    super('PROVIDER_UNAVAILABLE', 'The payment provider is unavailable, try again', 502, options);
  }
}
