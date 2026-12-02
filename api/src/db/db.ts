import pg, { type QueryResult, type QueryResultRow } from 'pg';

// Return DATE columns as 'YYYY-MM-DD' strings, not JS Dates shifted by the server's time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

/** Anything that can run a query: the pool or a transaction client. Repositories take this. */
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<R>>;
}

export interface Db extends Queryable {
  ping(): Promise<void>;
  /** Runs fn in one transaction: COMMIT on success, ROLLBACK and rethrow on error. */
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DbOptions {
  /** Called when an idle pooled connection drops (server restart, network blip). */
  onIdleError?: (error: Error) => void;
}

export function createDb(connectionString: string, options: DbOptions = {}): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Without a listener, pg-pool re-emits idle client errors and Node crashes the process.
  // The pool discards the broken client and opens a new one on the next query.
  pool.on('error', (error) => {
    options.onIdleError?.(error);
  });

  return {
    query: <R extends QueryResultRow>(text: string, params?: unknown[]) =>
      pool.query<R>(text, params),

    async ping() {
      await pool.query('select 1');
    },

    async withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      // A connection that dies mid-transaction emits 'error' on the checked-out client.
      const ignoreClientError = (): void => undefined;
      client.on('error', ignoreClientError);
      let releaseError: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          // Keep the original error; release with the failure so the pool discards the client.
          releaseError =
            rollbackError instanceof Error ? rollbackError : new Error('ROLLBACK failed');
        }
        throw error;
      } finally {
        client.removeListener('error', ignoreClientError);
        client.release(releaseError);
      }
    },

    close: () => pool.end(),
  };
}
