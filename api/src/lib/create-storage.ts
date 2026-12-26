import type { Env } from '../config/env';
import { createFileLinkSigner } from './file-links';
import { createLocalStorage } from './local-storage';
import { createS3Client, createS3Storage } from './s3-storage';
import type { FileStorage } from './storage';

/** The file store STORAGE_DRIVER names. Its links are the same whichever it is. */
export function createStorage(env: Env): FileStorage {
  const links = { secret: env.FILES_SIGNING_SECRET, publicBaseUrl: env.PUBLIC_API_URL };
  if (env.STORAGE_DRIVER === 'local') {
    return createLocalStorage({ dir: env.UPLOADS_DIR, ...links });
  }
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    // loadEnv has already refused this; it only tells the compiler so.
    throw new Error('STORAGE_DRIVER=s3 needs its S3_ settings');
  }
  return createS3Storage({
    client: createS3Client({
      endpoint: S3_ENDPOINT,
      region: env.S3_REGION,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    }),
    bucket: S3_BUCKET,
    signedUrl: createFileLinkSigner(links),
  });
}
