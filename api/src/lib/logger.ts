import type { IncomingMessage } from 'node:http';
import { pino, stdSerializers, type DestinationStream, type Logger } from 'pino';
import type { Env } from '../config/env';
import { EDGE_SECRET_HEADER } from '../middleware/edge-guard';

export type { Logger };

export function createLogger(
  env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>,
  destination?: DestinationStream,
): Logger {
  const options = {
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        // The page a call came from: the address of an emailed link carries its token.
        'req.headers.referer',
        `req.headers["${EDGE_SECRET_HEADER}"]`,
        'res.headers["set-cookie"]',
        '*.password',
        '*.currentPassword',
        '*.newPassword',
        '*.refreshToken',
        '*.accessToken',
      ],
      censor: '[redacted]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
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
