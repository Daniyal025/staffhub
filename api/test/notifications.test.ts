import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { notify } from '../src/modules/notifications/notify';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const BASE = '/api/v1/notifications';
const NOW = '2026-12-10T09:00:00.000Z';

const titles = (body: unknown): string[] =>
  (body as { items: { title: string }[] }).items.map((n) => n.title);

const db = getTestDb();

let clock: FixedClock;
let app: Express;
let me: UserRow;
let other: UserRow;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  me = (await createUser(db, { email: 'me@staffhub.test', fullName: 'Mia Me' })).user;
  other = (await createUser(db, { email: 'other@staffhub.test', fullName: 'Otto Other' })).user;
});

const auth = (user: UserRow) => bearerFor(user, clock.now());

/** Inserts a notification for the user at the given minute past NOW, optionally already read. */
async function seed(user: UserRow, title: string, minute: number, read = false): Promise<string> {
  const at = new Date(Date.parse(NOW) + minute * 60_000);
  const { rows } = await db.forOrg(TEST_ORG_ID).query<{ id: string }>(
    `insert into notifications (user_id, type, title, body, link, read_at, created_at)
       values ($1, 'announcement.published', $2, 'Body', '/posts/x', $3, $4) returning id`,
    [user.id, title, read ? at : null, at],
  );
  return rows[0]!.id;
}

async function countFor(user: UserRow): Promise<number> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ n: number }>('select count(*)::int as n from notifications where user_id = $1', [
      user.id,
    ]);
  return rows[0]!.n;
}

async function readAtOf(id: string): Promise<Date | null> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ read_at: Date | null }>('select read_at from notifications where id = $1', [id]);
  return rows[0]!.read_at;
}

describe('notify', () => {
  it('notify inserts one row per distinct user and returns the count', async () => {
    const inserted = await db.forOrg(TEST_ORG_ID).withTransaction((tx) =>
      notify(
        tx,
        {
          userIds: [me.id, me.id, other.id],
          type: 'announcement.published',
          title: 'Fire drill',
          body: 'Friday at ten',
          link: '/posts/abc',
        },
        clock.now(),
      ),
    );
    expect(inserted).toBe(2);
    expect(await countFor(me)).toBe(1);
    expect(await countFor(other)).toBe(1);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ title: string; body: string; link: string; created_at: Date; read_at: Date | null }>(
        'select title, body, link, created_at, read_at from notifications where user_id = $1',
        [me.id],
      );
    expect(rows[0]).toEqual({
      title: 'Fire drill',
      body: 'Friday at ten',
      link: '/posts/abc',
      created_at: new Date(NOW),
      read_at: null,
    });
  });

  it('notify with no users inserts nothing', async () => {
    const inserted = await db
      .forOrg(TEST_ORG_ID)
      .withTransaction((tx) =>
        notify(tx, { userIds: [], type: 'announcement.published', title: 'X' }, clock.now()),
      );
    expect(inserted).toBe(0);
    expect(await countFor(me)).toBe(0);
  });
});

describe('GET /api/v1/notifications', () => {
  it("lists only the caller's notifications, newest first, and filters unread", async () => {
    await seed(me, 'First', 1, true);
    await seed(me, 'Second', 2);
    await seed(me, 'Third', 3);
    await seed(other, 'Not mine', 4);

    const all = await request(app).get(BASE).set(auth(me)).expect(200);
    expect(all.body).toMatchObject({ page: 1, pageSize: 20, total: 3 });
    expect(titles(all.body)).toEqual(['Third', 'Second', 'First']);
    expect(all.body.items[2]).toEqual({
      id: expect.any(String),
      type: 'announcement.published',
      title: 'First',
      body: 'Body',
      link: '/posts/x',
      readAt: '2026-12-10T09:01:00.000Z',
      createdAt: '2026-12-10T09:01:00.000Z',
    });

    const unread = await request(app).get(BASE).query({ unread: 'true' }).set(auth(me)).expect(200);
    expect(unread.body.total).toBe(2);
    expect(titles(unread.body)).toEqual(['Third', 'Second']);
  });

  it("unread-count counts only the caller's unread notifications", async () => {
    await seed(me, 'Read', 1, true);
    await seed(me, 'Unread', 2);
    await seed(other, 'Other unread', 3);
    const res = await request(app).get(`${BASE}/unread-count`).set(auth(me)).expect(200);
    expect(res.body).toEqual({ count: 1 });
  });

  it('requires a session', async () => {
    await request(app).get(BASE).expect(401);
    await request(app).get(`${BASE}/unread-count`).expect(401);
  });
});

describe('marking notifications read', () => {
  it("marking one read sets readAt, a second call changes nothing, and another user's id answers 404", async () => {
    const mine = await seed(me, 'Mine', 1);
    const theirs = await seed(other, 'Theirs', 2);

    await request(app).post(`${BASE}/${mine}/read`).set(auth(me)).expect(204);
    expect(await readAtOf(mine)).toEqual(new Date(NOW));

    clock.advance(60_000);
    await request(app).post(`${BASE}/${mine}/read`).set(auth(me)).expect(204);
    expect(await readAtOf(mine)).toEqual(new Date(NOW));

    const res = await request(app).post(`${BASE}/${theirs}/read`).set(auth(me)).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(await readAtOf(theirs)).toBeNull();

    await request(app).post(`${BASE}/not-a-uuid/read`).set(auth(me)).expect(400);
  });

  it('read-all marks every unread notification of the caller and returns how many', async () => {
    await seed(me, 'Read', 1, true);
    await seed(me, 'A', 2);
    await seed(me, 'B', 3);
    const theirs = await seed(other, 'Theirs', 4);

    const res = await request(app).post(`${BASE}/read-all`).set(auth(me)).expect(200);
    expect(res.body).toEqual({ updated: 2 });
    const count = await request(app).get(`${BASE}/unread-count`).set(auth(me)).expect(200);
    expect(count.body).toEqual({ count: 0 });
    expect(await readAtOf(theirs)).toBeNull();

    const again = await request(app).post(`${BASE}/read-all`).set(auth(me)).expect(200);
    expect(again.body).toEqual({ updated: 0 });
  });
});
