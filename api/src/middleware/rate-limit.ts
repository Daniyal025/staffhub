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

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function limiter(
  limit: number,
  key: (req: Request) => string,
  windowMs = MINUTE_MS,
  detail = 'Too many attempts; wait a minute and try again',
  options: { skipFailedRequests?: boolean } = {},
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    skipFailedRequests: options.skipFailedRequests ?? false,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', detail));
    },
  });
}

const ipKey = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? '')}`;

/** The per-IP login limit on its own, for public routes that carry no email to key on. */
export function createLoginIpRateLimiter(env: LimitEnv): RequestHandler {
  return limiter(env.LOGIN_IP_RATE_LIMIT_PER_MINUTE, ipKey);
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

/**
 * Workspace sign-ups per client IP in a 24-hour window. Only sign-ups that succeed count, so a
 * person who picks a taken name a few times is not locked out for the day.
 */
export function createSignupIpRateLimiter(
  env: Pick<Env, 'SIGNUP_IP_LIMIT_PER_DAY'>,
): RequestHandler {
  return limiter(
    env.SIGNUP_IP_LIMIT_PER_DAY,
    ipKey,
    DAY_MS,
    'Too many sign-ups from this address; try again tomorrow',
    { skipFailedRequests: true },
  );
}

/** Demo sandboxes per client IP in a one-hour window, counted whatever the outcome. */
export function createSandboxIpRateLimiter(
  env: Pick<Env, 'SANDBOX_IP_LIMIT_PER_HOUR'>,
): RequestHandler {
  return limiter(
    env.SANDBOX_IP_LIMIT_PER_HOUR,
    ipKey,
    HOUR_MS,
    'Too many demo workspaces from this address; try again in an hour',
  );
}

const OPERATOR_LOGIN_LIMIT = 5;
const OPERATOR_LOGIN_WINDOW_MS = 15 * MINUTE_MS;

/**
 * Operator sign-in: 5 attempts per 15 minutes per client IP, and 5 per email across all IPs. Fixed
 * rather than configurable: there are only a handful of operators, and each one guards every workspace.
 */
export function createOperatorLoginRateLimiters(): RequestHandler[] {
  const detail = 'Too many sign-in attempts; wait 15 minutes and try again';
  return [
    limiter(OPERATOR_LOGIN_LIMIT, ipKey, OPERATOR_LOGIN_WINDOW_MS, detail),
    limiter(
      OPERATOR_LOGIN_LIMIT,
      (req) => `operator:${field(req.body, 'email')}`,
      OPERATOR_LOGIN_WINDOW_MS,
      detail,
    ),
  ];
}

/** Abuse reports per client IP: 5 in one hour, counted whatever the outcome. */
export function createAbuseReportIpRateLimiter(): RequestHandler {
  return limiter(5, ipKey, HOUR_MS, 'Too many reports from this address; try again in an hour');
}
