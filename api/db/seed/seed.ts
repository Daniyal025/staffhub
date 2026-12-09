/**
 * Idempotent demo seed: two workspaces, Sample Hospital and Sample College, each filled by
 * seedWorkspace (src/platform/demo-data). Run with `npm run db:seed -w api`. Safe to run
 * repeatedly: rows that already exist are left alone.
 */
import 'dotenv/config';
import { createDb, type Db } from '../../src/db/db';
import { createLocalStorage } from '../../src/lib/local-storage';
import { hashPassword } from '../../src/lib/password';
import type { FileStorage } from '../../src/lib/storage';
import {
  seedWorkspace,
  writeSeedFiles,
  type SeedResult,
} from '../../src/platform/demo-data/seed-workspace';
import { createPlatformDb, type PlatformDb } from '../../src/platform/platform-db';

/** The seeded workspaces. Each seed number gives that workspace its own generated people. */
export const SEED_ORGANIZATIONS = [
  { slug: 'sample-hospital', name: 'Sample Hospital', seed: 20261202 },
  { slug: 'sample-college', name: 'Sample College', seed: 20261205 },
] as const;

/** About sixty people each, so the sample workspaces need more than the default 50 active users. */
const SAMPLE_MAX_USERS = 100;

export interface SeedOrganizationInput {
  slug: string;
  name: string;
  seed: number;
  demoPassword: string;
  /** Posts and leave are dated relative to this time; the script uses the current time. */
  now?: Date;
  /** Where the seeded document files are written once the rows are committed. */
  storage: FileStorage;
}

export type SeedOrganizationResult = SeedResult & { orgId: string };

/** Creates the organisation if it is missing, makes sure it has room, and returns its id. */
async function upsertOrganization(
  platform: PlatformDb,
  slug: string,
  name: string,
): Promise<string> {
  const { rows } = await platform.query<{ id: string }>(
    `insert into organizations (slug, name, max_users) values ($1, $2, $3)
     on conflict (slug) do update
       set max_users = greatest(organizations.max_users, excluded.max_users)
     returning id`,
    [slug, name, SAMPLE_MAX_USERS],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error(`Organisation ${slug} was not created`);
  return id;
}

/**
 * Seeds one workspace. The organisation row goes through the platform pool; everything inside it
 * goes through the app pool, scoped to that organisation, in one transaction.
 */
export async function seedOrganization(
  platform: PlatformDb,
  db: Db,
  input: SeedOrganizationInput,
): Promise<SeedOrganizationResult> {
  const demoPasswordHash = await hashPassword(input.demoPassword);
  const orgId = await upsertOrganization(platform, input.slug, input.name);
  const result = await db
    .forOrg(orgId)
    .withTransaction((tx) =>
      seedWorkspace(tx, { seed: input.seed, demoPasswordHash, now: input.now ?? new Date() }),
    );
  await writeSeedFiles(input.storage, result.files, (key, error) => {
    console.warn(`Could not write the seeded file ${key}:`, error);
  });
  return { orgId, ...result };
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const platformUrl = process.env.PLATFORM_DATABASE_URL;
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!platformUrl) throw new Error('PLATFORM_DATABASE_URL is not set');
  if (!password || password.length < 10) {
    throw new Error('SEED_DEMO_PASSWORD must be set and at least 10 characters');
  }
  const secret = process.env.FILES_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('FILES_SIGNING_SECRET must be set and at least 32 characters');
  }
  // The same storage settings the API server uses, so it can serve the seeded files.
  const storage = createLocalStorage({
    dir: process.env.UPLOADS_DIR ?? './uploads',
    secret,
    publicBaseUrl: process.env.PUBLIC_API_URL ?? 'http://localhost:4000',
  });
  const platform = createPlatformDb(platformUrl);
  const db = createDb(url);
  try {
    for (const org of SEED_ORGANIZATIONS) {
      const result = await seedOrganization(platform, db, {
        ...org,
        demoPassword: password,
        storage,
      });
      console.log(
        `Seeded ${org.slug}: ${result.departments} new departments, ${result.users} new users, ` +
          `${result.managers} reporting lines and ${result.heads} department heads set, ` +
          `${result.posts} posts, ${result.leaveTypes} leave types, ${result.holidays} holidays, ` +
          `${result.leaveRequests} leave requests, ${result.tickets} tickets, ` +
          `${result.documents} documents; ` +
          (result.owners > 0 ? 'the demo admin is now the owner' : 'owner unchanged'),
      );
    }
  } finally {
    await db.close();
    await platform.close();
  }
}

// Runs only as a script (npm run db:seed), not when a test imports seedOrganization.
if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
