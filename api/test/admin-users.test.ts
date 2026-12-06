import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createPasswordTokenService } from '../src/modules/password-tokens/password-tokens.service';
import { lockManagerChanges } from '../src/modules/users/admin-users.repository';
import { createAdminUserService } from '../src/modules/users/admin-users.service';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { deliverQueuedMail, lastTo } from './helpers/mailer';
import { createTestStorage } from './helpers/storage';

const db = getTestDb();
const owner = getOwnerTestDb();
const { app } = buildTestApp();
const BASE = '/api/v1/admin/users';
const MISSING = '11111111-1111-4111-8111-111111111111';

let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  employee = (await createUser(db, { fullName: 'Eve Employee' })).user;
});

const adminGet = (path: string): request.Test => request(app).get(path).set(bearerFor(admin));
const adminPost = (path: string, body: object): request.Test =>
  request(app).post(path).set(bearerFor(admin)).send(body);
const adminPatch = (path: string, body: object): request.Test =>
  request(app).patch(path).set(bearerFor(admin)).send(body);

interface AuditRow {
  action: string;
  entity_id: string;
  actor_id: string;
  changes: Record<string, unknown>;
}

async function audits(action: string): Promise<AuditRow[]> {
  const { rows } = await owner.query<AuditRow>(
    'select action, entity_id, actor_id, changes from audit_log where action = $1 order by at, id',
    [action],
  );
  return rows;
}

interface ListBody {
  items: { fullName: string; departmentName: string | null }[];
  page: number;
  pageSize: number;
  total: number;
}

function serviceOnClock(): ReturnType<typeof createAdminUserService> {
  const clock = new FixedClock('2026-12-02T09:00:00.000Z');
  return createAdminUserService({
    db,
    clock,
    storage: createTestStorage(),
    passwordTokens: createPasswordTokenService({ db, clock, env: testEnv }),
  });
}

describe('GET /api/v1/admin/users', () => {
  it('lists users with filters and pagination', async () => {
    for (let i = 0; i < 23; i++) {
      await createUser(db, { fullName: `Person ${String(i).padStart(2, '0')}` });
    }
    const last = (await adminGet(`${BASE}?pageSize=10&page=3`).expect(200)).body as ListBody;
    expect(last).toMatchObject({ page: 3, pageSize: 10, total: 25 });
    expect(last.items).toHaveLength(5);
    const second = (await adminGet(`${BASE}?pageSize=10&page=2`).expect(200)).body as ListBody;
    expect(second.items).toHaveLength(10);
    const names = second.items.map((i) => i.fullName);
    expect(names).toEqual([...names].sort());

    await createUser(db, { fullName: 'Gone Person', isActive: false });
    const inactive = (await adminGet(`${BASE}?status=inactive`).expect(200)).body as ListBody;
    expect(inactive.items.map((i) => i.fullName)).toEqual(['Gone Person']);
    const active = (await adminGet(`${BASE}?status=active&pageSize=100`).expect(200))
      .body as ListBody;
    expect(active.total).toBe(25);
    const all = (await adminGet(`${BASE}?pageSize=100`).expect(200)).body as ListBody;
    expect(all.total).toBe(26);
  });

  it('filters by role, department and search', async () => {
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ id: string }>(
        `insert into departments (name, slug) values ('Sales', 'sales') returning id`,
      );
    const deptId = rows[0]?.id;
    await createUser(db, { fullName: 'Fatima Sales', departmentId: deptId ?? null });
    const byRole = (await adminGet(`${BASE}?role=admin`).expect(200)).body as ListBody;
    expect(byRole.total).toBe(1);
    const byDept = (await adminGet(`${BASE}?departmentId=${deptId ?? ''}`).expect(200))
      .body as ListBody;
    expect(byDept.items).toHaveLength(1);
    expect(byDept.items[0]).toMatchObject({ fullName: 'Fatima Sales', departmentName: 'Sales' });
    const bySearch = (await adminGet(`${BASE}?search=fat`).expect(200)).body as ListBody;
    expect(bySearch.total).toBe(1);
    const punctuation = (await adminGet(`${BASE}?search=***`).expect(200)).body as ListBody;
    expect(punctuation.total).toBe(3);
  });

  it('400 for a bad query', async () => {
    await adminGet(`${BASE}?status=weird`).expect(400);
    await adminGet(`${BASE}?pageSize=1000`).expect(400);
  });
});

