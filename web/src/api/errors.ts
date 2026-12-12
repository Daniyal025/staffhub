export interface FieldError {
  path: string;
  message: string;
}

export interface ApiErrorInit {
  status: number;
  code: string;
  detail?: string;
  errors?: FieldError[];
  requestId?: string;
}

/** A failed API call: the problem the API sent, or status 0 and code NETWORK when it was unreachable. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly errors: FieldError[];
  readonly requestId?: string;

  constructor(init: ApiErrorInit) {
    super(init.detail ?? init.code);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail;
    this.errors = init.errors ?? [];
    this.requestId = init.requestId;
  }

  /** Builds an ApiError from whatever body a failed response carried. */
  static from(body: unknown, status: number): ApiError {
    if (typeof body === 'object' && body !== null && 'code' in body) {
      const p = body as Partial<ApiErrorInit>;
      return new ApiError({
        status,
        code: typeof p.code === 'string' ? p.code : 'UNKNOWN',
        detail: typeof p.detail === 'string' ? p.detail : undefined,
        errors: Array.isArray(p.errors) ? p.errors : undefined,
        requestId: typeof p.requestId === 'string' ? p.requestId : undefined,
      });
    }
    return new ApiError({ status, code: status >= 500 ? 'INTERNAL' : 'UNKNOWN' });
  }

  /** The message for one field, when the API rejected that field. */
  fieldError(path: string): string | undefined {
    return this.errors.find((e) => e.path === path)?.message;
  }
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError;
