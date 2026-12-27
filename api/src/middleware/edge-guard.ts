import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors';

/** Proves a request came through the edge proxy. */
export const EDGE_SECRET_HEADER = 'x-edge-secret';
/** The client address as the edge proxy saw it. */
export const EDGE_CLIENT_IP_HEADER = 'x-edge-client-ip';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Refuses requests that did not come through the edge proxy, and takes the client address from it.
 * X-Forwarded-For is never used: anyone who found the API's own host could make one up and slip past
 * the limits on sign-in and sign-up.
 */
export function createEdgeGuard(secret: string): RequestHandler {
  const expected = digest(secret);
  return (req, _res, next) => {
    const given = req.get(EDGE_SECRET_HEADER) ?? '';
    if (!timingSafeEqual(digest(given), expected)) {
      next(new AppError(403, 'FORBIDDEN', 'Requests must come through the web address'));
      return;
    }
    const client = req.get(EDGE_CLIENT_IP_HEADER) ?? '';
    const ip = isIP(client) ? client : req.socket.remoteAddress;
    Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true });
    Reflect.deleteProperty(req.headers, EDGE_SECRET_HEADER);
    Reflect.deleteProperty(req.headers, EDGE_CLIENT_IP_HEADER);
    next();
  };
}
