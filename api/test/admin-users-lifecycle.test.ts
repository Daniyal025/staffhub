import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createPasswordTokenService } from '../src/modules/password-tokens/password-tokens.service';
import { createAdminUserService } from '../src/modules/users/admin-users.service';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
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
const adminPost = (path: string): request.Test =>
  request(app).post(path).set(bearerFor(admin)).send({});

async function auditCount(action: string): Promise<number> {
  const { rows } = await owner.query<{ n: string }>(
    'select count(*) as n from audit_log where action = $1',
    [action],
  );
  return Number(rows[0]?.n);
}

function serviceOnClock(): ReturnType<typeof createAdminUserService> {
  const clock = new FixedClock('2026-12-02T09:00:00.000Z');
  return createAdminUserService({
    db,
    clock,
    storage: createTestStorage(),
    passwordTokens: createPasswordTokenService({ db, clock, env: testEnv }),
    invitesPerDay: testEnv.INVITES_PER_WORKSPACE_PER_DAY,
  });
}

/** A leave type and one pending and one approved request for `userId`; returns the request ids. */
async function seedLeave(userId: string): Promise<{ pending: string; approved: string }> {
  return db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
    const type = await tx.query<{ id: string }>(
      `insert into leave_types (name, default_days) values ('Annual', 20) returning id`,
    );
    const { rows } = await tx.query<{ id: string; status: string }>(
      `insert into leave_requests
         (user_id, leave_type_id, start_date, end_date, working_days, status, decided_at)
       values ($1, $2, '2026-12-14', '2026-12-14', 1, 'pending', null),
              ($1, $2, '2026-12-21', '2026-12-21', 1, 'approved', now())
       returning id, status`,
      [userId, type.rows[0]!.id],
    );
    const idOf = (status: string): string => rows.find((r) => r.status === status)!.id;
    return { pending: idOf('pending'), approved: idOf('approved') };
  });
}

async function leaveStatuses(ids: string[]): Promise<Record<string, string>> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ id: string; status: string }>(
      'select id, status from leave_requests where id = any($1)',
      [ids],
    );
  return Object.fromEntries(rows.map((r) => [r.id, r.status]));
}

