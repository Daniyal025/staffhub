import { z } from 'zod';
import { isLocalHost } from '../lib/local-host';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

/** A setting left empty in a .env file counts as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const S3_SETTINGS = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

const REQUIRED_IN_PRODUCTION = [
  'PRODUCT_NAME',
  'EDGE_PROXY_SECRET',
  'TURNSTILE_SECRET_KEY',
  'PUBLIC_API_URL',
  'MAIL_SMTP_URL',
] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    /** What the product is called in mail and in authenticator apps. */
    PRODUCT_NAME: z.string().trim().min(1).optional(),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** staffhub_platform: the mail dispatcher and other work across organisations. */
    PLATFORM_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    /** Signs operator tokens. Unset turns the operator routes off. */
    OPERATOR_JWT_SECRET: optional(z.string().min(32, 'must be at least 32 characters')),
    OPERATOR_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0),
      ),
    COOKIE_SECURE: booleanString.optional(),
    /** Per email (login) and per user (change-password), across all IPs. */
    LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    /** Per client IP, across all emails (stops password spraying). */
    LOGIN_IP_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
    /**
     * Shared with the edge proxy. When set, requests without it are refused, and the client address
     * comes from the proxy instead of X-Forwarded-For.
     */
    EDGE_PROXY_SECRET: optional(z.string().min(32, 'must be at least 32 characters')),
    /** Reverse proxies in front of the API whose X-Forwarded-For is trusted. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** Base URL of the web portal, used in emailed links. */
    APP_WEB_URL: z.url().default('http://localhost:5173'),
    MAIL_FROM: z.string().min(1).default('StaffHub <no-reply@staffhub.test>'),
    /** The mail server, with its login. Unset, mail is written to the log instead. */
    MAIL_SMTP_URL: optional(z.url({ protocol: /^smtps?$/ })),
    /** Header in which the mail provider looks for an id, to drop a message it already has. */
    MAIL_IDEMPOTENCY_HEADER: optional(z.string().regex(/^[A-Za-z0-9-]+$/, 'must be a header name')),
    /** The soonest gap between two mail passes. A write asks for one; an idle API makes none. */
    MAIL_DISPATCH_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
    /** How long one send may take before it counts as a failed attempt. */
    MAIL_SEND_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    /** Mail sent per workspace per UTC day; the rest waits for the next day. */
    MAIL_DAILY_CAP_PER_WORKSPACE: z.coerce.number().int().positive().default(200),
    /** Mail sent in total per UTC day, workspace lists included. */
    MAIL_DAILY_CAP_GLOBAL: z.coerce.number().int().positive().default(300),
    /** The last sends of the day's total, kept for sign-in mail: invitations stop short of them. */
    MAIL_DAILY_RESERVE: z.coerce.number().int().min(0).default(0),
    /** The same within each workspace's cap, so inviting many people never blocks a password reset. */
    MAIL_DAILY_RESERVE_PER_WORKSPACE: z.coerce.number().int().min(0).default(0),
    /** Log mail text with its links intact (development only; links carry live tokens). */
    MAIL_LOG_FULL_TEXT: booleanString.default(false),
    /** Public base URL of this API, used in signed file links. */
    PUBLIC_API_URL: z.url().optional(),
    /** Where uploaded files live: a local directory, or an S3-compatible bucket. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    S3_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
    S3_REGION: z.string().min(1).default('auto'),
    S3_BUCKET: optional(z.string()),
    S3_ACCESS_KEY_ID: optional(z.string()),
    S3_SECRET_ACCESS_KEY: optional(z.string()),
    /** Directory for uploads when STORAGE_DRIVER is local. */
    UPLOADS_DIR: z.string().min(1).default('./uploads'),
    /** Signs short-lived file URLs. */
    FILES_SIGNING_SECRET: z.string().min(32, 'must be at least 32 characters'),
    /** Invitations one workspace may send per UTC day. */
    INVITES_PER_WORKSPACE_PER_DAY: z.coerce.number().int().positive().default(100),
    /** Sign-ups accepted per client IP in 24 hours. */
    SIGNUP_IP_LIMIT_PER_DAY: z.coerce.number().int().positive().default(3),
    /** Verification mails a pending workspace may get, the first included; later resends do nothing. */
    SIGNUP_VERIFY_MAILS_MAX: z.coerce.number().int().positive().default(5),
    /** Demo sandboxes created per client IP in one hour. */
    SANDBOX_IP_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(3),
    /** Sandboxes that may be live (not yet expired) at once; past it, demo requests answer 503. */
    SANDBOX_MAX_LIVE: z.coerce.number().int().positive().default(200),
    /** How long a sandbox lives, in hours. */
    SANDBOX_TTL_HOURS: z.coerce.number().int().positive().default(24),
    /** Run the clean-up jobs (expired sandboxes, unverified, deleted and idle workspaces, old mail). */
    LIFECYCLE_JOBS_ENABLED: booleanString.default(true),
    /** How often the clean-up jobs run. */
    LIFECYCLE_JOB_INTERVAL_MS: z.coerce.number().int().min(60_000).default(3_600_000),
    /** The longest the background loops go without looking at the database. */
    BACKGROUND_IDLE_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(60_000)
      .max(86_400_000)
      .default(3_600_000),
    /** The soonest gap between two passes over the scheduled announcements. */
    SCHEDULED_POSTS_INTERVAL_MS: z.coerce.number().int().min(10_000).default(60_000),
    /** Cloudflare Turnstile secret for the sign-up and sandbox bot check. */
    TURNSTILE_SECRET_KEY: optional(z.string()),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER !== 's3') return;
    for (const name of S3_SETTINGS) {
      if (env[name]) continue;
      ctx.addIssue({
        code: 'custom',
        path: [name],
        message: 'is required when STORAGE_DRIVER is s3',
      });
    }
  })
  .refine((env) => env.MAIL_DAILY_RESERVE < env.MAIL_DAILY_CAP_GLOBAL, {
    path: ['MAIL_DAILY_RESERVE'],
    error: 'must be below MAIL_DAILY_CAP_GLOBAL',
  })
  .refine((env) => env.MAIL_DAILY_RESERVE_PER_WORKSPACE < env.MAIL_DAILY_CAP_PER_WORKSPACE, {
    path: ['MAIL_DAILY_RESERVE_PER_WORKSPACE'],
    error: 'must be below MAIL_DAILY_CAP_PER_WORKSPACE',
  })
  .refine((env) => env.OPERATOR_JWT_SECRET !== env.JWT_ACCESS_SECRET, {
    path: ['OPERATOR_JWT_SECRET'],
    error: 'must differ from JWT_ACCESS_SECRET',
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const refuse = (name: keyof typeof env, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [name], message });
    };
    for (const name of REQUIRED_IN_PRODUCTION) {
      if (env[name] === undefined) refuse(name, 'is required in production');
    }
    if (/\.test>?\s*$/.test(env.MAIL_FROM)) {
      refuse('MAIL_FROM', 'must be a real address in production');
    }
    if (env.STORAGE_DRIVER === 'local') {
      refuse('STORAGE_DRIVER', 'must be s3 in production: local files are lost on every deploy');
    }
    if (env.MAIL_LOG_FULL_TEXT) {
      refuse(
        'MAIL_LOG_FULL_TEXT',
        'must not be true in production: logged mail would expose live sign-in links',
      );
    }
    if (env.COOKIE_SECURE === false) refuse('COOKIE_SECURE', 'must not be false in production');
    for (const name of ['DATABASE_URL', 'PLATFORM_DATABASE_URL'] as const) {
      const url = new URL(env[name]);
      if (!isLocalHost(url.hostname) && url.searchParams.get('sslmode') !== 'verify-full') {
        refuse(name, 'must have sslmode=verify-full in production');
      }
    }
    const web = new URL(env.APP_WEB_URL);
    if (web.protocol !== 'https:' && !isLocalHost(web.hostname)) {
      refuse('APP_WEB_URL', 'must be https in production');
    }
    if (env.PUBLIC_API_URL !== undefined && new URL(env.PUBLIC_API_URL).origin !== web.origin) {
      refuse('PUBLIC_API_URL', 'must have the same origin as APP_WEB_URL in production');
    }
  })
  .transform((env) => ({
    ...env,
    PRODUCT_NAME: env.PRODUCT_NAME ?? 'StaffHub',
    PUBLIC_API_URL: env.PUBLIC_API_URL ?? 'http://localhost:4000',
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    TRUST_PROXY_HOPS: env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === 'production' ? 1 : 0),
  }));

/** Validated runtime configuration. */
export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates configuration from environment variables.
 * Throws one error naming every invalid key, so a bad deploy fails fast and clearly.
 */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
}
