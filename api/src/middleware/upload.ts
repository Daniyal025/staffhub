import type { RequestHandler } from 'express';
import multer from 'multer';
import { AppError } from '../lib/errors';

/** The largest image upload (avatars and post covers); demo workspaces allow less. */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/**
 * Accepts one multipart image in the given field, held in memory (req.file).
 * Too large becomes 413 FILE_TOO_LARGE; every other upload problem is a 400, never a 500.
 */
export function createImageUpload(field: string): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    // The endpoint takes one file and no text fields, so keep everything else tiny.
    limits: {
      fileSize: MAX_AVATAR_BYTES,
      files: 1,
      fields: 0,
      fieldSize: 1024,
      parts: 2,
      headerPairs: 20,
    },
  }).single(field);

  return (req, res, next) => {
    upload(req, res, (error: unknown) => {
      if (!error) {
        next();
      } else if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(413, 'FILE_TOO_LARGE', 'The image must be 2 MB or smaller'));
      } else if (error instanceof AppError) {
        next(error);
      } else {
        next(
          new AppError(400, 'VALIDATION_FAILED', `Send one image in the "${field}" field`, [
            { path: field, message: `Send one image file in the "${field}" form field` },
          ]),
        );
      }
    });
  };
}

/** One image in the `avatar` field. */
export function createAvatarUpload(): RequestHandler {
  return createImageUpload('avatar');
}
