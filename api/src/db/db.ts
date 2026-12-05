import pg, { type QueryResult, type QueryResultRow } from 'pg';
import { z } from 'zod';
import type { OrgStatus } from '../lib/organization-types';

// Return DATE columns as 'YYYY-MM-DD' strings, not JS Dates shifted by the server's time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

/** Anything that can run a query: the pool or a transaction client. Repositories take this. */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<R>>;
}

/** A transaction pinned to one organisation: `app.org_id` is set for its whole life. */
export interface OrgDb extends Queryable {
  readonly orgId: string;
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

/** A workspace as the sign-in flow sees it, before any organisation is selected. */
export interface WorkspaceRef {
  orgId: string;
  slug: string;
  name: string;
  status: OrgStatus;
}

export interface Db extends Queryable {
  ping(): Promise<void>;
  /** Returns a handle whose every statement runs with `app.org_id` set to orgId. */
  forOrg(orgId: string): OrgDb;
  /** Looks a workspace up by its slug (case-insensitive) without choosing an organisation. */
  resolveWorkspace(slug: string): Promise<WorkspaceRef | null>;
  /**
   * Runs fn in one transaction: COMMIT on success, ROLLBACK and rethrow on error.
   * @deprecated Not org-scoped. Use forOrg(orgId).withTransaction instead.
   */
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  /** @deprecated Not org-scoped. Use forOrg(orgId).query instead. */
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<R>>;
  close(): Promise<void>;
}

export interface DbOptions {
  /** Called when an idle pooled connection drops (server restart, network blip). */
  onIdleError?: (error: Error) => void;
  /** Use this pool instead of building one (tests use a pool of one connection). */
  pool?: pg.Pool;
}

/** Builds a pool that survives dropped idle connections instead of crashing the process. */
export function createPool(connectionString: string, options: DbOptions = {}): pg.Pool {
  const pool = options.pool ?? new pg.Pool({ connectionString, max: 10 });
  // Without a listener, pg-pool re-emits idle client errors and Node crashes the process.
  // The pool discards the broken client and opens a new one on the next query.
  pool.on('error', (error) => {
    options.onIdleError?.(error);
  });
  return pool;
}

/** BEGIN, run fn, COMMIT; on error ROLLBACK and rethrow the original error. */
export async function runInTransaction<T>(
  pool: pg.Pool,
  fn: (tx: Queryable) => Promise<T>,
  begin?: (client: pg.PoolClient) => Promise<void>,
): Promise<T> {
  const client = await pool.connect();
  // A connection that dies mid-transaction emits 'error' on the checked-out client.
  const ignoreClientError = (): void => undefined;
  client.on('error', ignoreClientError);
  let releaseError: Error | undefined;
  try {
    await client.query('BEGIN');
    await begin?.(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // Keep the original error; release with the failure so the pool discards the client.
      releaseError = rollbackError instanceof Error ? rollbackError : new Error('ROLLBACK failed');
    }
    throw error;
  } finally {
    client.removeListener('error', ignoreClientError);
    client.release(releaseError);
  }
}

const orgIdSchema = z.uuid();

export function createDb(connectionString: string, options: DbOptions = {}): Db {
  const pool = createPool(connectionString, options);

  return {
    query: <R extends QueryResultRow>(text: string, params?: unknown[]) =>
      pool.query<R>(text, params),

    async ping() {
      await pool.query('select 1');
    },

    async resolveWorkspace(slug: string): Promise<WorkspaceRef | null> {
      const { rows } = await pool.query<{
        id: string;
        slug: string;
        name: string;
        status: OrgStatus;
      }>('select id, slug, name, status from app_resolve_workspace($1)', [slug]);
      const row = rows[0];
      return row ? { orgId: row.id, slug: row.slug, name: row.name, status: row.status } : null;
    },

    forOrg(orgId: string): OrgDb {
      if (!orgIdSchema.safeParse(orgId).success) throw new Error('forOrg requires a uuid');
      const withTransaction = <T>(fn: (tx: Queryable) => Promise<T>): Promise<T> =>
        runInTransaction(pool, fn, async (client) => {
          // is_local = true: the setting dies with the transaction, so a pooled connection never leaks it.
          await client.query(`select set_config('app.org_id', $1, true)`, [orgId]);
        });
      return {
        orgId,
        withTransaction,
        query: <R extends QueryResultRow>(text: string, params?: unknown[]) =>
          withTransaction((tx) => tx.query<R>(text, params)),
      };
    },

    withTransaction: <T>(fn: (tx: Queryable) => Promise<T>) => runInTransaction(pool, fn),

    close: () => pool.end(),
  };
}
