import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/helpdesk';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let erin: UserRow;
let colin: UserRow;
let itId: string;
let hrId: string;
let retiredId: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test', fullName: 'Ada' }))
    .user;
  erin = (await createUser(db, { email: 'erin@staffhub.test', fullName: 'Erin' })).user;
  colin = (await createUser(db, { email: 'colin@staffhub.test', fullName: 'Colin' })).user;
  const { rows } = await db.forOrg(TEST_ORG_ID).query<{ id: string; name: string }>(
    `insert into ticket_categories (name, position, is_active)
     values ('IT', 1, true), ('HR', 0, true), ('Retired', 2, false) returning id, name`,
  );
  const id = (name: string) => rows.find((r) => r.name === name)!.id;
  itId = id('IT');
  hrId = id('HR');
  retiredId = id('Retired');
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = erin) => request(app).get(url).set(as(user));
const post = (url: string, body: object, user: UserRow = erin) =>
  request(app).post(url).set(as(user)).send(body);

interface TicketBody {
  id: string;
  reference: string;
  subject: string;
  description?: string;
  category: { id: string; name: string };
  priority: string;
  status: string;
  requester: { id: string; fullName: string };
  assignee: unknown;
  dueAt: string;
  isOverdue: boolean;
  resolvedAt: string | null;
  satisfaction: number | null;
  ratedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canComment: boolean;
  canReopen: boolean;
  canClose: boolean;
  canRate: boolean;
  canManage: boolean;
}

const raise = async (body: Record<string, unknown> = {}, user: UserRow = erin) =>
  (
    await post(
      `${BASE}/tickets`,
      { categoryId: itId, subject: 'Printer jams', description: 'Floor 2 printer', ...body },
      user,
    ).expect(201)
  ).body as TicketBody;

describe('employee tickets', () => {
  it('a new ticket gets HD-1001, the medium SLA and a created event', async () => {
    const ticket = await raise();
    expect(ticket).toEqual({
      id: expect.any(String),
      reference: 'HD-1001',
      subject: 'Printer jams',
      description: 'Floor 2 printer',
      category: { id: itId, name: 'IT' },
      priority: 'medium',
      status: 'open',
      requester: expect.objectContaining({ id: erin.id, fullName: 'Erin' }),
      assignee: null,
      dueAt: '2026-12-12T09:00:00.000Z',
      isOverdue: false,
      resolvedAt: null,
      satisfaction: null,
      ratedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      canComment: true,
      canReopen: false,
      canClose: false,
      canRate: false,
      canManage: false,
    });
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ type: string; actor_id: string; to_value: string }>(
        'select type, actor_id, to_value from ticket_events where ticket_id = $1',
        [ticket.id],
      );
    expect(rows).toEqual([{ type: 'created', actor_id: erin.id, to_value: 'medium' }]);
    const notes = await db
      .forOrg(TEST_ORG_ID)
      .query<{ n: number }>('select count(*)::int as n from notifications');
    expect(notes.rows[0]!.n).toBe(0);
  });

  it('an urgent ticket is due in 4 hours, and is overdue after that while open', async () => {
    const ticket = await raise({ priority: 'urgent' });
    expect(ticket.dueAt).toBe('2026-12-09T13:00:00.000Z');
    clock.advance(4 * 3_600_000 + 60_000);
    const later = (await get(`${BASE}/tickets/${ticket.id}`).expect(200)).body as TicketBody;
    expect(later.isOverdue).toBe(true);
  });

  it('two tickets created at once get consecutive numbers', async () => {
    const send = () =>
      post(`${BASE}/tickets`, { categoryId: itId, subject: 'S', description: 'D' });
    const [a, b] = await Promise.all([send(), send()]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const refs = [(a.body as TicketBody).reference, (b.body as TicketBody).reference].sort();
    expect(refs).toEqual(['HD-1001', 'HD-1002']);
  });

  it('an inactive or unknown category answers 422 at categoryId', async () => {
    for (const categoryId of [retiredId, '00000000-0000-4000-8000-000000000099']) {
      const res = await post(`${BASE}/tickets`, { categoryId, subject: 'S', description: 'D' });
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        errors: [expect.objectContaining({ path: 'categoryId' })],
      });
    }
  });

  it('subject over 200 or description over 5000 characters answers 400', async () => {
    await post(`${BASE}/tickets`, {
      categoryId: itId,
      subject: 'x'.repeat(201),
      description: 'D',
    }).expect(400);
    await post(`${BASE}/tickets`, {
      categoryId: itId,
      subject: 'S',
      description: 'x'.repeat(5001),
    }).expect(400);
    await post(`${BASE}/tickets`, { categoryId: itId, subject: ' ', description: 'D' }).expect(400);
    await post(`${BASE}/tickets`, {
      categoryId: itId,
      subject: 'S',
      description: 'D',
      priority: 'critical',
    }).expect(400);
  });

  it("the list shows only the caller's own tickets, newest first, filtered by status", async () => {
    const first = await raise({ subject: 'First' });
    clock.advance(60_000);
    const second = await raise({ subject: 'Second' });
    await raise({ subject: 'Colin' }, colin);
    await db
      .forOrg(TEST_ORG_ID)
      .query(`update tickets set status = 'in_progress' where id = $1`, [first.id]);

    const all = (await get(`${BASE}/tickets`).expect(200)).body as {
      items: TicketBody[];
      total: number;
    };
    expect(all.total).toBe(2);
    expect(all.items.map((t) => t.subject)).toEqual(['Second', 'First']);
    expect(all.items[0]).not.toHaveProperty('description');
    expect(all.items[0]!.id).toBe(second.id);

    const open = (await get(`${BASE}/tickets?status=open`).expect(200)).body as {
      items: TicketBody[];
    };
    expect(open.items.map((t) => t.subject)).toEqual(['Second']);
    await get(`${BASE}/tickets?status=nope`).expect(400);
  });

  it('the requester and an admin can read a ticket; a colleague gets 404', async () => {
    const ticket = await raise();
    await get(`${BASE}/tickets/${ticket.id}`).expect(200);
    const asAdmin = (await get(`${BASE}/tickets/${ticket.id}`, admin).expect(200))
      .body as TicketBody;
    expect(asAdmin.canManage).toBe(true);
    expect(asAdmin.canComment).toBe(true);
    const res = await get(`${BASE}/tickets/${ticket.id}`, colin).expect(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
    await get(`${BASE}/tickets/not-a-uuid`).expect(400);
  });

  it('categories lists active ones in position order', async () => {
    const res = await get(`${BASE}/categories`).expect(200);
    expect(res.body).toEqual({
      items: [
        { id: hrId, name: 'HR' },
        { id: itId, name: 'IT' },
      ],
    });
  });
});
