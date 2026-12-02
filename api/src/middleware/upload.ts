import type { RequestHandler } from 'express';
import multer from 'multer';
import { AppError } from '../lib/errors';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/**
 * Accepts one multipart file in the `avatar` field, held in memory (req.file).
 * Too large becomes 413 FILE_TOO_LARGE; every other upload problem is a 400, never a 500.
 */
export function createAvatarUpload(): RequestHandler {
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
  }).single('avatar');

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
          new AppError(400, 'VALIDATION_FAILED', 'Send one image in the "avatar" field', [
            { path: 'avatar', message: 'Send one image file in the "avatar" form field' },
          ]),
        );
      }
    });
  };
}
