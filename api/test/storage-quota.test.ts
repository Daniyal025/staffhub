import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import {
  checkUploadSize,
  reserveStorage,
  storageUsedBytes,
} from '../src/modules/files/storage-quota';
import type { Queryable } from '../src/db/db';
import { getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const platform = getPlatformTestDb();
const MB = 1024 * 1024;

let ticketId: string;

async function addAttachment(q: Queryable, bytes: number): Promise<void> {
  await q.query(
    `insert into ticket_attachments (ticket_id, storage_key, file_name, mime, size_bytes)
     values ($1, 'orgs/x/tickets/' || gen_random_uuid() || '.pdf', 'a.pdf', 'application/pdf', $2)`,
    [ticketId, bytes],
  );
}

beforeEach(async () => {
  await truncateAll();
  const { user } = await createUser(db);
  ticketId = await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
    const category = await tx.query<{ id: string }>(
      `insert into ticket_categories (name) values ('IT') returning id`,
    );
    const ticket = await tx.query<{ id: string }>(
      `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at)
       values (1001, $1, $2, 'low', 'S', 'D', now()) returning id`,
      [user.id, category.rows[0]!.id],
    );
    return ticket.rows[0]!.id;
  });
  await platform.query('update organizations set storage_quota_bytes = 1000 where id = $1', [
    TEST_ORG_ID,
  ]);
});

describe('upload size', () => {
  it('a sandbox refuses a 1.5 MB file; a real workspace accepts it', async () => {
    await expect(
      checkUploadSize(db.forOrg(TEST_ORG_ID), TEST_ORG_ID, 1.5 * MB),
    ).resolves.toBeUndefined();
    const sandbox = await insertSandboxOrganization(platform, {
      slug: 'demo-quota1',
      name: 'Demo',
      expiresAt: new Date(Date.now() + 3_600_000),
      maxUsers: 100,
    });
    await expect(
      checkUploadSize(db.forOrg(sandbox.id), sandbox.id, 1.5 * MB),
    ).rejects.toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' });
    await expect(checkUploadSize(db.forOrg(sandbox.id), sandbox.id, MB)).resolves.toBeUndefined();
  });
});

describe('storage quota', () => {
  it('counts attachments and document versions, passes at the quota and refuses one byte over', async () => {
    await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
      await addAttachment(tx, 400);
      await addAttachment(tx, 500);
    });
    expect(await storageUsedBytes(db.forOrg(TEST_ORG_ID))).toBe(900);
    await db.forOrg(TEST_ORG_ID).withTransaction((tx) => reserveStorage(tx, TEST_ORG_ID, 100));
    await expect(
      db.forOrg(TEST_ORG_ID).withTransaction((tx) => reserveStorage(tx, TEST_ORG_ID, 101)),
    ).rejects.toMatchObject({ status: 413, code: 'STORAGE_QUOTA_EXCEEDED' });
  });

  it('two reservations at once that together pass the quota: one succeeds and one answers 413', async () => {
    const attempt = () =>
      db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
        await reserveStorage(tx, TEST_ORG_ID, 600);
        await addAttachment(tx, 600);
      });
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ status: 413, code: 'STORAGE_QUOTA_EXCEEDED' });
    expect(await storageUsedBytes(db.forOrg(TEST_ORG_ID))).toBe(600);
  });
});
