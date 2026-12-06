import {
  findUserByEmail,
  findUserById,
  setUserActive,
  updatePasswordHash,
} from '../src/modules/users/users.repository';
import { FixedClock } from '../src/lib/clock';
import { createUserPresenter } from '../src/modules/users/user-presenter';
import { createTestStorage } from './helpers/storage';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

beforeEach(async () => {
  await truncateAll();
});

describe('users repository', () => {
  it('finds a user by email regardless of case', async () => {
    const { user } = await createUser(db, { email: 'Jane.Doe@staffhub.test' });
    expect((await findUserByEmail(scoped, 'jane.doe@STAFFHUB.test'))?.id).toBe(user.id);
  });

  it('returns null for unknown ids and emails', async () => {
    expect(await findUserById(scoped, '00000000-0000-0000-0000-000000000000')).toBeNull();
    expect(await findUserByEmail(scoped, 'nobody@staffhub.test')).toBeNull();
  });

  it('maps rows to camelCase with defaults', async () => {
    const { user } = await createUser(db, { role: 'admin', fullName: 'Ada Admin' });
    expect(user).toMatchObject({
      orgId: TEST_ORG_ID,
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
    const pub = createUserPresenter({
      storage: createTestStorage(),
      clock: new FixedClock('2026-12-02T09:00:00.000Z'),
    })(user);
    expect(Object.keys(pub).sort()).toEqual(
      ['avatarUrl', 'departmentId', 'email', 'fullName', 'id', 'jobTitle', 'role'].sort(),
    );
  });

  it('updates the password hash and active flag', async () => {
    const { user } = await createUser(db);
    await updatePasswordHash(scoped, user.id, 'new-hash');
    await setUserActive(scoped, user.id, false);
    const after = await findUserById(scoped, user.id);
    expect(after).toMatchObject({ passwordHash: 'new-hash', isActive: false });
  });
});
