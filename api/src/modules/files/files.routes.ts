import { basename, extname, resolve } from 'node:path';
import { create as contentDisposition } from 'content-disposition';
import { Router } from 'express';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { verifyFileSignature } from '../../lib/local-storage';
import { isValidStorageKey } from '../../lib/storage';

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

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
    const { exp, sig } = req.query;
    const name = typeof req.query.name === 'string' && req.query.name ? req.query.name : undefined;
    const expiry = typeof exp === 'string' ? Number(exp) : NaN;
    if (
      !isValidStorageKey(key) ||
      typeof sig !== 'string' ||
      !verifyFileSignature(key, expiry, sig, { secret: files.secret, now: clock.now(), name })
    ) {
      throw new AppError(403, 'FORBIDDEN', 'File link is invalid or has expired');
    }
    const extension = extname(key).toLowerCase();
    res.type(CONTENT_TYPES[extension] ?? 'application/octet-stream');
    // Anything but an image always downloads, so a document can never render in the API's origin.
    if (!IMAGE_EXTENSIONS.has(extension)) {
      res.setHeader('Content-Disposition', contentDisposition(name ?? basename(key)));
    } else if (name) {
      res.setHeader('Content-Disposition', contentDisposition(name));
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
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