describe('GET /api/v1/admin/users/:id', () => {
  it('returns the admin view', async () => {
    const res = await adminGet(`${BASE}/${employee.id}`).expect(200);
    expect(res.body).toMatchObject({
      id: employee.id,
      email: employee.email,
      isActive: true,
      isDemoProtected: false,
      phone: null,
      managerId: null,
      hiredOn: null,
      departmentName: null,
    });
    expect(typeof (res.body as { createdAt: string }).createdAt).toBe('string');
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('404 for a missing user and 400 for a malformed id', async () => {
    await adminGet(`${BASE}/${MISSING}`).expect(404);
    await adminGet(`${BASE}/nope`).expect(400);
  });
});

describe('POST /api/v1/admin/users', () => {
  it('creates a user and emails an invite link', async () => {
    const res = await adminPost(BASE, {
      email: 'new@staffhub.test',
      fullName: 'New Person',
    }).expect(201);
    expect(res.body).toMatchObject({
      email: 'new@staffhub.test',
      isActive: true,
      role: 'employee',
    });
    expect(lastTo(await deliverQueuedMail(), 'new@staffhub.test')?.text).toMatch(
      /\/set-password\?token=/,
    );
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: 'new@staffhub.test', password: '!invited' })
      .expect(401);

    const rows = await audits('user.created');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: admin.id,
      entity_id: (res.body as { id: string }).id,
    });
    expect(JSON.stringify(rows[0]?.changes)).not.toMatch(/invited|hash/i);
    expect(rows[0]?.changes).toMatchObject({
      after: { email: 'new@staffhub.test', role: 'employee' },
    });
  });

  it('accepts optional fields', async () => {
    const boss = (await createUser(db)).user;
    const res = await adminPost(BASE, {
      email: 'full@staffhub.test',
      fullName: 'Full Person',
      jobTitle: 'Engineer',
      role: 'admin',
      managerId: boss.id,
      hiredOn: '2026-01-15',
    }).expect(201);
    expect(res.body).toMatchObject({
      jobTitle: 'Engineer',
      role: 'admin',
      managerId: boss.id,
      hiredOn: '2026-01-15',
    });
  });

  it('409 EMAIL_TAKEN for an existing email in any case', async () => {
    const res = await adminPost(BASE, {
      email: employee.email.toUpperCase(),
      fullName: 'Dup',
    }).expect(409);
    expect(res.body).toMatchObject({ code: 'EMAIL_TAKEN' });
    expect(await deliverQueuedMail()).toEqual([]);
  });

  it('422 for an unknown department or manager, 400 for a bad body', async () => {
    const dept = await adminPost(BASE, {
      email: 'a@staffhub.test',
      fullName: 'A',
      departmentId: MISSING,
    }).expect(422);
    expect(dept.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'departmentId' }],
    });
    const mgr = await adminPost(BASE, {
      email: 'b@staffhub.test',
      fullName: 'B',
      managerId: MISSING,
    }).expect(422);
    expect(mgr.body).toMatchObject({ errors: [{ path: 'managerId' }] });
    await adminPost(BASE, { email: 'not-an-email', fullName: 'X' }).expect(400);
    await adminPost(BASE, { email: 'c@staffhub.test', fullName: '  ' }).expect(400);
  });
});

