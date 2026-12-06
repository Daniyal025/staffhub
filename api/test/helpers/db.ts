import { createDb, type Db, type Queryable } from '../../src/db/db';
import { createPlatformDb, type PlatformDb } from '../../src/platform/platform-db';
import {
  insertOrganization,
  type OrganizationRow,
} from '../../src/platform/organizations.repository';
import type { OrgStatus } from '../../src/lib/organization-types';
import { testEnv, testMigrationUrl, testPlatformUrl } from './env';

export const TEST_ORG_ID = '00000000-0000-4000-8000-000000000001';
const TEST_ORG = { id: TEST_ORG_ID, slug: 'test-org', name: 'Test Organisation' };

let shared: Db | undefined;
let owner: PlatformDb | undefined;
let platform: PlatformDb | undefined;

/** One pool per test file (Jest isolates modules per file). Connected as staffhub_app. */
export function getTestDb(): Db {
  shared ??= createDb(testEnv.DATABASE_URL);
  return shared;
}

/** The owner/migration role, for truncation and raw assertions the app role may not do. */
export function getOwnerTestDb(): PlatformDb {
  owner ??= createPlatformDb(testMigrationUrl);
  return owner;
}

/** Connected as staffhub_platform. */
export function getPlatformTestDb(): PlatformDb {
  platform ??= createPlatformDb(testPlatformUrl);
  return platform;
}

/** Closes the shared pools. Registered once in setup-after-env. */
export async function closeTestDb(): Promise<void> {
  const pools = [shared, owner, platform];
  shared = undefined;
  owner = undefined;
  platform = undefined;
  for (const pool of pools) await pool?.close();
}

/** Throws unless q is connected to a database whose name ends in _test. */
export async function assertTestDatabase(q: Queryable): Promise<void> {
  const { rows: names } = await q.query<{ name: string }>('select current_database() as name');
  const name = names[0]?.name ?? '';
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to truncate database "${name}": its name does not end in _test`);
  }
}

/**
 * Empties every application table, then re-inserts the TEST_ORG row. TRUNCATE needs the owner role;
 * the insert goes through the platform role, which is how organisations are created everywhere else.
 */
export async function truncateAll(): Promise<void> {
  const db = getOwnerTestDb();
  await assertTestDatabase(db);
  const { rows } = await db.query<{ tablename: string }>(
    `select tablename from pg_tables
      where schemaname = 'public' and tablename <> 'schema_migrations'`,
  );
  if (rows.length > 0) {
    const tables = rows.map((row) => `"${row.tablename}"`).join(', ');
    await db.query(`truncate ${tables} restart identity cascade`);
  }
  await insertOrganization(getPlatformTestDb(), TEST_ORG);
}

/** Creates an organisation through the platform pool. */
export function createOrg(input: {
  slug: string;
  name?: string;
  status?: OrgStatus;
}): Promise<OrganizationRow> {
  return insertOrganization(getPlatformTestDb(), {
    slug: input.slug,
    name: input.name ?? input.slug,
    status: input.status,
  });
}
