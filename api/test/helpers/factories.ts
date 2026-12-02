import type { Db } from '../../src/db/db';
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

export async function createUser(
  db: Db,
  overrides: CreateUserOptions = {},
): Promise<{ user: UserRow; password: string }> {
  counter += 1;
  const password = overrides.password ?? DEFAULT_PASSWORD;
  let user = await insertUser(db, {
    email: overrides.email ?? `user-${counter}@staffhub.test`,
    passwordHash: await hashFor(password),
    fullName: overrides.fullName ?? `Test User ${counter}`,
    role: overrides.role ?? 'employee',
    departmentId: overrides.departmentId ?? null,
    isDemoProtected: overrides.isDemoProtected ?? false,
  });
  if (overrides.isActive === false) {
    await setUserActive(db, user.id, false);
    user = { ...user, isActive: false };
  }
  return { user, password };
}
