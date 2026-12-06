import { createPool, runInTransaction, type DbOptions, type Queryable } from '../db/db';

/** Connection as `staffhub_platform`. Only the platform module may use it; it is not org-scoped. */
export interface PlatformDb extends Queryable {
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createPlatformDb(url: string, options: DbOptions = {}): PlatformDb {
  const pool = createPool(url, options);
  return {
    query: (text, params) => pool.query(text, params),
    withTransaction: (fn) => runInTransaction(pool, fn),
    close: () => pool.end(),
  };
}
