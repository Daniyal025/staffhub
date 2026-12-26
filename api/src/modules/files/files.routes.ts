import { basename, extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { create as contentDisposition } from 'content-disposition';
import { Router } from 'express';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { verifyFileSignature } from '../../lib/file-links';
import { isValidStorageKey, type FileStorage } from '../../lib/storage';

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
  /** Signs the links (FILES_SIGNING_SECRET). */
  secret: string;
  storage: FileStorage;
}

/** Serves stored files to holders of a valid signed link. */
export function createFilesRouter({ clock, secret, storage }: Deps): Router {
  const router = Router();

  router.get('/*key', async (req, res) => {
    const segments = (req.params as { key?: string[] }).key ?? [];
    const key = segments.join('/');
    const { exp, sig } = req.query;
    const name = typeof req.query.name === 'string' && req.query.name ? req.query.name : undefined;
    const expiry = typeof exp === 'string' ? Number(exp) : NaN;
    if (
      !isValidStorageKey(key) ||
      typeof sig !== 'string' ||
      !verifyFileSignature(key, expiry, sig, { secret, now: clock.now(), name })
    ) {
      throw new AppError(403, 'FORBIDDEN', 'File link is invalid or has expired');
    }
    const file = await storage.open(key);
    if (!file) throw new AppError(404, 'NOT_FOUND', 'File not found');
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
    res.setHeader('Content-Length', file.size);
    // Once bytes have gone out there is no answer left to change: pipeline closes the connection, so
    // the browser sees a failed download instead of a short file.
    await pipeline(file.body, res).catch((err: unknown) => {
      req.log.warn({ err }, 'File transfer ended early');
    });
  });

  return router;
}
