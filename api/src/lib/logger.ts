import type { IncomingMessage } from 'node:http';
import { pino, stdSerializers, type Logger } from 'pino';
import type { Env } from '../config/env';

export type { Logger };

export function createLogger(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>): Logger {
  return pino({
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.currentPassword',
        '*.newPassword',
        '*.refreshToken',
        '*.accessToken',
      ],
      censor: '[redacted]',
    },
  });
}

const TOKEN_PATH = /(\/password-tokens\/)[^/?#]+/gi;

/** Masks credentials carried in a URL path so they never reach the request log. */
export function redactUrl(url: string): string {
  return url.replace(TOKEN_PATH, '$1[REDACTED]');
}

/** Same as pino's default request serializer, with the URL redacted. */
export function serializeRequest(req: IncomingMessage): Record<string, unknown> {
  const serialized = stdSerializers.req(req);
  return { ...serialized, url: redactUrl(serialized.url) };
}
