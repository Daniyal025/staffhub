import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { adminUserSchema } from '../src/modules/users/admin-users.schemas';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import {
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { createUser } from './helpers/factories';
import { TEST_NOW } from './helpers/mailer';
import type { UserRow } from '../src/modules/users/users.types';

const db = getTestDb();
const owner = getOwnerTestDb();
const BASE = '/api/v1/admin/users';

let admin: UserRow;
let seq = 0;

async function setMaxUsers(n: number): Promise<void> {
  await getPlatformTestDb().query('update organizations set max_users = $2 where id = $1', [
    TEST_ORG_ID,
    n,
  ]);
}

async function countUsers(): Promise<number> {
  const { rows } = await owner.query<{ n: string }>('select count(*) as n from users');
  return Number(rows[0]?.n);
}

function newUserBody(): object {
  seq += 1;
  return { email: `new-${seq}@staffhub.test`, fullName: `New Person ${seq}` };
}

beforeEach(async () => {
  await truncateAll();
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
});

describe('active user limit', () => {
  it('creating an active user when the workspace has max_users active users answers 422 USER_LIMIT_REACHED', async () => {
    const { app } = buildTestApp();
    await createUser(db);
    await createUser(db);
    await setMaxUsers(3);
    const res = await request(app).post(BASE).set(bearerFor(admin)).send(newUserBody());
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('USER_LIMIT_REACHED');
    expect(await countUsers()).toBe(3);
  });

  it('reactivating a user at the limit answers 422 USER_LIMIT_REACHED; deactivated users do not count', async () => {
    const { app } = buildTestApp();
    const gone = (await createUser(db, { isActive: false })).user;
    await createUser(db);
    await setMaxUsers(2);
    // admin + one employee are active: the limit is full, the deactivated user did not count.
    const blocked = await request(app).post(`${BASE}/${gone.id}/reactivate`).set(bearerFor(admin));
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('USER_LIMIT_REACHED');
    await setMaxUsers(3);
    await request(app).post(`${BASE}/${gone.id}/reactivate`).set(bearerFor(admin)).expect(200);
  });

  it('two concurrent creates at max_users - 1 leave exactly max_users active users', async () => {
    const { app } = buildTestApp();
    await createUser(db);
    await setMaxUsers(3);
    const attempts = [
      request(app).post(BASE).set(bearerFor(admin)).send(newUserBody()),
      request(app).post(BASE).set(bearerFor(admin)).send(newUserBody()),
    ].map((r) => Promise.resolve(r.then((res) => res)));
    const results = await Promise.allSettled(attempts);
    const statuses = results
      .map((r) => (r.status === 'fulfilled' ? r.value.status : -1))
      .sort((a, b) => a - b);
    expect(statuses).toEqual([201, 422]);
    const { rows } = await owner.query<{ n: string }>(
      'select count(*) as n from users where is_active',
    );
    expect(Number(rows[0]?.n)).toBe(3);
  });
});

describe('daily invitation limit', () => {
  async function seedInvites(count: number, createdAt: string): Promise<void> {
    const target = (await createUser(db)).user;
    await owner.query(
      `insert into password_tokens (org_id, user_id, purpose, token_hash, expires_at, created_at)
       select $1, $2, 'invite', md5(random()::text || g::text || $3), $4::timestamptz + interval '3 days', $4
         from generate_series(1, $5) g`,
      [TEST_ORG_ID, target.id, createdAt, createdAt, count],
    );
  }

  it('the 101st invite of the UTC day answers 429 INVITE_LIMIT_REACHED and creates no user', async () => {
    const clock = new FixedClock(TEST_NOW);
    const { app } = buildTestApp({ clock });
    await seedInvites(100, TEST_NOW);
    const before = await countUsers();
    const res = await request(app).post(BASE).set(bearerFor(admin)).send(newUserBody());
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('INVITE_LIMIT_REACHED');
    expect(await countUsers()).toBe(before);
    const { rows } = await owner.query<{ n: string }>('select count(*) as n from password_tokens');
    expect(Number(rows[0]?.n)).toBe(100);

    clock.advance(24 * 60 * 60 * 1000);
    await request(app)
      .post(BASE)
      .set(bearerFor(admin, clock.now()))
      .send(newUserBody())
      .expect(201);
  });

  it('counts only invitations since UTC midnight', async () => {
    const { app } = buildTestApp();
    await seedInvites(100, '2026-12-01T23:59:59.000Z');
    await request(app).post(BASE).set(bearerFor(admin)).send(newUserBody()).expect(201);
  });

  it('answers USER_LIMIT_REACHED first when both limits are broken', async () => {
    const { app } = buildTestApp();
    await seedInvites(100, TEST_NOW);
    await setMaxUsers(2);
    const res = await request(app).post(BASE).set(bearerFor(admin)).send(newUserBody());
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('USER_LIMIT_REACHED');
  });

  it("an email change that re-invites counts against the day's cap", async () => {
    const { app } = buildTestApp();
    const created = await request(app)
      .post(BASE)
      .set(bearerFor(admin))
      .send({ email: 'typo@staffhub.test', fullName: 'Invited Person' })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await seedInvites(99, TEST_NOW); // with the first invite, the day's count is 100

    const res = await request(app)
      .patch(`${BASE}/${id}`)
      .set(bearerFor(admin))
      .send({ email: 'right@staffhub.test', fullName: 'Renamed' });

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('INVITE_LIMIT_REACHED');
    const { rows } = await owner.query<{ email: string; full_name: string }>(
      'select email, full_name from users where id = $1',
      [id],
    );
    expect(rows).toEqual([{ email: 'typo@staffhub.test', full_name: 'Invited Person' }]);
  });

  it('an email change for a user who already set a password ignores the cap', async () => {
    const { app } = buildTestApp();
    await seedInvites(100, TEST_NOW);
    const { user } = await createUser(db, { email: 'member@staffhub.test' });
    await request(app)
      .patch(`${BASE}/${user.id}`)
      .set(bearerFor(admin))
      .send({ email: 'member2@staffhub.test' })
      .expect(200);
  });
});

describe('demo protection is gone', () => {
  it('the API no longer exposes isDemoProtected', async () => {
    expect(Object.keys(adminUserSchema.shape)).not.toContain('isDemoProtected');
    const { rows } = await owner.query(
      `select 1 from information_schema.columns
        where table_name = 'users' and column_name = 'is_demo_protected'`,
    );
    expect(rows).toHaveLength(0);
  });
});
