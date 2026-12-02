import { AppError } from './errors';

/** Where uploaded files live. The local-disk implementation can be swapped for object storage. */
export interface FileStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** A time-limited URL for reading the file. Must not touch the storage backend. */
  signedUrl(key: string, opts: { ttlSeconds: number; now: Date; downloadName?: string }): string;
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_.-]*$/;

export function isValidStorageKey(key: string): boolean {
  return KEY_PATTERN.test(key) && !key.includes('..') && !key.includes('//');
}

/** Throws 400 BAD_REQUEST unless the key is a safe, relative, lowercase path. */
export function assertValidStorageKey(key: string): void {
  if (!isValidStorageKey(key)) throw new AppError(400, 'BAD_REQUEST', 'Invalid file key');
}
