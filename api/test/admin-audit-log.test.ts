import request from 'supertest';
import { recordAudit, type AuditEntry } from '../src/lib/audit';
import { anonymiseUser } from '../src/modules/users/users.repository';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const { app } = buildTestApp();
const BASE = '/api/v1/admin/audit-log';

let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  employee = (await createUser(db, { fullName: 'Eve Employee' })).user;
});

async function audit(orgId: string, entries: Partial<AuditEntry>[]): Promise<void> {
  await db.forOrg(orgId).withTransaction(async (tx) => {
    for (const entry of entries) {
      await recordAudit(tx, {
        actorId: null,
        action: 'user.updated',
        entityType: 'user',
        entityId: null,
        at: new Date('2026-12-02T09:00:00.000Z'),
        ...entry,
      });
    }
  });
}

interface Body {
  items: { action: string; entityType: string; actor: { id: string } | null }[];
  total: number;
}
const items = (res: request.Response): Body['items'] => (res.body as Body).items;

const get = (path: string, as: UserRow = admin): request.Test =>
  request(app).get(path).set(bearerFor(as));

describe('GET /api/v1/admin/audit-log', () => {
  it("an admin lists the workspace's audit rows newest first with the actor as a UserSummary", async () => {
    await audit(TEST_ORG_ID, [
      {
        actorId: admin.id,
        action: 'department.created',
        entityType: 'department',
        changes: { name: 'Finance' },
        ip: '203.0.113.7',
        at: new Date('2026-12-01T10:00:00.000Z'),
      },
      { actorId: admin.id, action: 'user.invited', at: new Date('2026-12-03T10:00:00.000Z') },
    ]);
    const res = await get(BASE).expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(items(res).map((e) => e.action)).toEqual(['user.invited', 'department.created']);
    expect(res.body.items[1]).toEqual({
      id: expect.any(String),
      action: 'department.created',
      entityType: 'department',
      entityId: null,
      actor: { id: admin.id, fullName: 'Ada Admin', jobTitle: admin.jobTitle, avatarUrl: null },
      changes: { name: 'Finance' },
      ip: '203.0.113.7',
      at: '2026-12-01T10:00:00.000Z',
    });
  });

  it('filters by entityType, actorId and an inclusive from/to day range', async () => {
    await audit(TEST_ORG_ID, [
      { actorId: admin.id, entityType: 'user', at: new Date('2026-11-30T23:59:59.000Z') },
      { actorId: admin.id, entityType: 'user', at: new Date('2026-12-01T00:00:00.000Z') },
      { actorId: employee.id, entityType: 'user', at: new Date('2026-12-02T12:00:00.000Z') },
      { actorId: admin.id, entityType: 'post', at: new Date('2026-12-02T23:59:59.000Z') },
      { actorId: admin.id, entityType: 'user', at: new Date('2026-12-03T00:00:00.000Z') },
    ]);
    const byDays = await get(`${BASE}?from=2026-12-01&to=2026-12-02`).expect(200);
    expect(byDays.body.total).toBe(3);
    const byType = await get(`${BASE}?entityType=post`).expect(200);
    expect(items(byType).map((e) => e.entityType)).toEqual(['post']);
    const byActor = await get(`${BASE}?actorId=${employee.id}`).expect(200);
    expect(byActor.body.total).toBe(1);
    expect(byActor.body.items[0].actor.id).toBe(employee.id);
  });

  it('an employee gets 403 FORBIDDEN', async () => {
    const res = await get(BASE, employee).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it("never returns another organisation's rows: org B's admin sees none of org A's", async () => {
    await audit(TEST_ORG_ID, [{ actorId: admin.id }]);
    const other = await createOrg({ slug: 'other-org' });
    const { user: otherAdmin } = await createUser(db, {
      orgId: other.id,
      role: 'admin',
      email: 'admin@other.test',
    });
    const res = await get(BASE, otherAdmin).expect(200);
    expect(res.body).toMatchObject({ items: [], total: 0 });
  });

  it('a deleted (anonymised) actor shows as "Deleted user"; a job row has actor null', async () => {
    await audit(TEST_ORG_ID, [
      { actorId: employee.id, at: new Date('2026-12-01T09:00:00.000Z') },
      { actorId: null, action: 'workspace.purged', at: new Date('2026-12-02T09:00:00.000Z') },
    ]);
    await db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
      await anonymiseUser(tx, employee.id, 'x', new Date('2026-12-02T10:00:00.000Z'));
    });
    const res = await get(BASE).expect(200);
    expect(res.body.items[0].actor).toBeNull();
    expect(res.body.items[1].actor).toMatchObject({ id: employee.id, fullName: 'Deleted user' });
  });

  it('from after to answers 400 VALIDATION_FAILED at path "from"', async () => {
    const res = await get(`${BASE}?from=2026-12-05&to=2026-12-01`).expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'from' }] });
  });
});
