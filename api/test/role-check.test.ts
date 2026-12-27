import type { Queryable } from '../src/db/db';
import { assertRestrictedRole, assertRestrictedRoles } from '../src/db/role-check';
import { getOwnerTestDb, getPlatformTestDb } from './helpers/db';
import { testEnv, testMigrationUrl } from './helpers/env';

/** A connection whose role has these attributes. */
function connectedAs(row: { name: string; superuser: boolean; bypassrls: boolean }): Queryable {
  return { query: () => Promise.resolve({ rows: [row] }) } as unknown as Queryable;
}

describe('assertRestrictedRole', () => {
  it('accepts staffhub_app and staffhub_platform', async () => {
    await expect(assertRestrictedRole(getPlatformTestDb(), 'staffhub_platform')).resolves.toBe(
      undefined,
    );
    await expect(assertRestrictedRoles(testEnv)).resolves.toBeUndefined();
  });

  it('rejects the migration owner, naming the variable to fix', async () => {
    await expect(assertRestrictedRole(getOwnerTestDb(), 'staffhub_app')).rejects.toThrow(
      /DATABASE_URL must connect as staffhub_app/,
    );
    await expect(
      assertRestrictedRoles({ ...testEnv, PLATFORM_DATABASE_URL: testMigrationUrl }),
    ).rejects.toThrow(/PLATFORM_DATABASE_URL must connect as staffhub_platform/);
  });

  it.each([
    ['SUPERUSER', { superuser: true, bypassrls: false }],
    ['BYPASSRLS', { superuser: false, bypassrls: true }],
  ])('rejects a role of the right name that has %s', async (attribute, flags) => {
    const q = connectedAs({ name: 'staffhub_app', ...flags });
    await expect(assertRestrictedRole(q, 'staffhub_app')).rejects.toThrow(attribute);
  });
});
