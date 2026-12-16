import request from 'supertest';
import type { UserRow } from '../src/modules/users/users.types';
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
import { FixedClock } from '../src/lib/clock';

const db = getTestDb();
const owner = getOwnerTestDb();
const IMPORT = '/api/v1/admin/users/import';

let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  employee = (await createUser(db, { fullName: 'Eve Employee', email: 'eve@acme.test' })).user;
});

const row = (n: number, extra: object = {}): object => ({
  email: `person-${n}@acme.test`,
  fullName: `Person ${n}`,
  ...extra,
});

async function count(sql: string): Promise<number> {
  const { rows } = await owner.query<{ n: string }>(sql);
  return Number(rows[0]?.n);
}
const users = (): Promise<number> => count('select count(*) as n from users');
const invites = (): Promise<number> =>
  count(`select count(*) as n from password_tokens where purpose = 'invite'`);
const mails = (): Promise<number> => count('select count(*) as n from email_outbox');
const createdAudits = (): Promise<number> =>
  count(`select count(*) as n from audit_log where action = 'user.created'`);

function send(body: object, as: UserRow = admin, clock?: FixedClock): request.Test {
  const { app } = buildTestApp(clock ? { clock } : {});
  return request(app).post(IMPORT).set(bearerFor(as, clock?.now())).send(body);
}

async function expectNothingCreated(before: number): Promise<void> {
  expect(await users()).toBe(before);
  expect(await invites()).toBe(0);
  expect(await mails()).toBe(0);
  expect(await createdAudits()).toBe(0);
}

describe('POST /api/v1/admin/users/import', () => {
  it('imports three rows: 201, three invited users, three invite mails queued, three audit rows', async () => {
    const res = await send({
      users: [row(1), row(2, { role: 'admin', jobTitle: 'Ward manager' }), row(3)],
    }).expect(201);
    const created = (res.body as { created: { email: string; role: string }[] }).created;
    expect(created.map((u) => u.email)).toEqual([
      'person-1@acme.test',
      'person-2@acme.test',
      'person-3@acme.test',
    ]);
    expect(created[1]).toMatchObject({ role: 'admin', jobTitle: 'Ward manager', isActive: true });
    expect(await users()).toBe(5);
    expect(await invites()).toBe(3);
    expect(await mails()).toBe(3);
    expect(await createdAudits()).toBe(3);
  });

  it('the same email twice in the batch answers 400 VALIDATION_FAILED at "users.2.email", and nobody is created', async () => {
    const before = await users();
    const res = await send({
      users: [row(1), row(2), { email: ' PERSON-1@acme.test ', fullName: 'Again' }],
    }).expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'users.2.email' }],
    });
    await expectNothingCreated(before);
  });

  it('an email that already exists answers 409 EMAIL_TAKEN at "users.1.email", and nobody is created', async () => {
    const before = await users();
    const res = await send({
      users: [row(1), { email: 'EVE@acme.test', fullName: 'Eve Again' }, row(3)],
    }).expect(409);
    expect(res.body).toMatchObject({ code: 'EMAIL_TAKEN', errors: [{ path: 'users.1.email' }] });
    await expectNothingCreated(before);
  });

  it('more rows than the remaining user room answers 422 USER_LIMIT_REACHED, and nobody is created', async () => {
    await getPlatformTestDb().query('update organizations set max_users = 4 where id = $1', [
      TEST_ORG_ID,
    ]);
    const before = await users();
    const res = await send({ users: [row(1), row(2), row(3)] }).expect(422);
    expect(res.body.code).toBe('USER_LIMIT_REACHED');
    await expectNothingCreated(before);
  });

  it("more rows than today's remaining invitations answers 429 INVITE_LIMIT_REACHED, and nobody is created", async () => {
    await owner.query(
      `insert into password_tokens (org_id, user_id, purpose, token_hash, expires_at, created_at)
       select $1, $2, 'invite', md5(random()::text || g::text), $3::timestamptz + interval '3 days', $3
         from generate_series(1, 98) g`,
      [TEST_ORG_ID, employee.id, TEST_NOW],
    );
    const before = await users();
    const res = await send(
      { users: [row(1), row(2), row(3)] },
      admin,
      new FixedClock(TEST_NOW),
    ).expect(429);
    expect(res.body.code).toBe('INVITE_LIMIT_REACHED');
    expect(await users()).toBe(before);
    expect(await invites()).toBe(98);
  });

  it('101 rows answers 400 VALIDATION_FAILED at path "users"; none answers the same', async () => {
    const many = Array.from({ length: 101 }, (_, i) => row(i));
    const res = await send({ users: many }).expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'users' }] });
    const none = await send({ users: [] }).expect(400);
    expect(none.body).toMatchObject({ errors: [{ path: 'users' }] });
  });

  it('an unknown departmentId answers 422 at "users.0.departmentId"', async () => {
    const before = await users();
    const res = await send({
      users: [row(1, { departmentId: '00000000-0000-4000-8000-00000000ffff' }), row(2)],
    }).expect(422);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'users.0.departmentId' }],
    });
    await expectNothingCreated(before);
  });

  it('an employee gets 403', async () => {
    const res = await send({ users: [row(1)] }, employee).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});
