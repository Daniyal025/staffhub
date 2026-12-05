import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Env } from '../config/env';
import { AppError } from '../lib/errors';

type LimitEnv = Pick<Env, 'LOGIN_RATE_LIMIT_PER_MINUTE' | 'LOGIN_IP_RATE_LIMIT_PER_MINUTE'>;

function field(body: unknown, name: 'email' | 'workspace'): string {
  if (typeof body !== 'object' || body === null) return '';
  const value = (body as Record<string, unknown>)[name];
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

const attemptKey = (body: unknown): string =>
  `email:${field(body, 'workspace')}:${field(body, 'email')}`;

function limiter(limit: number, key: (req: Request) => string): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many attempts; wait a minute and try again'));
    },
  });
}

/** The per-IP login limit on its own, for public routes that carry no email to key on. */
export function createLoginIpRateLimiter(env: LimitEnv): RequestHandler {
  return limiter(env.LOGIN_IP_RATE_LIMIT_PER_MINUTE, (req) => `ip:${ipKeyGenerator(req.ip ?? '')}`);
}

/**
 * Two independent login limits:
 * - per client IP across all emails, which stops one machine spraying passwords at many accounts;
 * - per workspace and email across all IPs, which stops a distributed attack on one account and still works
 *   when many users share one proxy address.
 */
export function createLoginRateLimiters(env: LimitEnv): RequestHandler[] {
  return [
    createLoginIpRateLimiter(env),
    limiter(env.LOGIN_RATE_LIMIT_PER_MINUTE, (req) => attemptKey(req.body)),
  ];
}

/** Limits password re-checks (change-password) per signed-in user. Place after requireAuth. */
export function createUserRateLimiter(env: LimitEnv): RequestHandler {
  return limiter(env.LOGIN_RATE_LIMIT_PER_MINUTE, (req) => `user:${req.auth?.userId ?? ''}`);
}
