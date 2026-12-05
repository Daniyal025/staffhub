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

  it('the platform role can update and delete an organisation', async () => {
    const platform = getPlatformTestDb();
    const org = await createOrg({ slug: 'gone' });
    const updated = await platform.query(
      `update organizations set status = 'suspended' where id = $1`,
      [org.id],
    );
    expect(updated.rowCount).toBe(1);
    await expect(deleteOrganization(platform, org.id)).resolves.toBe(true);
    await expect(deleteOrganization(platform, org.id)).resolves.toBe(false);
  });

  it('neither application role has any privilege on schema_migrations', async () => {
    const { rows } = await getOwnerTestDb().query<{ app: boolean; platform: boolean }>(
      `select has_table_privilege('staffhub_app', 'schema_migrations', 'select,insert,update,delete') as app,
              has_table_privilege('staffhub_platform', 'schema_migrations', 'select,insert,update,delete') as platform`,
    );
    expect(rows[0]).toEqual({ app: false, platform: false });
  });

  it('app_resolve_workspace is a locked-down security definer owned by the platform role', async () => {
    const { rows } = await getOwnerTestDb().query<{
      owner: string;
      definer: boolean;
      config: string[];
      public_exec: boolean;
      app_exec: boolean;
    }>(
      `select pg_get_userbyid(proowner) as owner, prosecdef as definer, proconfig as config,
              has_function_privilege('public', oid, 'execute') as public_exec,
              has_function_privilege('staffhub_app', oid, 'execute') as app_exec
         from pg_proc where proname = 'app_resolve_workspace'`,
    );
    expect(rows[0]).toMatchObject({ owner: 'staffhub_platform', definer: true, app_exec: true });
    expect(rows[0]!.config).toContain('search_path=public, pg_temp');
    expect(rows[0]!.public_exec).toBe(false);
  });
});
