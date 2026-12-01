import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError, type FieldError } from '../lib/errors';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

function parse(schema: ZodType, value: unknown, errors: FieldError[]): unknown {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    errors.push({ path: issue.path.join('.'), message: issue.message });
  }
  return undefined;
}

/** Validates and replaces request parts. Throws 400 VALIDATION_FAILED listing every field error. */
export function validate(schemas: Schemas): RequestHandler {
  return (req, _res, next) => {
    const errors: FieldError[] = [];
    const body = schemas.body ? parse(schemas.body, req.body, errors) : undefined;
    const query = schemas.query ? parse(schemas.query, req.query, errors) : undefined;
    const params = schemas.params ? parse(schemas.params, req.params, errors) : undefined;
    if (errors.length > 0) {
      throw new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', errors);
    }
    if (schemas.body) req.body = body;
    if (schemas.query) req.validatedQuery = query;
    if (schemas.params) req.params = params as typeof req.params;
    next();
  };
}
