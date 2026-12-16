import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createOrganizationService } from '../src/modules/organization/organization.service';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { createTestStorage } from './helpers/storage';
import { bearerFor } from './helpers/auth';
import { createOrg, getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const ownerDb = getOwnerTestDb();
const { app } = buildTestApp();
const TRANSFER = '/api/v1/admin/organization/transfer-ownership';
const USERS = '/api/v1/admin/users';

let owner: UserRow;
let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  owner = (await createUser(db, { role: 'owner', fullName: 'Olive Owner' })).user;
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  employee = (await createUser(db, { fullName: 'Eve Employee' })).user;
});

async function roleOf(id: string): Promise<string | undefined> {
  const { rows } = await ownerDb.query<{ role: string }>('select role from users where id = $1', [
    id,
  ]);
  return rows[0]?.role;
}

async function ownerCount(orgId: string): Promise<number> {
  const { rows } = await ownerDb.query<{ n: string }>(
    `select count(*) as n from users where role = 'owner' and org_id = $1`,
    [orgId],
  );
  return Number(rows[0]?.n);
}

const transfer = (caller: UserRow, userId: unknown): request.Test =>
  request(app).post(TRANSFER).set(bearerFor(caller)).send({ userId });

describe('GET /api/v1/organization', () => {
  it("GET /organization returns the caller's organisation and never another's", async () => {
    const other = await createOrg({ slug: 'other-org', name: 'Other Org' });
    const outsider = (await createUser(db, { orgId: other.id, role: 'admin' })).user;

    const mine = await request(app)
      .get('/api/v1/organization')
      .set(bearerFor(employee))
      .expect(200);
    expect(mine.body).toEqual({
      id: TEST_ORG_ID,
      slug: 'test-org',
      name: 'Test Organisation',
      template: 'company',
      status: 'active',
      isSandbox: false,
      expiresAt: null,
      logoUrl: null,
      deletionRequestedAt: null,
      deletionScheduledFor: null,
    });

    const theirs = await request(app)
      .get('/api/v1/organization')
      .set(bearerFor(outsider))
      .expect(200);
    expect(theirs.body).toEqual({
      id: other.id,
      slug: 'other-org',
      name: 'Other Org',
      template: 'company',
      status: 'active',
      isSandbox: false,
      expiresAt: null,
      logoUrl: null,
      deletionRequestedAt: null,
      deletionScheduledFor: null,
    });
  });
});

