import type { Db } from '../../src/db/db';
import { TEST_ORG_ID } from './db';
import { hashPassword } from '../../src/lib/password';
import type { Role } from '../../src/lib/tokens';
import { insertUser, setUserActive } from '../../src/modules/users/users.repository';
import type { UserRow } from '../../src/modules/users/users.types';

let counter = 0;
let cachedHash: { password: string; hash: string } | undefined;

export const DEFAULT_PASSWORD = 'Password-123!';

async function hashFor(password: string): Promise<string> {
  if (cachedHash?.password === password) return cachedHash.hash;
  const hash = await hashPassword(password);
  if (password === DEFAULT_PASSWORD) cachedHash = { password, hash };
  return hash;
}

export interface CreateUserOptions {
  email?: string;
  password?: string;
  role?: Role;
  isActive?: boolean;
  fullName?: string;
  departmentId?: string | null;
  isDemoProtected?: boolean;
}

export type CreateUserInput = CreateUserOptions & { orgId?: string };

export async function createUser(
  db: Db,
  overrides: CreateUserInput = {},
): Promise<{ user: UserRow; password: string }> {
  counter += 1;
  const password = overrides.password ?? DEFAULT_PASSWORD;
  const scoped = db.forOrg(overrides.orgId ?? TEST_ORG_ID);
  let user = await insertUser(scoped, {
    email: overrides.email ?? `user-${counter}@staffhub.test`,
    passwordHash: await hashFor(password),
    fullName: overrides.fullName ?? `Test User ${counter}`,
    role: overrides.role ?? 'employee',
    departmentId: overrides.departmentId ?? null,
    isDemoProtected: overrides.isDemoProtected ?? false,
  });
  if (overrides.isActive === false) {
    await setUserActive(scoped, user.id, false);
    user = { ...user, isActive: false };
  }
  return { user, password };
}
