import type { RequestHandler } from 'express';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Calls notify after every write that did not fail on our side: it may have left work for a
 * background loop. It listens for close, not finish, so a client that hung up early still counts.
 */
export function onWriteMiddleware(notify: () => void): RequestHandler {
  return (req, res, next) => {
    if (WRITES.has(req.method)) {
      res.once('close', () => {
        if (res.statusCode < 500) notify();
      });
    }
    next();
  };
}
