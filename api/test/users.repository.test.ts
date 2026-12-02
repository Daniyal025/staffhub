import {
  findUserByEmail,
  findUserById,
  setUserActive,
  toPublicUser,
  updatePasswordHash,
} from '../src/modules/users/users.repository';
import { getTestDb, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();

beforeEach(async () => {
  await truncateAll(db);
});

describe('users repository', () => {
  it('finds a user by email regardless of case', async () => {
    const { user } = await createUser(db, { email: 'Jane.Doe@staffhub.test' });
    expect((await findUserByEmail(db, 'jane.doe@STAFFHUB.test'))?.id).toBe(user.id);
  });

  it('returns null for unknown ids and emails', async () => {
    expect(await findUserById(db, '00000000-0000-0000-0000-000000000000')).toBeNull();
    expect(await findUserByEmail(db, 'nobody@staffhub.test')).toBeNull();
  });

  it('maps rows to camelCase with defaults', async () => {
    const { user } = await createUser(db, { role: 'admin', fullName: 'Ada Admin' });
    expect(user).toMatchObject({
      fullName: 'Ada Admin',
      role: 'admin',
      isActive: true,
      isDemoProtected: false,
      jobTitle: '',
      departmentId: null,
    });
  });

  it('never exposes the password hash in PublicUser', async () => {
    const { user } = await createUser(db);
    const pub = toPublicUser(user);
    expect(Object.keys(pub).sort()).toEqual(
      ['avatarUrl', 'departmentId', 'email', 'fullName', 'id', 'jobTitle', 'role'].sort(),
    );
  });

  it('updates the password hash and active flag', async () => {
    const { user } = await createUser(db);
    await updatePasswordHash(db, user.id, 'new-hash');
    await setUserActive(db, user.id, false);
    const after = await findUserById(db, user.id);
    expect(after).toMatchObject({ passwordHash: 'new-hash', isActive: false });
  });
});
