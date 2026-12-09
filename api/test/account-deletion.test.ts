import request from 'supertest';
import type { Express } from 'express';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { pngBuffer } from './helpers/files';
import { deliverQueuedMail, lastTo, TEST_NOW } from './helpers/mailer';
import { TEST_STORAGE_DIR } from './helpers/storage';

const ME = '/api/v1/me';
const TOKEN_RE = /\/(?:reset-password|set-password)\?token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/;

const db = getTestDb();
const ownerDb = getOwnerTestDb();

let clock: FixedClock;
let app: Express;
let owner: UserRow;
let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ clock }));
  owner = (await createUser(db, { role: 'owner', email: 'olive@staffhub.test' })).user;
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test' })).user;
  employee = (await createUser(db, { email: 'eve@staffhub.test', fullName: 'Eve Employee' })).user;
});

const deleteAccount = (user: UserRow, password = DEFAULT_PASSWORD): request.Test =>
  request(app).delete(ME).set(bearerFor(user)).send({ password });

async function row(id: string) {
  const { rows } = await ownerDb.query<{
    full_name: string;
    email: string;
    job_title: string;
    phone: string | null;
    extension: string | null;
    location: string | null;
    avatar_key: string | null;
    hired_on: string | null;
    is_active: boolean;
    deleted_at: Date | null;
  }>(
    `select full_name, email, job_title, phone, extension, location, avatar_key,
            hired_on::text as hired_on, is_active, deleted_at
       from users where id = $1`,
    [id],
  );
  return rows[0];
}

