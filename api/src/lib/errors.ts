/** Stable, machine-readable error codes. Clients map these to user-facing messages. */
export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'MALFORMED_JSON'
  | 'PAYLOAD_TOO_LARGE'
  | 'BAD_REQUEST'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INTERNAL'
  | 'INVALID_CREDENTIALS'
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'ACCOUNT_DISABLED'
  | 'REFRESH_INVALID'
  | 'REFRESH_EXPIRED'
  | 'REFRESH_REUSED'
  | 'REFRESH_RACE'
  | 'RATE_LIMITED'
  | 'PASSWORD_INCORRECT'
  | 'DEMO_PROTECTED';

export interface FieldError {
  path: string;
  message: string;
}

/** An expected failure that maps to an HTTP problem response. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail: string | undefined;
  readonly errors: FieldError[] | undefined;

  constructor(status: number, code: ErrorCode, detail?: string, errors?: FieldError[]) {
    super(detail ?? code);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.errors = errors;
  }
}
