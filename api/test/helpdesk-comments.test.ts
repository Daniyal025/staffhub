import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/helpdesk/tickets';
const NOW = '2026-12-09T09:00:00.000Z';

const db = getTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let ada: UserRow;
let bea: UserRow;
let erin: UserRow;
let colin: UserRow;
let itId: string;
let hrId: string;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  ada = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  bea = (await createUser(db, { role: 'admin', fullName: 'Bea Admin' })).user;
  erin = (await createUser(db, { fullName: 'Erin' })).user;
  colin = (await createUser(db, { fullName: 'Colin' })).user;
  const { rows } = await scoped.query<{ id: string; name: string }>(
    `insert into ticket_categories (name, position) values ('IT', 0), ('HR', 1) returning id, name`,
  );
  itId = rows.find((r) => r.name === 'IT')!.id;
  hrId = rows.find((r) => r.name === 'HR')!.id;
});

/** Each write happens a second after the last, so lists and notifications have a defined order. */
const tick = (): void => {
  clock.advance(1000);
};
const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = erin) => request(app).get(url).set(as(user));
const post = (url: string, body: object | undefined, user: UserRow = erin) => {
  tick();
  const req = request(app).post(url).set(as(user));
  return body === undefined ? req : req.send(body);
};

interface TicketBody {
  id: string;
  status: string;
  satisfaction: number | null;
  ratedAt: string | null;
  resolvedAt: string | null;
  canReopen: boolean;
  canClose: boolean;
  canRate: boolean;
  canComment: boolean;
}