describe('POST /api/v1/admin/organization/transfer-ownership', () => {
  it('the owner can transfer ownership to an active admin', async () => {
    await transfer(owner, admin.id).expect(204);

    expect(await roleOf(owner.id)).toBe('admin');
    expect(await roleOf(admin.id)).toBe('owner');
    const { rows } = await ownerDb.query<{
      actor_id: string;
      entity_type: string;
      entity_id: string;
      changes: unknown;
    }>(
      `select actor_id, entity_type, entity_id, changes from audit_log
        where action = 'organization.ownership_transferred'`,
    );
    expect(rows).toEqual([
      {
        actor_id: owner.id,
        entity_type: 'organization',
        entity_id: TEST_ORG_ID,
        changes: { before: { ownerId: owner.id }, after: { ownerId: admin.id } },
      },
    ]);
  });

  it('an admin who is not the owner gets 403 FORBIDDEN', async () => {
    const other = (await createUser(db, { role: 'admin' })).user;
    const res = await transfer(admin, other.id).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(await roleOf(owner.id)).toBe('owner');
  });

  it('an employee gets 403 FORBIDDEN', async () => {
    const res = await transfer(employee, admin.id).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('transfer to an employee, an inactive admin, or yourself answers 422 TRANSFER_TARGET_INVALID', async () => {
    const inactive = (await createUser(db, { role: 'admin', isActive: false })).user;
    for (const target of [employee.id, inactive.id, owner.id]) {
      const res = await transfer(owner, target).expect(422);
      expect(res.body.code).toBe('TRANSFER_TARGET_INVALID');
    }
    expect(await roleOf(owner.id)).toBe('owner');
    expect(await roleOf(employee.id)).toBe('employee');
    expect(await roleOf(inactive.id)).toBe('admin');
  });

  it('transfer to a user in another organisation answers 404 NOT_FOUND', async () => {
    const other = await createOrg({ slug: 'other-org' });
    const outsider = (await createUser(db, { orgId: other.id, role: 'admin' })).user;
    const res = await transfer(owner, outsider.id).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(await roleOf(owner.id)).toBe('owner');
    expect(await roleOf(outsider.id)).toBe('admin');
  });

  it('a body without a uuid userId answers 400 VALIDATION_FAILED', async () => {
    for (const userId of [undefined, 'not-a-uuid', 42]) {
      const res = await transfer(owner, userId).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('two concurrent transfers to different admins leave exactly one owner', async () => {
    const service = createOrganizationService({
      db,
      clock: new FixedClock('2026-12-02T09:00:00.000Z'),
      storage: createTestStorage(),
    });
    const second = (await createUser(db, { role: 'admin' })).user;
    const actor = { id: owner.id, orgId: TEST_ORG_ID, ip: null };
    for (let round = 0; round < 5; round++) {
      await ownerDb.query(`update users set role = 'admin' where id = any($1)`, [
        [admin.id, second.id],
      ]);
      await ownerDb.query(`update users set role = 'owner' where id = $1`, [owner.id]);

      const results = await Promise.allSettled([
        service.transferOwnership(actor, admin.id),
        service.transferOwnership(actor, second.id),
      ]);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ status: 403, code: 'FORBIDDEN' });
      expect(await ownerCount(TEST_ORG_ID)).toBe(1);
      expect(await roleOf(owner.id)).toBe('admin');
    }
  });
});

describe('owner protection in admin user management', () => {
  it('the owner cannot be deactivated, demoted, or sent an admin password reset: 403 OWNER_PROTECTED', async () => {
    const headers = bearerFor(admin);
    const responses = [
      await request(app).post(`${USERS}/${owner.id}/deactivate`).set(headers).send({}),
      await request(app).patch(`${USERS}/${owner.id}`).set(headers).send({ role: 'employee' }),
      await request(app).patch(`${USERS}/${owner.id}`).set(headers).send({ role: 'admin' }),
      await request(app).post(`${USERS}/${owner.id}/reset-password`).set(headers).send({}),
    ];
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('OWNER_PROTECTED');
    }
    const { rows } = await ownerDb.query<{ role: string; is_active: boolean }>(
      'select role, is_active from users where id = $1',
      [owner.id],
    );
    expect(rows[0]).toEqual({ role: 'owner', is_active: true });
    const tokens = await ownerDb.query('select 1 from password_tokens where user_id = $1', [
      owner.id,
    ]);
    expect(tokens.rows).toHaveLength(0);
  });

  it("an admin cannot change the owner's email: 403 OWNER_PROTECTED", async () => {
    const res = await request(app)
      .patch(`${USERS}/${owner.id}`)
      .set(bearerFor(admin))
      .send({ email: 'taken-over@staffhub.test' })
      .expect(403);
    expect(res.body.code).toBe('OWNER_PROTECTED');
    expect(
      (await ownerDb.query('select email from users where id = $1', [owner.id])).rows[0],
    ).toEqual({ email: owner.email });
  });

  it("an admin can still edit the owner's other details", async () => {
    const res = await request(app)
      .patch(`${USERS}/${owner.id}`)
      .set(bearerFor(admin))
      .send({ jobTitle: 'Founder' })
      .expect(200);
    expect(res.body).toMatchObject({ id: owner.id, role: 'owner', jobTitle: 'Founder' });
  });

  it('the owner counts as an admin for the last-admin rule', async () => {
    const res = await request(app)
      .patch(`${USERS}/${admin.id}`)
      .set(bearerFor(owner))
      .send({ role: 'employee' })
      .expect(200);
    expect(res.body.role).toBe('employee');
  });

  it('deactivating the last admin is allowed when an owner remains active', async () => {
    const res = await request(app)
      .post(`${USERS}/${admin.id}/deactivate`)
      .set(bearerFor(owner))
      .send({})
      .expect(200);
    expect(res.body).toMatchObject({ id: admin.id, isActive: false });
    expect(
      (await ownerDb.query('select is_active from users where id = $1', [owner.id])).rows[0],
    ).toEqual({ is_active: true });
  });

  it('the owner can change their own email through PATCH /admin/users/{ownId}', async () => {
    const res = await request(app)
      .patch(`${USERS}/${owner.id}`)
      .set(bearerFor(owner))
      .send({ email: 'olive.new@staffhub.test' })
      .expect(200);
    expect(res.body).toMatchObject({
      id: owner.id,
      role: 'owner',
      email: 'olive.new@staffhub.test',
    });
    expect(
      (await ownerDb.query('select email from users where id = $1', [owner.id])).rows[0],
    ).toEqual({ email: 'olive.new@staffhub.test' });
  });

  it("role 'owner' is rejected by create and update user bodies: 400 VALIDATION_FAILED", async () => {
    const headers = bearerFor(owner);
    const created = await request(app)
      .post(USERS)
      .set(headers)
      .send({ email: 'new-owner@staffhub.test', fullName: 'New Owner', role: 'owner' })
      .expect(400);
    expect(created.body.code).toBe('VALIDATION_FAILED');
    const updated = await request(app)
      .patch(`${USERS}/${employee.id}`)
      .set(headers)
      .send({ role: 'owner' })
      .expect(400);
    expect(updated.body.code).toBe('VALIDATION_FAILED');
    expect(await ownerCount(TEST_ORG_ID)).toBe(1);
  });
});
