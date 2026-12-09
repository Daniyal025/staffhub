import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/admin/leave';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  admin = (
    await createUser(db, { role: 'admin', email: 'ada@staffhub.test', fullName: 'Ada Admin' })
  ).user;
  employee = (await createUser(db, { email: 'erin@staffhub.test', fullName: 'Erin Employee' }))
    .user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = admin) => request(app).get(url).set(as(user));
const post = (url: string, body: object, user: UserRow = admin) =>
  request(app).post(url).set(as(user)).send(body);
const patch = (url: string, body: object, user: UserRow = admin) =>
  request(app).patch(url).set(as(user)).send(body);
const put = (url: string, body: object, user: UserRow = admin) =>
  request(app).put(url).set(as(user)).send(body);
const del = (url: string, user: UserRow = admin) => request(app).delete(url).set(as(user));

interface TypeBody {
  id: string;
  name: string;
  defaultDays: number;
  tracksBalance: boolean;
  isPaid: boolean;
  colour: string;
  isActive: boolean;
}

async function createType(body: Record<string, unknown> = {}): Promise<TypeBody> {
  const res = await post(`${BASE}/types`, { name: 'Annual', defaultDays: 20, ...body }).expect(201);
  return res.body as TypeBody;
}

async function auditRows(action: string): Promise<{ entity_id: string; changes: unknown }[]> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ entity_id: string; changes: unknown }>(
      'select entity_id, changes from audit_log where action = $1 order by at, id',
      [action],
    );
  return rows;
}

describe('admin leave types', () => {
  it('creates, edits and lists leave types, and records each change', async () => {
    const annual = await createType();
    expect(annual).toEqual({
      id: expect.any(String),
      name: 'Annual',
      defaultDays: 20,
      tracksBalance: true,
      isPaid: true,
      colour: '#2563EB',
      isActive: true,
    });
    const unpaid = await createType({
      name: 'Unpaid',
      defaultDays: 0,
      tracksBalance: false,
      isPaid: false,
      colour: '#6B7280',
    });
    const edited = await patch(`${BASE}/types/${annual.id}`, {
      defaultDays: 22.5,
      name: 'Annual',
    }).expect(200);
    expect(edited.body).toMatchObject({ name: 'Annual', defaultDays: 22.5 });
    await patch(`${BASE}/types/${unpaid.id}`, { isActive: false }).expect(200);

    const list = await get(`${BASE}/types`).expect(200);
    expect((list.body as { items: TypeBody[] }).items.map((t) => [t.name, t.isActive])).toEqual([
      ['Annual', true],
      ['Unpaid', false],
    ]);

    expect((await auditRows('leave_type.created')).map((r) => r.entity_id).sort()).toEqual(
      [annual.id, unpaid.id].sort(),
    );
    const updates = await auditRows('leave_type.updated');
    expect(updates).toHaveLength(2);
    expect(updates).toEqual(
      expect.arrayContaining([
        {
          entity_id: annual.id,
          changes: { before: { defaultDays: 20 }, after: { defaultDays: 22.5 } },
        },
        {
          entity_id: unpaid.id,
          changes: { before: { isActive: true }, after: { isActive: false } },
        },
      ]),
    );
  });

  it('a second type with the same name in another case answers 409 LEAVE_TYPE_EXISTS', async () => {
    const annual = await createType();
    const sick = await createType({ name: 'Sick' });
    const res = await post(`${BASE}/types`, { name: 'ANNUAL' }).expect(409);
    expect(res.body).toMatchObject({ code: 'LEAVE_TYPE_EXISTS' });
    const renamed = await patch(`${BASE}/types/${sick.id}`, { name: 'annual' }).expect(409);
    expect(renamed.body).toMatchObject({ code: 'LEAVE_TYPE_EXISTS' });
    expect(annual.id).not.toBe(sick.id);
  });

  it('validates type fields', async () => {
    await post(`${BASE}/types`, { name: 'x'.repeat(61) }).expect(400);
    await post(`${BASE}/types`, { name: 'Odd', defaultDays: 2.3 }).expect(400);
    await post(`${BASE}/types`, { name: 'Odd', colour: 'blue' }).expect(400);
    await post(`${BASE}/types`, { name: '   ' }).expect(400);
    await post(`${BASE}/types`, { name: 'Odd', defaultDays: 366 }).expect(400);
  });

  it('deleting a type with a request answers 409 LEAVE_TYPE_IN_USE; a type with only entitlements is deleted with them', async () => {
    const used = await createType();
    const spare = await createType({ name: 'Study' });
    await db.forOrg(TEST_ORG_ID).query(
      `insert into leave_requests (user_id, leave_type_id, start_date, end_date, working_days)
       values ($1, $2, '2026-12-14', '2026-12-14', 1)`,
      [employee.id, used.id],
    );
    await put(`${BASE}/entitlements`, {
      userId: employee.id,
      leaveTypeId: spare.id,
      year: 2026,
      days: 3,
    }).expect(200);

    const res = await del(`${BASE}/types/${used.id}`).expect(409);
    expect(res.body).toMatchObject({ code: 'LEAVE_TYPE_IN_USE' });
    await del(`${BASE}/types/${spare.id}`).expect(204);
    await del(`${BASE}/types/${spare.id}`).expect(404);

    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>('select count(*)::int as n from leave_entitlements');
    expect(rows[0]!.n).toBe(0);
    expect((await auditRows('leave_type.deleted')).map((r) => r.entity_id)).toEqual([spare.id]);
  });
});

