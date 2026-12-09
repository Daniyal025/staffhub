import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const QUEUE = '/api/v1/admin/helpdesk/tickets';
const NOW = '2026-12-09T09:00:00.000Z';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const db = getTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let admin2: UserRow;
let retired: UserRow;
let erin: UserRow;
let colin: UserRow;
let itId: string;
let hrId: string;
let oldId: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  admin2 = (await createUser(db, { role: 'admin', fullName: 'Bea Admin' })).user;
  retired = (await createUser(db, { role: 'admin', fullName: 'Ret Admin', isActive: false })).user;
  erin = (await createUser(db, { fullName: 'Erin' })).user;
  colin = (await createUser(db, { fullName: 'Colin' })).user;
  const { rows } = await scoped.query<{ id: string; name: string }>(
    `insert into ticket_categories (name, position, is_active)
     values ('IT', 0, true), ('HR', 1, true), ('Old', 2, false) returning id, name`,
  );
  const id = (name: string) => rows.find((r) => r.name === name)!.id;
  itId = id('IT');
  hrId = id('HR');
  oldId = id('Old');
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = admin) => request(app).get(url).set(as(user));
/** Each write happens a second after the last, so timeline and notification order is defined. */
const patch = (id: string, body: object, user: UserRow = admin) => {
  clock.advance(1000);
  return request(app).patch(`${QUEUE}/${id}`).set(as(user)).send(body);
};

interface TicketBody {
  id: string;
  reference: string;
  subject: string;
  status: string;
  priority: string;
  category: { id: string; name: string };
  assignee: { id: string } | null;
  dueAt: string;
  resolvedAt: string | null;
  createdAt: string;
}

async function raise(
  subject: string,
  extra: Record<string, unknown> = {},
  user: UserRow = erin,
): Promise<TicketBody> {
  const res = await request(app)
    .post('/api/v1/helpdesk/tickets')
    .set(as(user))
    .send({ categoryId: itId, subject, description: `${subject} details`, ...extra })
    .expect(201);
  clock.advance(1000);
  return res.body as TicketBody;
}

const subjects = async (query = ''): Promise<string[]> => {
  const res = await get(`${QUEUE}${query}`).expect(200);
  return (res.body as { items: TicketBody[] }).items.map((t) => t.subject);
};

async function eventsOf(ticketId: string): Promise<[string, string | null, string | null][]> {
  const { rows } = await scoped.query<{ type: string; from_value: string; to_value: string }>(
    `select type, from_value, to_value from ticket_events where ticket_id = $1 order by created_at, id`,
    [ticketId],
  );
  return rows.map((r) => [r.type, r.from_value, r.to_value]);
}

async function notificationsOf(userId: string): Promise<{ type: string; title: string }[]> {
  const { rows } = await scoped.query<{ type: string; title: string }>(
    `select type, title from notifications where user_id = $1 order by created_at, id`,
    [userId],
  );
  return rows;
}

const auditCount = async (): Promise<number> =>
  (
    await scoped.query<{ n: number }>(
      `select count(*)::int as n from audit_log where action = 'ticket.updated'`,
    )
  ).rows[0]!.n;