function avatarFiles(userId: string): string[] {
  try {
    return readdirSync(join(TEST_STORAGE_DIR, `orgs/${TEST_ORG_ID}/avatars/${userId}`));
  } catch {
    return [];
  }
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

describe('DELETE /api/v1/me', () => {
  it('deleting your account cancels your pending leave', async () => {
    const leave = await seedLeave(employee.id);
    await deleteAccount(employee).expect(204);
    expect(await leaveStatuses([leave.pending, leave.approved])).toEqual({
      [leave.pending]: 'cancelled',
      [leave.approved]: 'approved',
    });
  });

  it('an employee deletes their account', async () => {
    await ownerDb.query(
      `update users set phone = '0300 1234567', extension = '42', location = 'Block A',
                        job_title = 'Nurse', hired_on = '2024-01-01' where id = $1`,
      [employee.id],
    );
    await request(app)
      .put(`${ME}/avatar`)
      .set(bearerFor(employee))
      .attach('avatar', pngBuffer, 'a.png')
      .expect(200);
    expect(avatarFiles(employee.id)).toHaveLength(1);
    const session = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send({ workspace: 'test-org', email: employee.email, password: DEFAULT_PASSWORD })
      .expect(200);

    await deleteAccount(employee).expect(204);

    expect(await row(employee.id)).toEqual({
      full_name: 'Deleted user',
      email: `deleted+${employee.id}@deleted.invalid`,
      job_title: '',
      phone: null,
      extension: null,
      location: null,
      avatar_key: null,
      hired_on: null,
      is_active: false,
      deleted_at: new Date(TEST_NOW),
    });
    expect(avatarFiles(employee.id)).toEqual([]);
    const tokens = await ownerDb.query<{ revoked_reason: string | null }>(
      'select revoked_reason from refresh_tokens where user_id = $1',
      [employee.id],
    );
    expect(tokens.rows.map((t) => t.revoked_reason)).toEqual(['account_deleted']);

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${String(session.body.accessToken)}`);
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('ACCOUNT_DISABLED');
    const again = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: 'eve@staffhub.test', password: DEFAULT_PASSWORD });
    expect(again.status).toBe(401);
    expect(again.body.code).toBe('INVALID_CREDENTIALS');

    const audit = await ownerDb.query<{ actor_id: string; entity_id: string; changes: unknown }>(
      `select actor_id, entity_id, changes from audit_log where action = 'user.deleted'`,
    );
    expect(audit.rows).toEqual([{ actor_id: employee.id, entity_id: employee.id, changes: {} }]);
  });

  it('wrong password is 400 PASSWORD_INCORRECT and nothing changes', async () => {
    const res = await deleteAccount(employee, 'Not-It-123!');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PASSWORD_INCORRECT');
    expect((await row(employee.id))?.full_name).toBe('Eve Employee');
  });

  it('the owner gets 409 OWNER_MUST_TRANSFER', async () => {
    const res = await deleteAccount(owner);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OWNER_MUST_TRANSFER');
    expect((await row(owner.id))?.is_active).toBe(true);
  });

  it('the directory no longer lists the user, and the admin list shows isDeleted true', async () => {
    await deleteAccount(employee).expect(204);
    const directory = await request(app).get('/api/v1/directory').set(bearerFor(admin)).expect(200);
    expect(JSON.stringify(directory.body)).not.toContain(employee.id);
    const users = await request(app).get('/api/v1/admin/users').set(bearerFor(admin)).expect(200);
    const listed = (
      users.body.items as { id: string; isDeleted: boolean; fullName: string }[]
    ).find((u) => u.id === employee.id);
    expect(listed).toMatchObject({ isDeleted: true, fullName: 'Deleted user' });
    const live = (users.body.items as { id: string; isDeleted: boolean }[]).find(
      (u) => u.id === admin.id,
    );
    expect(live?.isDeleted).toBe(false);
  });

  it('admin reactivate and update of a deleted user are 409 USER_DELETED', async () => {
    await deleteAccount(employee).expect(204);
    const reactivate = await request(app)
      .post(`/api/v1/admin/users/${employee.id}/reactivate`)
      .set(bearerFor(admin));
    expect(reactivate.status).toBe(409);
    expect(reactivate.body.code).toBe('USER_DELETED');
    const update = await request(app)
      .patch(`/api/v1/admin/users/${employee.id}`)
      .set(bearerFor(admin))
      .send({ email: 'back@staffhub.test' });
    expect(update.status).toBe(409);
    expect(update.body.code).toBe('USER_DELETED');
    const reset = await request(app)
      .post(`/api/v1/admin/users/${employee.id}/reset-password`)
      .set(bearerFor(admin));
    expect(reset.status).toBe(409);
    expect(reset.body.code).toBe('USER_DELETED');
    expect((await row(employee.id))?.is_active).toBe(false);
  });

  it('the same email can be invited again', async () => {
    await request(app)
      .patch(`${ME}/profile`)
      .set(bearerFor(employee))
      .send({ location: 'Ward 3' })
      .expect(200);
    await deleteAccount(employee).expect(204);

    const invited = await request(app)
      .post('/api/v1/admin/users')
      .set(bearerFor(admin))
      .send({ email: 'eve@staffhub.test', fullName: 'Eve Again' })
      .expect(201);

    expect(invited.body.id).not.toBe(employee.id);
    expect((await row(employee.id))?.full_name).toBe('Deleted user');
    const audit = await ownerDb.query<{ full_name: string }>(
      `select u.full_name from audit_log a join users u on u.id = a.actor_id
        where a.action = 'user.profile_updated'`,
    );
    expect(audit.rows).toEqual([{ full_name: 'Deleted user' }]);
  });

  it('earlier audit entries about the person lose their personal details but stay in place', async () => {
    await request(app)
      .patch(`/api/v1/admin/users/${employee.id}`)
      .set(bearerFor(admin))
      .send({ fullName: 'Eve Renamed', jobTitle: 'Night nurse', phone: '555-0199' })
      .expect(200);
    await request(app)
      .patch(`${ME}/profile`)
      .set(bearerFor(employee))
      .send({ location: 'Ward 3', extension: '4411' })
      .expect(200);
    const actionsBefore = await ownerDb.query<{ action: string }>(
      `select action from audit_log where entity_type = 'user' and entity_id = $1 order by action`,
      [employee.id],
    );

    await deleteAccount(employee).expect(204);

    const { rows } = await ownerDb.query<{ action: string; changes: unknown }>(
      `select action, changes from audit_log
        where entity_type = 'user' and entity_id = $1 and action <> 'user.deleted'
        order by action`,
      [employee.id],
    );
    expect(rows.map((r) => r.action)).toEqual(actionsBefore.rows.map((r) => r.action));
    const text = JSON.stringify(rows);
    for (const personal of [
      'Ward 3',
      '4411',
      '555-0199',
      'Night nurse',
      'Eve Renamed',
      'Eve Employee',
      'eve@staffhub.test',
    ]) {
      expect([personal, text.includes(personal)]).toEqual([personal, false]);
    }
  });

  it("account deletion removes the person's notifications", async () => {
    const scoped = db.forOrg(TEST_ORG_ID);
    for (const user of [employee, admin]) {
      await scoped.query(
        `insert into notifications (user_id, type, title, created_at)
         values ($1, 'announcement.published', 'Notice', now())`,
        [user.id],
      );
    }
    await deleteAccount(employee).expect(204);
    const { rows } = await ownerDb.query<{ user_id: string }>(
      'select user_id from notifications where org_id = $1',
      [TEST_ORG_ID],
    );
    expect(rows).toEqual([{ user_id: admin.id }]);
  });

  it('an unused reset token of the deleted user is refused', async () => {
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: employee.email })
      .expect(202);
    const mail = lastTo(await deliverQueuedMail(clock), employee.email);
    const token = mail ? TOKEN_RE.exec(mail.text)?.[1] : undefined;
    expect(token).toBeDefined();

    await deleteAccount(employee).expect(204);

    const res = await request(app).get(`/api/v1/auth/password-tokens/${String(token)}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });

  it('requires a password', async () => {
    const res = await request(app).delete(ME).set(bearerFor(employee)).send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('helpdesk assignments on account deletion', () => {
  it("deleting an admin's account unassigns their open tickets", async () => {
    const ticket = await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
      const category = await tx.query<{ id: string }>(
        `insert into ticket_categories (name) values ('IT') returning id`,
      );
      const { rows } = await tx.query<{ id: string }>(
        `insert into tickets (number, requester_id, assignee_id, category_id, priority, subject,
                              description, due_at)
         values (1001, $1, $2, $3, 'low', 'S', 'D', now()) returning id`,
        [employee.id, admin.id, category.rows[0]!.id],
      );
      return rows[0]!.id;
    });
    await deleteAccount(admin).expect(204);
    const { rows } = await ownerDb.query<{ assignee_id: string | null }>(
      'select assignee_id from tickets where id = $1',
      [ticket],
    );
    expect(rows[0]!.assignee_id).toBeNull();
    const events = await ownerDb.query<{ from_value: string }>(
      `select from_value from ticket_events where ticket_id = $1 and type = 'assigned'`,
      [ticket],
    );
    expect(events.rows).toEqual([{ from_value: admin.id }]);
  });
});