describe('admin public holidays', () => {
  it('holidays are listed by year, and a second holiday on one date answers 409 HOLIDAY_EXISTS', async () => {
    const boxing = await post(`${BASE}/holidays`, {
      date: '2026-12-26',
      name: 'Boxing Day',
    }).expect(201);
    await post(`${BASE}/holidays`, { date: '2026-12-25', name: 'Christmas Day' }).expect(201);
    await post(`${BASE}/holidays`, { date: '2027-01-01', name: "New Year's Day" }).expect(201);

    const thisYear = await get(`${BASE}/holidays`).expect(200);
    expect(thisYear.body).toEqual({
      items: [
        { id: expect.any(String), date: '2026-12-25', name: 'Christmas Day' },
        { id: boxing.body.id, date: '2026-12-26', name: 'Boxing Day' },
      ],
    });
    const nextYear = await get(`${BASE}/holidays?year=2027`).expect(200);
    expect((nextYear.body as { items: { name: string }[] }).items.map((h) => h.name)).toEqual([
      "New Year's Day",
    ]);

    const clash = await post(`${BASE}/holidays`, { date: '2026-12-25', name: 'Again' }).expect(409);
    expect(clash.body).toMatchObject({ code: 'HOLIDAY_EXISTS' });
    const moved = await patch(`${BASE}/holidays/${boxing.body.id as string}`, {
      date: '2026-12-25',
    }).expect(409);
    expect(moved.body).toMatchObject({ code: 'HOLIDAY_EXISTS' });

    await patch(`${BASE}/holidays/${boxing.body.id as string}`, { name: 'St Stephen' }).expect(200);
    await post(`${BASE}/holidays`, { date: '2026-02-30', name: 'Nope' }).expect(400);
    await del(`${BASE}/holidays/${boxing.body.id as string}`).expect(204);
    await del(`${BASE}/holidays/${boxing.body.id as string}`).expect(404);

    expect((await auditRows('public_holiday.created')).length).toBe(3);
    expect((await auditRows('public_holiday.updated')).length).toBe(1);
    expect((await auditRows('public_holiday.deleted')).length).toBe(1);
  });
});

