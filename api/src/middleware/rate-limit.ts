import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Env } from '../config/env';
import { AppError } from '../lib/errors';

function emailFrom(body: unknown): string {
  if (typeof body !== 'object' || body === null) return '';
  const email = (body as { email?: unknown }).email;
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** Limits login attempts per client IP and email, to slow down password guessing. */
export function createLoginRateLimiter(
  env: Pick<Env, 'LOGIN_RATE_LIMIT_PER_MINUTE'>,
): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: env.LOGIN_RATE_LIMIT_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}:${emailFrom(req.body)}`,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many sign-in attempts; wait a minute'));
    },
  });
}