describe('POST /:id/deactivate', () => {
  it('deactivating a user cancels their pending leave and keeps approved leave', async () => {
    const leave = await seedLeave(employee.id);
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    expect(await leaveStatuses([leave.pending, leave.approved])).toEqual({
      [leave.pending]: 'cancelled',
      [leave.approved]: 'approved',
    });
  });

  it('ends every session and blocks the live access token', async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send({ workspace: 'test-org', email: employee.email, password: DEFAULT_PASSWORD })
      .expect(200);
    const access = { Authorization: `Bearer ${login.body.accessToken as string}` };
    await request(app).get('/api/v1/auth/me').set(access).expect(200);

    const res = await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    expect(res.body).toMatchObject({ id: employee.id, isActive: false });

    const me = await request(app).get('/api/v1/auth/me').set(access).expect(401);
    expect(me.body.code).toBe('ACCOUNT_DISABLED');
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);
    const { rows } = await owner.query<{ revoked_reason: string | null }>(
      'select revoked_reason from refresh_tokens where user_id = $1',
      [employee.id],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.revoked_reason === 'deactivated')).toBe(true);
    expect(await auditCount('user.deactivated')).toBe(1);
  });

  async function mobileLogin(): Promise<string> {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send({ workspace: 'test-org', email: employee.email, password: DEFAULT_PASSWORD })
      .expect(200);
    return login.body.refreshToken as string;
  }

  const refresh = (refreshToken: string): request.Test =>
    request(app).post('/api/v1/auth/refresh').set('X-Client-Type', 'mobile').send({ refreshToken });

  it('a refresh after the account was deactivated answers 401 ACCOUNT_DISABLED', async () => {
    const token = await mobileLogin();
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    const res = await refresh(token).expect(401);
    expect(res.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('a refresh after deactivation and reactivation answers REFRESH_INVALID', async () => {
    const token = await mobileLogin();
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    await adminPost(`${BASE}/${employee.id}/reactivate`).expect(200);
    const res = await refresh(token).expect(401);
    expect(res.body.code).toBe('REFRESH_INVALID');
  });

  it('a refresh after logout still answers REFRESH_INVALID', async () => {
    const token = await mobileLogin();
    await request(app)
      .post('/api/v1/auth/logout')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: token })
      .expect(204);
    const res = await refresh(token).expect(401);
    expect(res.body.code).toBe('REFRESH_INVALID');
  });

  it('is idempotent: a second call is 200 with no new audit row', async () => {
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    expect(await auditCount('user.deactivated')).toBe(1);
  });

  it('409 CANNOT_MODIFY_SELF', async () => {
    const self = await adminPost(`${BASE}/${admin.id}/deactivate`).expect(409);
    expect(self.body.code).toBe('CANNOT_MODIFY_SELF');
  });

  it('409 LAST_ADMIN when no other active admin would remain', async () => {
    // The acting admin lost their access after the request was authenticated.
    const gone = (await createUser(db, { role: 'admin', isActive: false })).user;
    await expect(
      serviceOnClock().deactivate({ id: gone.id, orgId: TEST_ORG_ID, ip: null }, admin.id),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_ADMIN' });
    expect(
      (await owner.query('select 1 from users where id = $1 and is_active', [admin.id])).rowCount,
    ).toBe(1);
  });

  it('deactivates an admin when another active admin remains', async () => {
    const other = (await createUser(db, { role: 'admin' })).user;
    await adminPost(`${BASE}/${other.id}/deactivate`).expect(200);
  });

  it('404 for an unknown user and 400 for a malformed id', async () => {
    await adminPost(`${BASE}/${MISSING}/deactivate`).expect(404);
    const bad = await adminPost(`${BASE}/not-a-uuid/deactivate`).expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('password links across deactivation', () => {
  it('a reset link issued before deactivation stays dead after reactivation', async () => {
    await adminPost(`${BASE}/${employee.id}/reset-password`).expect(202);
    const token = /token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/.exec(
      lastTo(await deliverQueuedMail(), employee.email)?.text ?? '',
    )?.[1];
    expect(token).toBeDefined();
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    await adminPost(`${BASE}/${employee.id}/reactivate`).expect(200);
    const res = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'Brand-New-Pass-1!' })
      .expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
    await request(app).get(`/api/v1/auth/password-tokens/${token}`).expect(400);
  });
});

describe('POST /:id/reactivate', () => {
  it('lets the user log in again and is idempotent', async () => {
    await adminPost(`${BASE}/${employee.id}/deactivate`).expect(200);
    const creds = { workspace: 'test-org', email: employee.email, password: DEFAULT_PASSWORD };
    await request(app).post('/api/v1/auth/login').send(creds).expect(403);
    const res = await adminPost(`${BASE}/${employee.id}/reactivate`).expect(200);
    expect(res.body.isActive).toBe(true);
    await request(app).post('/api/v1/auth/login').send(creds).expect(200);
    await adminPost(`${BASE}/${employee.id}/reactivate`).expect(200);
    expect(await auditCount('user.reactivated')).toBe(1);
  });
});

describe('POST /:id/reset-password', () => {
  it('emails a reset link and audits it', async () => {
    await adminPost(`${BASE}/${employee.id}/reset-password`).expect(202, {});
    expect(lastTo(await deliverQueuedMail(), employee.email)?.text).toMatch(
      /\/reset-password\?token=/,
    );
    expect(await auditCount('user.password_reset_sent')).toBe(1);
  });

  it('refuses inactive users with 422', async () => {
    const off = (await createUser(db, { isActive: false })).user;
    const inactive = await adminPost(`${BASE}/${off.id}/reset-password`).expect(422);
    expect(inactive.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      detail: 'Reactivate the user first',
    });
    expect(await deliverQueuedMail()).toEqual([]);
  });

  it('404 for an unknown user', async () => {
    await adminPost(`${BASE}/${MISSING}/reset-password`).expect(404);
  });
});

describe('GET /export.csv', () => {
  it('exports filtered users as CSV with BOM, header and neutralised cells', async () => {
    await createUser(db, { fullName: '=cmd|calc' });
    const res = await adminGet(`${BASE}/export.csv`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="staffhub-users-2026-12-02.csv"',
    );
    expect(res.text.split('\r\n')[0]).toBe(
      '﻿Name,Email,Job title,Department,Role,Status,Phone,Extension,Location,Hired on',
    );
    expect(res.text).toContain("'=cmd|calc");
    const { rows } = await owner.query<{ changes: { count: number }; actor_id: string }>(
      `select changes, actor_id from audit_log where action = 'user.exported'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ changes: { count: 3 }, actor_id: admin.id });
  });

  it('applies the list filters', async () => {
    await createUser(db, { fullName: 'Gone Person', isActive: false });
    const res = await adminGet(`${BASE}/export.csv?status=inactive`).expect(200);
    expect(res.text).toContain('Gone Person');
    expect(res.text).not.toContain('Eve Employee');
    expect(res.text).toContain(',Inactive,');
  });

  it('is admin only', async () => {
    await request(app).get(`${BASE}/export.csv`).set(bearerFor(employee)).expect(403);
  });
});

describe('helpdesk assignments', () => {
  /** A ticket raised by the employee, assigned to `assigneeId`, in the given status. */
  async function assignedTicket(assigneeId: string, status: string): Promise<string> {
    return db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
      const category = await tx.query<{ id: string }>(
        `insert into ticket_categories (name) values ('IT ' || gen_random_uuid()) returning id`,
      );
      const { rows } = await tx.query<{ id: string }>(
        `insert into tickets (number, requester_id, assignee_id, category_id, priority, subject,
                              description, due_at, status)
         values ((select coalesce(max(number), 1000) + 1 from tickets), $1, $2, $3, 'low', 'S', 'D',
                 now(), $4)
         returning id`,
        [employee.id, assigneeId, category.rows[0]!.id, status],
      );
      return rows[0]!.id;
    });
  }

  async function assigneeOf(id: string): Promise<string | null> {
    const { rows } = await owner.query<{ assignee_id: string | null }>(
      'select assignee_id from tickets where id = $1',
      [id],
    );
    return rows[0]!.assignee_id;
  }

  it('demoting or deactivating an admin unassigns their open tickets with an event', async () => {
    const bea = (await createUser(db, { role: 'admin', fullName: 'Bea Admin' })).user;
    const cal = (await createUser(db, { role: 'admin', fullName: 'Cal Admin' })).user;
    const open = await assignedTicket(bea.id, 'open');
    const resolved = await assignedTicket(bea.id, 'resolved');
    const closed = await assignedTicket(bea.id, 'closed');
    const calTicket = await assignedTicket(cal.id, 'in_progress');

    await request(app)
      .patch(`${BASE}/${bea.id}`)
      .set(bearerFor(admin))
      .send({ role: 'employee' })
      .expect(200);
    expect(await assigneeOf(open)).toBeNull();
    expect(await assigneeOf(resolved)).toBeNull();
    expect(await assigneeOf(closed)).toBe(bea.id);
    const { rows } = await owner.query<{ actor_id: string; from_value: string; to_value: null }>(
      `select actor_id, from_value, to_value from ticket_events where ticket_id = $1 and type = 'assigned'`,
      [open],
    );
    expect(rows).toEqual([{ actor_id: admin.id, from_value: bea.id, to_value: null }]);

    await adminPost(`${BASE}/${cal.id}/deactivate`).expect(200);
    expect(await assigneeOf(calTicket)).toBeNull();
  });
});