describe('admin leave entitlements', () => {
  it('PUT entitlements creates then updates one row and records the change from and to', async () => {
    const annual = await createType();
    const first = await put(`${BASE}/entitlements`, {
      userId: employee.id,
      leaveTypeId: annual.id,
      year: 2026,
      days: 25,
    }).expect(200);
    expect(first.body).toEqual({
      id: expect.any(String),
      user: { id: employee.id, fullName: 'Erin Employee', jobTitle: '', avatarUrl: null },
      leaveType: { id: annual.id, name: 'Annual', colour: '#2563EB', isPaid: true },
      year: 2026,
      days: 25,
    });
    const second = await put(`${BASE}/entitlements`, {
      userId: employee.id,
      leaveTypeId: annual.id,
      year: 2026,
      days: 27.5,
    }).expect(200);
    expect(second.body).toMatchObject({ id: first.body.id, days: 27.5 });

    const list = await get(`${BASE}/entitlements?year=2026`).expect(200);
    expect(list.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });

    const audits = await auditRows('leave_entitlement.set');
    expect(audits).toHaveLength(2);
    expect(audits.map((r) => r.changes)).toEqual(
      expect.arrayContaining([
        { userId: employee.id, leaveTypeId: annual.id, year: 2026, days: { from: null, to: 25 } },
        { userId: employee.id, leaveTypeId: annual.id, year: 2026, days: { from: 25, to: 27.5 } },
      ]),
    );
  });

  it("an entitlement for another workspace's user or an unknown type answers 422 at that path", async () => {
    const annual = await createType();
    const other = await createOrg({ slug: 'other-org' });
    const { user: stranger } = await createUser(db, {
      orgId: other.id,
      email: 'stranger@other.test',
    });
    const byUser = await put(`${BASE}/entitlements`, {
      userId: stranger.id,
      leaveTypeId: annual.id,
      year: 2026,
      days: 5,
    }).expect(422);
    expect(byUser.body).toMatchObject({ errors: [{ path: 'userId' }] });
    const byType = await put(`${BASE}/entitlements`, {
      userId: employee.id,
      leaveTypeId: '00000000-0000-4000-8000-00000000ffff',
      year: 2026,
      days: 5,
    }).expect(422);
    expect(byType.body).toMatchObject({ errors: [{ path: 'leaveTypeId' }] });
  });

  it('deleting an entitlement falls back to the type default', async () => {
    const annual = await createType();
    const set = await put(`${BASE}/entitlements`, {
      userId: employee.id,
      leaveTypeId: annual.id,
      year: 2026,
      days: 25,
    }).expect(200);
    const entitled = async (): Promise<number> => {
      const { rows } = await db.forOrg(TEST_ORG_ID).query<{ entitled: number }>(
        `select entitled::float8 as entitled from leave_balances(2026)
            where user_id = $1 and leave_type_id = $2`,
        [employee.id, annual.id],
      );
      return rows[0]!.entitled;
    };
    expect(await entitled()).toBe(25);
    await del(`${BASE}/entitlements/${set.body.id as string}`).expect(204);
    expect(await entitled()).toBe(20);
    await del(`${BASE}/entitlements/${set.body.id as string}`).expect(404);
    expect((await auditRows('leave_entitlement.removed')).length).toBe(1);
  });
});

describe('admin leave guard', () => {
  it('an employee gets 403 on every admin leave route', async () => {
    const id = '00000000-0000-4000-8000-00000000ffff';
    const calls = [
      get(`${BASE}/types`, employee),
      post(`${BASE}/types`, { name: 'X' }, employee),
      patch(`${BASE}/types/${id}`, { name: 'X' }, employee),
      del(`${BASE}/types/${id}`, employee),
      get(`${BASE}/holidays`, employee),
      post(`${BASE}/holidays`, { date: '2026-12-25', name: 'X' }, employee),
      patch(`${BASE}/holidays/${id}`, { name: 'X' }, employee),
      del(`${BASE}/holidays/${id}`, employee),
      get(`${BASE}/entitlements`, employee),
      put(`${BASE}/entitlements`, { userId: id, leaveTypeId: id, year: 2026, days: 1 }, employee),
      del(`${BASE}/entitlements/${id}`, employee),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
  });
});
