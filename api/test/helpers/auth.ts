import type { Env } from '../../src/config/env';
import { signAccessToken } from '../../src/lib/tokens';
import type { UserRow } from '../../src/modules/users/users.types';
import { TEST_ORG_ID } from './db';
import { testEnv } from './env';

/** An Authorization header for the user, signed directly so tests skip the login round trip. */
export function bearerFor(
  user: Pick<UserRow, 'id' | 'role' | 'departmentId'> & { orgId?: string },
  now: Date = new Date('2026-12-02T09:00:00.000Z'),
  env: Pick<Env, 'JWT_ACCESS_SECRET'> = testEnv,
): { Authorization: string } {
  const { token } = signAccessToken(
    { sub: user.id, org: user.orgId ?? TEST_ORG_ID, role: user.role, dept: user.departmentId },
    { secret: env.JWT_ACCESS_SECRET, ttlSeconds: 900, now },
  );
  return { Authorization: `Bearer ${token}` };
}