describe('PATCH /api/v1/admin/users/:id', () => {
  it('retires the old invite link when the email changes and re-invites the new address', async () => {
    await adminPost(BASE, { email: 'typo@staffhub.test', fullName: 'New Person' }).expect(201);
    const oldToken = /token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/.exec(
      lastTo(await deliverQueuedMail(), 'typo@staffhub.test')?.text ?? '',
    )?.[1];
    expect(oldToken).toBeDefined();
    const { rows } = await owner.query<{ id: string }>('select id from users where email = $1', [
      'typo@staffhub.test',
    ]);
    await adminPatch(`${BASE}/${rows[0]?.id}`, { email: 'right@staffhub.test' }).expect(200);

    const inspect = await request(app).get(`/api/v1/auth/password-tokens/${oldToken}`).expect(400);
    expect(inspect.body.code).toBe('PASSWORD_TOKEN_INVALID');
    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: oldToken, newPassword: 'Brand-New-Pass-1!' })
      .expect(400);
    expect(reset.body.code).toBe('PASSWORD_TOKEN_INVALID');

    const fresh = /token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/.exec(
      lastTo(await deliverQueuedMail(), 'right@staffhub.test')?.text ?? '',
    )?.[1];
    expect(fresh).toBeDefined();
    await request(app).get(`/api/v1/auth/password-tokens/${fresh}`).expect(200);
  });

  it('updates fields and returns the admin view', async () => {
    const res = await adminPatch(`${BASE}/${employee.id}`, {
      fullName: 'Eve Renamed',
      phone: '555-0100',
      hiredOn: '2025-03-01',
    }).expect(200);
    expect(res.body).toMatchObject({
      fullName: 'Eve Renamed',
      phone: '555-0100',
      hiredOn: '2025-03-01',
    });
  });

  it('records only changed fields in the audit row', async () => {
    await adminPatch(`${BASE}/${employee.id}`, { fullName: 'Eve Renamed', jobTitle: '' }).expect(
      200,
    );
    const rows = await audits('user.updated');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: admin.id, entity_id: employee.id });
    expect(rows[0]?.changes).toEqual({
      before: { fullName: 'Eve Employee' },
      after: { fullName: 'Eve Renamed' },
    });
    await adminPatch(`${BASE}/${employee.id}`, { fullName: 'Eve Renamed' }).expect(200);
    expect(await audits('user.updated')).toHaveLength(1);
  });

  it('rejects contact values the employee form would reject, and clears blanks', async () => {
    for (const body of [{ phone: 'call me' }, { extension: '12a' }, { location: 'x'.repeat(81) }]) {
      await adminPatch(`${BASE}/${employee.id}`, body).expect(400);
    }
    const res = await adminPatch(`${BASE}/${employee.id}`, { phone: ' ' }).expect(200);
    expect(res.body).toMatchObject({ phone: null });
  });

  it('404 for a missing user', async () => {
    await adminPatch(`${BASE}/${MISSING}`, { fullName: 'x' }).expect(404);
  });

  it('409 CANNOT_MODIFY_SELF when an admin changes their own role', async () => {
    await createUser(db, { role: 'admin' });
    const res = await adminPatch(`${BASE}/${admin.id}`, { role: 'employee' }).expect(409);
    expect(res.body).toMatchObject({ code: 'CANNOT_MODIFY_SELF' });
    await adminPatch(`${BASE}/${admin.id}`, { role: 'admin', fullName: 'Ada B' }).expect(200);
  });

  it('409 LAST_ADMIN when demoting the only active admin, even if another admin is inactive', async () => {
    await createUser(db, { role: 'admin', isActive: false });
    await owner.query('update users set role = $2 where id = $1', [admin.id, 'employee']);
    const only = (await createUser(db, { role: 'admin', fullName: 'Only Admin' })).user;
    // The caller is never the target, so reaching this rule needs an actor who is not an
    // active admin; the service does not re-check the actor's role.
    await expect(
      serviceOnClock().update({ id: employee.id, orgId: TEST_ORG_ID, ip: null }, only.id, {
        role: 'employee',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_ADMIN' });
    const { rows } = await owner.query<{ role: string }>('select role from users where id = $1', [
      only.id,
    ]);
    expect(rows[0]?.role).toBe('admin');
  });

  it('allows demoting an admin when another active admin remains', async () => {
    const other = (await createUser(db, { role: 'admin' })).user;
    await adminPatch(`${BASE}/${other.id}`, { role: 'employee' }).expect(200);
  });

  it('allows demoting an inactive admin', async () => {
    const inactive = (await createUser(db, { role: 'admin', isActive: false })).user;
    await adminPatch(`${BASE}/${inactive.id}`, { role: 'employee' }).expect(200);
  });

  it('422 MANAGER_CYCLE for self-management and for A to B to A', async () => {
    const a = (await createUser(db)).user;
    const b = (await createUser(db)).user;
    await owner.query('update users set manager_id = $1 where id = $2', [a.id, b.id]);
    const self = await adminPatch(`${BASE}/${a.id}`, { managerId: a.id }).expect(422);
    expect(self.body).toMatchObject({ code: 'MANAGER_CYCLE' });
    const loop = await adminPatch(`${BASE}/${a.id}`, { managerId: b.id }).expect(422);
    expect(loop.body).toMatchObject({ code: 'MANAGER_CYCLE' });
    await adminPatch(`${BASE}/${b.id}`, { managerId: null }).expect(200);
    await adminPatch(`${BASE}/${a.id}`, { managerId: b.id }).expect(200);
  });

  it('422 MANAGER_CYCLE through a deeper chain (A to B to C, then C under A)', async () => {
    const a = (await createUser(db)).user;
    const b = (await createUser(db)).user;
    const c = (await createUser(db)).user;
    await adminPatch(`${BASE}/${a.id}`, { managerId: b.id }).expect(200);
    await adminPatch(`${BASE}/${b.id}`, { managerId: c.id }).expect(200);
    const res = await adminPatch(`${BASE}/${c.id}`, { managerId: a.id }).expect(422);
    expect(res.body).toMatchObject({ code: 'MANAGER_CYCLE' });
  });

  it('422 for an unknown department or manager', async () => {
    const res = await adminPatch(`${BASE}/${employee.id}`, { managerId: MISSING }).expect(422);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'managerId' }] });
    await adminPatch(`${BASE}/${employee.id}`, { departmentId: MISSING }).expect(422);
  });

  it('403 DEMO_PROTECTED when changing a demo account email or role', async () => {
    const demo = (await createUser(db, { isDemoProtected: true, fullName: 'Demo' })).user;
    const email = await adminPatch(`${BASE}/${demo.id}`, { email: 'other@staffhub.test' }).expect(
      403,
    );
    expect(email.body).toMatchObject({ code: 'DEMO_PROTECTED' });
    await adminPatch(`${BASE}/${demo.id}`, { role: 'admin' }).expect(403);
    await adminPatch(`${BASE}/${demo.id}`, { fullName: 'Demo Renamed' }).expect(200);
  });

  it('403 DEMO_PROTECTED for a case-only email change on a demo account', async () => {
    const demo = (await createUser(db, { isDemoProtected: true })).user;
    const res = await adminPatch(`${BASE}/${demo.id}`, { email: demo.email.toUpperCase() }).expect(
      403,
    );
    expect(res.body).toMatchObject({ code: 'DEMO_PROTECTED' });
  });

  it('409 EMAIL_TAKEN when the new email belongs to someone else', async () => {
    const res = await adminPatch(`${BASE}/${employee.id}`, {
      email: admin.email.toUpperCase(),
    }).expect(409);
    expect(res.body).toMatchObject({ code: 'EMAIL_TAKEN' });
    await adminPatch(`${BASE}/${employee.id}`, { email: 'fresh@staffhub.test' }).expect(200);
  });
});

