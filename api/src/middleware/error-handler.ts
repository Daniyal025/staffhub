import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { AppError, type ErrorCode, type FieldError } from '../lib/errors';

interface Problem {
  type: 'about:blank';
  title: string;
  status: number;
  code: ErrorCode;
  detail?: string;
  errors?: FieldError[];
  requestId: string;
}

function sendProblem(res: Response, requestId: string, error: AppError): void {
  const body: Problem = {
    type: 'about:blank',
    title: STATUS_CODES[error.status] ?? 'Error',
    status: error.status,
    code: error.code,
    requestId,
  };
  if (error.detail !== undefined) body.detail = error.detail;
  if (error.errors !== undefined) body.errors = error.errors;
  res.status(error.status).type('application/problem+json').json(body);
}

function hasType(error: unknown): error is { type: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { type?: unknown }).type === 'string'
  );
}

function isClientError(error: unknown): error is { status: number; message: string } {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { status?: unknown; expose?: unknown; message?: unknown };
  return (
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status <= 499 &&
    candidate.expose === true &&
    typeof candidate.message === 'string'
  );
}

function toAppError(error: unknown): AppError | undefined {
  if (error instanceof AppError) return error;
  if (hasType(error) && error.type === 'entity.parse.failed') {
    return new AppError(400, 'MALFORMED_JSON', 'The request body is not valid JSON');
  }
  if (hasType(error) && error.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large');
  }
  // The router throws a URIError with status 400 (but not marked expose) when it cannot decode a
  // path parameter such as '%E0%A4%A'. The raw value is not echoed back. A URIError without that
  // status came from our own code and stays a 500.
  if (error instanceof URIError && (error as URIError & { status?: unknown }).status === 400) {
    return new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', [
      { path: 'params', message: 'A path parameter is not valid percent-encoding' },
    ]);
  }
  if (isClientError(error)) {
    return new AppError(
      error.status,
      error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'BAD_REQUEST',
      error.message,
    );
  }
  return undefined;
}

export const notFoundHandler: RequestHandler = (req) => {
  throw new AppError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`);
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (res.headersSent) {
    req.log.error({ err: error }, 'Error after response headers were sent');
    res.end();
    return;
  }
  const requestId = typeof req.id === 'string' ? req.id : '';
  const known = toAppError(error);
  if (known) {
    sendProblem(res, requestId, known);
    return;
  }
  req.log.error({ err: error }, 'Unhandled error');
  sendProblem(res, requestId, new AppError(500, 'INTERNAL', 'Something went wrong'));
};
