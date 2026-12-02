import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalStorage } from '../../src/lib/local-storage';
import type { FileStorage } from '../../src/lib/storage';
import { testEnv } from './env';

/** One directory per test process, so parallel workers never share files. */
export const TEST_STORAGE_DIR = join(tmpdir(), `staffhub-test-${process.pid}`);
export const TEST_PUBLIC_URL = 'http://localhost:4000';

export function createTestStorage(): FileStorage {
  return createLocalStorage({
    dir: TEST_STORAGE_DIR,
    secret: testEnv.FILES_SIGNING_SECRET,
    publicBaseUrl: TEST_PUBLIC_URL,
  });
}

export function removeTestStorageDir(): void {
  rmSync(TEST_STORAGE_DIR, { recursive: true, force: true });
}