describe('admin helpdesk queue', () => {
  it('the queue puts open and in-progress tickets first by due date, and filters by every field', async () => {
    const printer = await raise('Printer jams', { priority: 'low' });
    clock.advance(MINUTE);
    const vpn = await raise('VPN down', { priority: 'urgent', categoryId: hrId });
    clock.advance(MINUTE);
    const chair = await raise('Broken chair');
    clock.advance(MINUTE);
    const badge = await raise('Badge reader', { priority: 'high' }, colin);
    await scoped.query(`update tickets set status = 'resolved' where id = $1`, [chair.id]);
    await scoped.query(`update tickets set assignee_id = $2 where id = $1`, [badge.id, admin.id]);

    expect(await subjects()).toEqual(['VPN down', 'Badge reader', 'Printer jams', 'Broken chair']);
    expect(await subjects('?status=resolved')).toEqual(['Broken chair']);
    expect(await subjects('?priority=urgent')).toEqual(['VPN down']);
    expect(await subjects(`?categoryId=${hrId}`)).toEqual(['VPN down']);
    expect(await subjects(`?assigneeId=${admin.id}`)).toEqual(['Badge reader']);
    expect(await subjects('?unassigned=true')).toEqual([
      'VPN down',
      'Printer jams',
      'Broken chair',
    ]);
    expect(await subjects('?unassigned=false')).toEqual(['Badge reader']);
    clock.advance(5 * HOUR);
    expect(await subjects('?overdue=true')).toEqual(['VPN down']);
    expect(await subjects('?overdue=false')).toEqual([
      'Badge reader',
      'Printer jams',
      'Broken chair',
    ]);
    await get(`${QUEUE}?overdue=yes`).expect(400);
    expect([printer.reference, vpn.reference]).toEqual(['HD-1001', 'HD-1002']);
  });

  it('q finds a ticket by words in its subject and by HD-1001 or hd1001', async () => {
    await raise('Printer jams');
    await raise('VPN down');
    expect(await subjects('?q=printer')).toEqual(['Printer jams']);
    expect(await subjects('?q=detail')).toEqual(['Printer jams', 'VPN down']);
    expect(await subjects('?q=HD-1002')).toEqual(['VPN down']);
    expect(await subjects('?q=hd1001')).toEqual(['Printer jams']);
    expect(await subjects('?q=%21%21')).toEqual([]);
  });

  it('an admin moves a ticket open → in_progress → resolved → closed, each step an event, and closed → open answers 409', async () => {
    const t = await raise('Printer jams');
    await patch(t.id, { status: 'closed' }).expect(409);
    for (const status of ['in_progress', 'resolved', 'closed']) {
      const res = await patch(t.id, { status }).expect(200);
      expect((res.body as TicketBody).status).toBe(status);
    }
    const res = await patch(t.id, { status: 'open' }).expect(409);
    expect(res.body).toMatchObject({ code: 'TICKET_INVALID_TRANSITION' });
    expect(await eventsOf(t.id)).toEqual([
      ['created', null, 'medium'],
      ['status_changed', 'open', 'in_progress'],
      ['status_changed', 'in_progress', 'resolved'],
      ['status_changed', 'resolved', 'closed'],
    ]);
  });

  it('resolved sets resolvedAt and reopening clears it', async () => {
    const t = await raise('Printer jams');
    clock.advance(HOUR);
    const resolved = (await patch(t.id, { status: 'resolved' }).expect(200)).body as TicketBody;
    expect(resolved.resolvedAt).toBe(clock.now().toISOString());
    const reopened = (await patch(t.id, { status: 'open' }).expect(200)).body as TicketBody;
    expect(reopened.resolvedAt).toBeNull();
  });

  it('raising the priority to urgent recomputes dueAt from createdAt', async () => {
    const t = await raise('Printer jams');
    expect(t.dueAt).toBe('2026-12-12T09:00:00.000Z');
    clock.advance(HOUR);
    const res = await patch(t.id, { priority: 'urgent' }).expect(200);
    expect((res.body as TicketBody).dueAt).toBe('2026-12-09T13:00:00.000Z');
    expect(await eventsOf(t.id)).toContainEqual(['priority_changed', 'medium', 'urgent']);
  });

  it('assigning an employee or an inactive admin answers 422; assigning an admin notifies them, and assigning yourself does not', async () => {
    const t = await raise('Printer jams');
    for (const assigneeId of [colin.id, retired.id, '00000000-0000-4000-8000-000000000099']) {
      const res = await patch(t.id, { assigneeId }).expect(422);
      expect(res.body).toMatchObject({ errors: [expect.objectContaining({ path: 'assigneeId' })] });
    }
    const assigned = (await patch(t.id, { assigneeId: admin2.id }).expect(200)).body as TicketBody;
    expect(assigned.assignee?.id).toBe(admin2.id);
    expect(await notificationsOf(admin2.id)).toEqual([
      { type: 'ticket.assigned', title: 'HD-1001 was assigned to you' },
    ]);
    await patch(t.id, { assigneeId: admin.id }).expect(200);
    expect(await notificationsOf(admin.id)).toEqual([]);
    const cleared = (await patch(t.id, { assigneeId: null }).expect(200)).body as TicketBody;
    expect(cleared.assignee).toBeNull();
    expect(await eventsOf(t.id)).toEqual([
      ['created', null, 'medium'],
      ['assigned', null, admin2.id],
      ['assigned', admin2.id, admin.id],
      ['assigned', admin.id, null],
    ]);
  });

  it('an inactive or unknown category answers 422 at categoryId; a change writes an event', async () => {
    const t = await raise('Printer jams');
    await patch(t.id, { categoryId: oldId }).expect(422);
    const res = await patch(t.id, { categoryId: hrId }).expect(200);
    expect((res.body as TicketBody).category).toEqual({ id: hrId, name: 'HR' });
    expect(await eventsOf(t.id)).toContainEqual(['category_changed', itId, hrId]);
  });

  it('a status change notifies the requester, but not when the requester is the admin who changed it', async () => {
    const t = await raise('Printer jams');
    await patch(t.id, { status: 'resolved' }).expect(200);
    expect(await notificationsOf(erin.id)).toEqual([
      { type: 'ticket.status_changed', title: 'HD-1001 is now resolved' },
    ]);
    await patch(t.id, { status: 'open' }).expect(200);
    await patch(t.id, { status: 'in_progress' }).expect(200);
    expect((await notificationsOf(erin.id)).map((n) => n.title)).toEqual([
      'HD-1001 is now resolved',
      'HD-1001 is now open',
      'HD-1001 is now in progress',
    ]);

    const own = await raise('Own ticket', {}, admin);
    await patch(own.id, { status: 'in_progress' }).expect(200);
    expect(await notificationsOf(admin.id)).toEqual([]);
  });

  it('one PATCH changing two fields writes two events and one audit row', async () => {
    const t = await raise('Printer jams');
    await patch(t.id, { status: 'in_progress', priority: 'high' }).expect(200);
    expect((await eventsOf(t.id)).map((e) => e[0])).toEqual(
      expect.arrayContaining(['created', 'status_changed', 'priority_changed']),
    );
    expect(await eventsOf(t.id)).toHaveLength(3);
    expect(await auditCount()).toBe(1);
  });

  it('an unchanged PATCH writes no event and no audit row', async () => {
    const t = await raise('Printer jams');
    await patch(t.id, {}).expect(200);
    await patch(t.id, {
      status: 'open',
      priority: 'medium',
      categoryId: itId,
      assigneeId: null,
    }).expect(200);
    expect(await eventsOf(t.id)).toHaveLength(1);
    expect(await auditCount()).toBe(0);
    await patch('00000000-0000-4000-8000-000000000099', { status: 'resolved' }).expect(404);
  });

  it('an employee gets 403 on the queue', async () => {
    const t = await raise('Printer jams');
    await get(QUEUE, erin).expect(403);
    await patch(t.id, { status: 'resolved' }, erin).expect(403);
  });
});