describe('access control', () => {
  it('employee gets 403 on every admin user route and anonymous gets 401', async () => {
    const as = (method: 'get' | 'post' | 'patch', path: string): request.Test =>
      request(app)[method](path).set(bearerFor(employee)).send({});
    await as('get', BASE).expect(403);
    await as('get', `${BASE}/${admin.id}`).expect(403);
    await as('post', BASE).expect(403);
    await as('patch', `${BASE}/${admin.id}`).expect(403);
    await request(app).get(BASE).expect(401);
  });
});

describe('last admin race', () => {
  it('two admins demoting each other at once: exactly one succeeds, the other gets LAST_ADMIN', async () => {
    const service = serviceOnClock();
    const a = admin;
    const b = (await createUser(db, { role: 'admin', fullName: 'Bob Admin' })).user;
    for (let round = 0; round < 5; round++) {
      await owner.query(`update users set role = 'admin' where id = any($1)`, [[a.id, b.id]]);
      const results = await Promise.allSettled([
        service.update({ id: a.id, orgId: TEST_ORG_ID, ip: null }, b.id, { role: 'employee' }),
        service.update({ id: b.id, orgId: TEST_ORG_ID, ip: null }, a.id, { role: 'employee' }),
      ]);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ status: 409, code: 'LAST_ADMIN' });
      const { rows } = await owner.query<{ n: string }>(
        `select count(*) as n from users where role = 'admin' and is_active`,
      );
      expect(rows[0]?.n).toBe('1');
    }
  });
});

describe('manager-change locks', () => {
  it('manager-change locks are per organisation', async () => {
    const orgA = await createOrg({ slug: 'lock-a' });
    const orgB = await createOrg({ slug: 'lock-b' });
    const withTimeout = async (orgId: string): Promise<void> => {
      await db.forOrg(orgId).withTransaction(async (tx) => {
        await tx.query(`set local lock_timeout = '500ms'`);
        await lockManagerChanges(tx);
      });
    };

    await db.forOrg(orgA.id).withTransaction(async (tx) => {
      await lockManagerChanges(tx);
      await expect(withTimeout(orgB.id)).resolves.toBeUndefined();
      await expect(withTimeout(orgA.id)).rejects.toMatchObject({ code: '55P03' });
    });
  });
});
