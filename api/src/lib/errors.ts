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
  | 'WORKSPACE_NOT_FOUND'
  | 'WORKSPACE_SUSPENDED'
  | 'REFRESH_INVALID'
  | 'REFRESH_EXPIRED'
  | 'REFRESH_REUSED'
  | 'REFRESH_RACE'
  | 'RATE_LIMITED'
  | 'PASSWORD_INCORRECT'
  | 'USER_LIMIT_REACHED'
  | 'INVITE_LIMIT_REACHED'
  | 'BOT_CHECK_FAILED'
  | 'WORKSPACE_TAKEN'
  | 'WORKSPACE_RESERVED'
  | 'SIGNUP_PENDING'
  | 'VERIFICATION_TOKEN_INVALID'
  | 'SANDBOX_CAPACITY'
  | 'NOT_A_SANDBOX'
  | 'WORKSPACE_EXPIRED'
  | 'EMAIL_TAKEN'
  | 'DEPARTMENT_EXISTS'
  | 'DEPARTMENT_NOT_EMPTY'
  | 'DEPARTMENT_HAS_POSTS'
  | 'POST_INVALID_TRANSITION'
  | 'ACK_NOT_REQUIRED'
  | 'LAST_ADMIN'
  | 'OWNER_PROTECTED'
  | 'TRANSFER_TARGET_INVALID'
  | 'CANNOT_MODIFY_SELF'
  | 'MANAGER_CYCLE'
  | 'PASSWORD_TOKEN_INVALID'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'WORKSPACE_PENDING_DELETION'
  | 'WORKSPACE_NOT_PENDING_DELETION'
  | 'CONFIRMATION_MISMATCH'
  | 'SANDBOX_NOT_DELETABLE'
  | 'OWNER_MUST_TRANSFER'
  | 'USER_DELETED'
  | 'WORKSPACE_STATE_CONFLICT'
  | 'LEAVE_TYPE_EXISTS'
  | 'LEAVE_TYPE_IN_USE'
  | 'HOLIDAY_EXISTS'
  | 'LEAVE_OVERLAP'
  | 'LEAVE_INSUFFICIENT_BALANCE'
  | 'LEAVE_INVALID_TRANSITION'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'TICKET_CATEGORY_EXISTS'
  | 'TICKET_CATEGORY_IN_USE'
  | 'TICKET_INVALID_TRANSITION'
  | 'TICKET_CLOSED'
  | 'TICKET_ALREADY_RATED'
  | 'TICKET_ATTACHMENT_LIMIT'
  | 'FOLDER_EXISTS'
  | 'FOLDER_NOT_EMPTY'
  | 'DEPARTMENT_HAS_DOCUMENTS';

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
