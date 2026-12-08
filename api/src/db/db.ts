import pg, { type QueryResult, type QueryResultRow } from 'pg';
import { isUuid } from '../lib/uuid';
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
  isSandbox: boolean;
  expiresAt: Date | null;
}

export interface Db {
  ping(): Promise<void>;
  /** Returns a handle whose every statement runs with `app.org_id` set to orgId. */
  forOrg(orgId: string): OrgDb;
  /** Looks a workspace up by its slug (case-insensitive) without choosing an organisation. */
  resolveWorkspace(slug: string): Promise<WorkspaceRef | null>;
  /**
   * The active workspaces where the email (case-insensitive) has an active account, by name.
   * Reads across organisations, so it returns nothing but the slug and name.
   */
  workspacesForEmail(email: string): Promise<{ slug: string; name: string }[]>;
  /**
   * Queues a find-my-workspace list, which belongs to no organisation. Returns false, queueing
   * nothing, when a list went to the same address (case-insensitive) in the 5 minutes before now.
   */
  enqueueWorkspaceListEmail(to: string, subject: string, body: string, now: Date): Promise<boolean>;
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

export function createDb(connectionString: string, options: DbOptions = {}): Db {
  const pool = createPool(connectionString, options);

  return {
    async ping() {
      await pool.query('select 1');
    },

    async resolveWorkspace(slug: string): Promise<WorkspaceRef | null> {
      const { rows } = await pool.query<{
        id: string;
        slug: string;
        name: string;
        status: OrgStatus;
        is_sandbox: boolean;
        expires_at: Date | null;
      }>('select id, slug, name, status, is_sandbox, expires_at from app_resolve_workspace($1)', [
        slug,
      ]);
      const row = rows[0];
      return row
        ? {
            orgId: row.id,
            slug: row.slug,
            name: row.name,
            status: row.status,
            isSandbox: row.is_sandbox,
            expiresAt: row.expires_at,
          }
        : null;
    },

    async workspacesForEmail(email: string): Promise<{ slug: string; name: string }[]> {
      const { rows } = await pool.query<{ slug: string; name: string }>(
        'select slug, name from app_workspaces_for_email($1)',
        [email],
      );
      return rows.map((row) => ({ slug: row.slug, name: row.name }));
    },

    async enqueueWorkspaceListEmail(to, subject, body, now): Promise<boolean> {
      const { rows } = await pool.query<{ queued: boolean }>(
        'select app_enqueue_workspace_list($1, $2, $3, $4) as queued',
        [to, subject, body, now],
      );
      return rows[0]?.queued === true;
    },

    forOrg(orgId: string): OrgDb {
      if (!isUuid(orgId)) throw new Error('forOrg requires a uuid');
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

    close: () => pool.end(),
  };
}
