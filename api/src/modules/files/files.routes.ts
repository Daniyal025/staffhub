import { resolve } from 'node:path';
import { Router } from 'express';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { verifyFileSignature } from '../../lib/local-storage';
import { isValidStorageKey } from '../../lib/storage';

interface Deps {
  clock: Clock;
  files: { dir: string; secret: string };
}

/** Serves locally stored files to holders of a valid signed link. */
export function createFilesRouter({ clock, files }: Deps): Router {
  const router = Router();
  const root = resolve(files.dir);

  router.get('/*key', (req, res, next) => {
    const segments = (req.params as { key?: string[] }).key ?? [];
    const key = segments.join('/');
    const { exp, sig, name } = req.query;
    const expiry = typeof exp === 'string' ? Number(exp) : NaN;
    if (
      !isValidStorageKey(key) ||
      typeof sig !== 'string' ||
      !verifyFileSignature(key, expiry, sig, { secret: files.secret, now: clock.now() })
    ) {
      throw new AppError(403, 'FORBIDDEN', 'File link is invalid or has expired');
    }
    if (typeof name === 'string' && name.length > 0) res.attachment(name.slice(0, 200));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(key, { root, dotfiles: 'deny', cacheControl: false }, (err) => {
      if (!err) return;
      const code = (err as NodeJS.ErrnoException).code;
      const status = (err as { status?: number }).status;
      next(
        code === 'ENOENT' || code === 'ENOTDIR' || status === 404
          ? new AppError(404, 'NOT_FOUND', 'File not found')
          : err,
      );
    });
  });

  return router;
}
