import { deleteOrganization, insertOrganization } from '../src/platform/organizations.repository';
import {
  TEST_ORG_ID,
  createOrg,
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  truncateAll,
} from './helpers/db';

beforeEach(async () => {
  await truncateAll();
});

describe('organizations repository', () => {
  it('inserts an active company organisation by default', async () => {
    const org = await createOrg({ slug: 'acme', name: 'Acme' });
    expect(org).toMatchObject({
      slug: 'acme',
      name: 'Acme',
      template: 'company',
      status: 'active',
      isSandbox: false,
      expiresAt: null,
      maxUsers: 50,
      storageQuotaBytes: 524288000,
      logoKey: null,
      lastActiveAt: null,
      deletionRequestedAt: null,
    });
    expect(org.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects slugs that break the format or length', async () => {
    for (const slug of ['AB', 'a--b', 'x'.repeat(33)]) {
      await expect(createOrg({ slug })).rejects.toMatchObject({ code: '23514' });
    }
  });

  it('slug is unique case-insensitively', async () => {
    await createOrg({ slug: 'acme' });
    await expect(createOrg({ slug: 'ACME' })).rejects.toMatchObject({ code: '23505' });
  });

  it('the app role can read organizations but not insert them', async () => {
    const { rows } = await getTestDb()
      .forOrg(TEST_ORG_ID)
      .query<{ slug: string }>('select slug from organizations where id = $1', [TEST_ORG_ID]);
    expect(rows[0]!.slug).toBe('test-org');
    await expect(
      insertOrganization(getTestDb().forOrg(TEST_ORG_ID), { slug: 'sneaky', name: 'Sneaky' }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('the app role resolves a workspace of any status by slug', async () => {
    await createOrg({ slug: 'frozen', name: 'Frozen', status: 'suspended' });
    const { rows } = await getTestDb()
      .forOrg(TEST_ORG_ID)
      .query<{ status: string }>(`select status from app_resolve_workspace('FROZEN')`);
    expect(rows).toEqual([{ status: 'suspended' }]);
  });

  it('the platform role can update and the owner can delete', async () => {
    const org = await createOrg({ slug: 'gone' });
    await getPlatformTestDb().query(`update organizations set status = 'suspended' where id = $1`, [
      org.id,
    ]);
    await expect(deleteOrganization(getOwnerTestDb(), org.id)).resolves.toBe(true);
    await expect(deleteOrganization(getOwnerTestDb(), org.id)).resolves.toBe(false);
  });
});
