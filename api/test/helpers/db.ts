import { createDb, type Db } from '../../src/db/db';
import { testEnv } from './env';

let shared: Db | undefined;

/** One pool per test file (Jest isolates modules per file). Close it in afterAll. */
export function getTestDb(): Db {
  shared ??= createDb(testEnv.DATABASE_URL);
  return shared;
}

/** Closes the shared pool. Registered once in setup-after-env. */
export async function closeTestDb(): Promise<void> {
  const db = shared;
  shared = undefined;
  await db?.close();
}

/** Empties every application table so each test starts clean. */
export async function truncateAll(db: Db): Promise<void> {
  const { rows: names } = await db.query<{ name: string }>('select current_database() as name');
  const name = names[0]?.name ?? '';
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to truncate database "${name}": its name does not end in _test`);
  }
  const { rows } = await db.query<{ tablename: string }>(
    `select tablename from pg_tables
      where schemaname = 'public' and tablename <> 'schema_migrations'`,
  );
  if (rows.length === 0) return;
  const tables = rows.map((row) => `"${row.tablename}"`).join(', ');
  await db.query(`truncate ${tables} restart identity cascade`);
}