interface CommentBody {
  id: string;
  author: { id: string; fullName: string } | null;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

async function raise(user: UserRow = erin): Promise<TicketBody> {
  const res = await post(
    BASE,
    { categoryId: itId, subject: 'Printer', description: 'Jams' },
    user,
  ).expect(201);
  return res.body as TicketBody;
}

const setStatus = (id: string, status: string) =>
  scoped.query(
    `update tickets set status = $2, resolved_at = case when $2 in ('resolved', 'closed') then $3::timestamptz end
      where id = $1`,
    [id, status, NOW],
  );

const comment = (id: string, body: string, user: UserRow, isInternal?: boolean) =>
  post(`${BASE}/${id}/comments`, isInternal === undefined ? { body } : { body, isInternal }, user);

async function notes(userId: string): Promise<{ type: string; title: string; body: string }[]> {
  const { rows } = await scoped.query<{ type: string; title: string; body: string }>(
    `select type, title, body from notifications where user_id = $1 order by created_at, id`,
    [userId],
  );
  return rows;
}

describe('ticket comments', () => {
  it('the requester and an admin comment; the requester never sees internal notes', async () => {
    const t = await raise();
    const mine = (await comment(t.id, 'Still broken', erin).expect(201)).body as CommentBody;
    expect(mine).toEqual({
      id: expect.any(String),
      author: expect.objectContaining({ id: erin.id, fullName: 'Erin' }),
      body: 'Still broken',
      isInternal: false,
      createdAt: clock.now().toISOString(),
    });
    await comment(t.id, 'Looking into it', ada).expect(201);
    await comment(t.id, 'Vendor case 123', ada, true).expect(201);

    const forErin = (await get(`${BASE}/${t.id}/comments`).expect(200)).body as {
      items: CommentBody[];
    };
    expect(forErin.items.map((c) => c.body)).toEqual(['Still broken', 'Looking into it']);
    const forAda = (await get(`${BASE}/${t.id}/comments`, ada).expect(200)).body as {
      items: CommentBody[];
    };
    expect(forAda.items.map((c) => [c.body, c.isInternal])).toEqual([
      ['Still broken', false],
      ['Looking into it', false],
      ['Vendor case 123', true],
    ]);
  });

  it('an employee sending isInternal answers 403 and stores nothing', async () => {
    const t = await raise();
    const res = await comment(t.id, 'Secret', erin, true).expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
    const { rows } = await scoped.query('select 1 from ticket_comments');
    expect(rows).toHaveLength(0);
  });

  it('a comment on a closed ticket answers 409 TICKET_CLOSED', async () => {
    const t = await raise();
    await setStatus(t.id, 'closed');
    const res = await comment(t.id, 'Hello?', erin).expect(409);
    expect(res.body).toMatchObject({ code: 'TICKET_CLOSED' });
    await comment(t.id, 'x'.repeat(5001), erin).expect(400);
  });

  it("a public reply notifies the requester, and a requester's comment notifies the assignee; an internal note never notifies the requester", async () => {
    const t = await raise();
    await scoped.query('update tickets set assignee_id = $2 where id = $1', [t.id, bea.id]);

    await comment(t.id, 'Looking into it', ada).expect(201);
    expect(await notes(erin.id)).toEqual([
      { type: 'ticket.commented', title: 'New reply on HD-1001', body: 'Looking into it' },
    ]);
    expect(await notes(bea.id)).toEqual([
      { type: 'ticket.commented', title: 'New comment on HD-1001', body: 'Looking into it' },
    ]);

    await comment(t.id, 'Thanks', erin).expect(201);
    await comment(t.id, 'x'.repeat(300), ada, true).expect(201);
    expect(await notes(erin.id)).toHaveLength(1);
    const forBea = await notes(bea.id);
    expect(forBea.map((n) => n.body)).toEqual(['Looking into it', 'Thanks', 'x'.repeat(200)]);

    await comment(t.id, 'Mine now', bea).expect(201);
    expect(await notes(bea.id)).toHaveLength(3);
    expect(await notes(erin.id)).toHaveLength(2);
    expect(await notes(ada.id)).toEqual([]);
  });

  it('the timeline lists created, assigned and status changes with names, oldest first', async () => {
    const t = await raise();
    const admin = (body: object) => {
      tick();
      return request(app)
        .patch(`/api/v1/admin/helpdesk/tickets/${t.id}`)
        .set(as(ada))
        .send(body)
        .expect(200);
    };
    await admin({ assigneeId: bea.id });
    await admin({ status: 'in_progress' });
    await admin({ categoryId: hrId });
    await scoped.query(`update ticket_categories set name = 'Hardware' where id = $1`, [itId]);

    const res = await get(`${BASE}/${t.id}/events`).expect(200);
    const items = (res.body as { items: Record<string, unknown>[] }).items;
    expect(
      items.map((e) => [
        e.type,
        (e.actor as { fullName: string } | null)?.fullName ?? null,
        e.from,
        e.to,
      ]),
    ).toEqual([
      ['created', 'Erin', null, 'medium'],
      ['assigned', 'Ada Admin', null, 'Bea Admin'],
      ['status_changed', 'Ada Admin', 'open', 'in_progress'],
      ['category_changed', 'Ada Admin', 'Hardware', 'HR'],
    ]);
    await get(`${BASE}/${t.id}/events`, colin).expect(404);
  });

  it('the requester reopens a resolved ticket and closes another; from open both answer 409', async () => {
    const first = await raise();
    const second = await raise();
    await post(`${BASE}/${first.id}/reopen`, undefined).expect(409);
    await post(`${BASE}/${first.id}/close`, undefined).expect(409);
    await setStatus(first.id, 'in_progress');
    await post(`${BASE}/${first.id}/reopen`, undefined).expect(409);
    await post(`${BASE}/${first.id}/close`, undefined).expect(409);
    await setStatus(first.id, 'resolved');
    await setStatus(second.id, 'resolved');
    await scoped.query('update tickets set assignee_id = $2 where id = $1', [first.id, bea.id]);

    const reopened = (await post(`${BASE}/${first.id}/reopen`, undefined).expect(200))
      .body as TicketBody;
    expect(reopened).toMatchObject({ status: 'open', resolvedAt: null });
    expect(await notes(bea.id)).toEqual([
      { type: 'ticket.status_changed', title: 'HD-1001 is now open', body: 'Printer' },
    ]);
    const closed = (await post(`${BASE}/${second.id}/close`, undefined).expect(200))
      .body as TicketBody;
    expect(closed).toMatchObject({ status: 'closed', resolvedAt: NOW, canComment: false });
    expect(await notes(erin.id)).toEqual([]);
    const { rows } = await scoped.query<{ from_value: string; to_value: string }>(
      `select from_value, to_value from ticket_events where type = 'status_changed' order by created_at`,
    );
    expect(rows).toEqual([
      { from_value: 'resolved', to_value: 'open' },
      { from_value: 'resolved', to_value: 'closed' },
    ]);
  });

  it('rating works once on a resolved ticket: 1..5, then 409 TICKET_ALREADY_RATED; 0 or 6 answers 400; rating an open ticket answers 409', async () => {
    const t = await raise();
    await post(`${BASE}/${t.id}/rating`, { rating: 4 }).expect(409);
    await setStatus(t.id, 'resolved');
    await post(`${BASE}/${t.id}/rating`, { rating: 0 }).expect(400);
    await post(`${BASE}/${t.id}/rating`, { rating: 6 }).expect(400);
    await post(`${BASE}/${t.id}/rating`, { rating: 4.5 }).expect(400);
    const rated = (await post(`${BASE}/${t.id}/rating`, { rating: 5 }).expect(200))
      .body as TicketBody;
    expect(rated).toMatchObject({
      satisfaction: 5,
      ratedAt: clock.now().toISOString(),
      canRate: false,
    });
    const again = await post(`${BASE}/${t.id}/rating`, { rating: 3 }).expect(409);
    expect(again.body).toMatchObject({ code: 'TICKET_ALREADY_RATED' });
    const { rows } = await scoped.query<{ to_value: string }>(
      `select to_value from ticket_events where type = 'rated'`,
    );
    expect(rows).toEqual([{ to_value: '5' }]);

    const closed = await raise();
    await setStatus(closed.id, 'closed');
    await post(`${BASE}/${closed.id}/rating`, { rating: 2 }).expect(200);
  });

  it('an admin who is not the requester gets 403 on reopen, close and rating; a colleague gets 404', async () => {
    const t = await raise();
    await setStatus(t.id, 'resolved');
    for (const action of ['reopen', 'close']) {
      await post(`${BASE}/${t.id}/${action}`, undefined, ada).expect(403);
      await post(`${BASE}/${t.id}/${action}`, undefined, colin).expect(404);
    }
    await post(`${BASE}/${t.id}/rating`, { rating: 5 }, ada).expect(403);
    await post(`${BASE}/${t.id}/rating`, { rating: 5 }, colin).expect(404);
    await comment(t.id, 'Nosy', colin).expect(404);
    await get(`${BASE}/${t.id}/comments`, colin).expect(404);
  });

  it("the view's flags match: canRate only for the requester of an unrated resolved or closed ticket", async () => {
    const t = await raise();
    let view = (await get(`${BASE}/${t.id}`).expect(200)).body as TicketBody;
    expect(view).toMatchObject({ canReopen: false, canClose: false, canRate: false });
    await setStatus(t.id, 'resolved');
    view = (await get(`${BASE}/${t.id}`).expect(200)).body as TicketBody;
    expect(view).toMatchObject({ canReopen: true, canClose: true, canRate: true });
    const forAda = (await get(`${BASE}/${t.id}`, ada).expect(200)).body as TicketBody;
    expect(forAda).toMatchObject({ canReopen: false, canClose: false, canRate: false });
    await setStatus(t.id, 'closed');
    view = (await get(`${BASE}/${t.id}`).expect(200)).body as TicketBody;
    expect(view).toMatchObject({ canReopen: false, canClose: false, canRate: true });
  });
});
