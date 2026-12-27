import type { Readable } from 'node:stream';
import { AppError } from './errors';

/** A stored file opened for reading. The reader must consume or destroy body. */
export interface StoredFile {
  body: Readable;
  size: number;
}

/** Where uploaded files live: a local disk or an S3-compatible bucket. */
export interface FileStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Opens a stored file for reading, or null when the key does not exist. */
  open(key: string): Promise<StoredFile | null>;
  delete(key: string): Promise<void>;
  /** Removes every file under one workspace's prefix (see orgPrefix). Nothing there is not an error. */
  deletePrefix(prefix: string): Promise<void>;
  /** Total bytes stored under one workspace's prefix, 0 when there is nothing. */
  usage(prefix: string): Promise<number>;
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

const ORG_PREFIX_PATTERN = /^orgs\/[0-9a-f-]{36}\/$/;

/** Where every file of one workspace lives: `orgs/<orgId>/`. */
export function orgPrefix(orgId: string): string {
  return `orgs/${orgId}/`;
}

/**
 * Throws unless the prefix is exactly one workspace's folder, so a bulk delete can never reach the
 * whole store or another workspace.
 */
export function assertValidOrgPrefix(prefix: string): void {
  if (!ORG_PREFIX_PATTERN.test(prefix)) throw new Error(`Invalid workspace prefix: ${prefix}`);
}
