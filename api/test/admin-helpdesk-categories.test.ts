import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/admin/helpdesk/categories';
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
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test' })).user;
  employee = (await createUser(db, { email: 'erin@staffhub.test' })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = admin) => request(app).get(url).set(as(user));
const post = (url: string, body: object, user: UserRow = admin) =>
  request(app).post(url).set(as(user)).send(body);
const patch = (url: string, body: object, user: UserRow = admin) =>
  request(app).patch(url).set(as(user)).send(body);
const del = (url: string, user: UserRow = admin) => request(app).delete(url).set(as(user));

interface CategoryBody {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: string;
}

async function create(name: string, position?: number): Promise<CategoryBody> {
  const res = await post(BASE, position === undefined ? { name } : { name, position }).expect(201);
  return res.body as CategoryBody;
}

async function auditActions(): Promise<string[]> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ action: string }>(
      `select action from audit_log where entity_type = 'ticket_category' order by at, id`,
    );
  // Rows written at one clock time have no order between them; compare them as a sorted list.
  return rows.map((r) => r.action).sort();
}

describe('admin helpdesk categories', () => {
  it('creates, lists in order, renames, reorders and deactivates, auditing each write', async () => {
    const it = await create('IT');
    expect(it).toEqual({
      id: expect.any(String),
      name: 'IT',
      position: 0,
      isActive: true,
      createdAt: NOW,
    });
    const hr = await create('HR');
    expect(hr.position).toBe(1);
    const finance = await create('Finance', 0);

    let list = await get(BASE).expect(200);
    expect((list.body as { items: CategoryBody[] }).items.map((c) => c.name)).toEqual([
      'Finance',
      'IT',
      'HR',
    ]);

    await patch(`${BASE}/${hr.id}`, { name: 'People', position: -1 }).expect(200);
    const off = await patch(`${BASE}/${finance.id}`, { isActive: false }).expect(200);
    expect((off.body as CategoryBody).isActive).toBe(false);

    list = await get(BASE).expect(200);
    expect((list.body as { items: CategoryBody[] }).items.map((c) => [c.name, c.isActive])).toEqual(
      [
        ['People', true],
        ['Finance', false],
        ['IT', true],
      ],
    );
    expect(await auditActions()).toEqual([
      'ticket_category.created',
      'ticket_category.created',
      'ticket_category.created',
      'ticket_category.updated',
      'ticket_category.updated',
    ]);
  });

  it('an unchanged PATCH writes no audit row', async () => {
    const it = await create('IT');
    await patch(`${BASE}/${it.id}`, { name: 'IT', position: 0 }).expect(200);
    expect(await auditActions()).toEqual(['ticket_category.created']);
  });

  it('a duplicate name in another case answers 409 TICKET_CATEGORY_EXISTS', async () => {
    const it = await create('IT');
    const hr = await create('HR');
    const dup = await post(BASE, { name: 'it' }).expect(409);
    expect(dup.body).toMatchObject({ code: 'TICKET_CATEGORY_EXISTS' });
    await patch(`${BASE}/${hr.id}`, { name: 'It' }).expect(409);
    await patch(`${BASE}/${it.id}`, { name: 'it' }).expect(200);
  });

  it('a category with a ticket cannot be deleted; one without tickets can', async () => {
    const it = await create('IT');
    const hr = await create('HR');
    await db.forOrg(TEST_ORG_ID).query(
      `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at)
         values (1001, $1, $2, 'low', 'S', 'D', now())`,
      [employee.id, it.id],
    );
    const res = await del(`${BASE}/${it.id}`).expect(409);
    expect(res.body).toMatchObject({ code: 'TICKET_CATEGORY_IN_USE' });
    await del(`${BASE}/${hr.id}`).expect(204);
    await del(`${BASE}/${hr.id}`).expect(404);
    expect(await auditActions()).toEqual([
      'ticket_category.created',
      'ticket_category.created',
      'ticket_category.deleted',
    ]);
  });

  it('validates names and answers 404 for an unknown id', async () => {
    await post(BASE, { name: '' }).expect(400);
    await post(BASE, { name: 'x'.repeat(61) }).expect(400);
    await patch(`${BASE}/00000000-0000-4000-8000-000000000099`, { name: 'X' }).expect(404);
    await patch(`${BASE}/not-a-uuid`, { name: 'X' }).expect(400);
  });

  it('an employee gets 403', async () => {
    await get(BASE, employee).expect(403);
    await post(BASE, { name: 'IT' }, employee).expect(403);
  });
});
