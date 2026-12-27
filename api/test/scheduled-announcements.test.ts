import type { Db, OrgDb } from '../src/db/db';
import type { Actor } from '../src/lib/actor';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import { createAdminPostService } from '../src/modules/posts/posts.admin.service';
import type { PlatformDb } from '../src/platform/platform-db';
import {
  createAnnouncementLoop,
  deliverScheduledAnnouncements,
} from '../src/platform/scheduled-announcements';
import {
  createOrg,
  getOwnerTestDb,
  getPlatformTestDb,
  getTestDb,
  TEST_ORG_ID,
  truncateAll,
} from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { createTestStorage } from './helpers/storage';

const NOW = '2026-12-08T12:00:00.000Z';
const HOUR = 3_600_000;
const T = new Date(Date.parse(NOW) + HOUR);

const db = getTestDb();
const owner = getOwnerTestDb();
const platform = getPlatformTestDb();
const storage = createTestStorage();
const logger = createLogger(testEnv);

let clock: FixedClock;

interface Workspace {
  orgId: string;
  admin: Actor;
  staffIds: string[];
}

function service(source: Db = db) {
  return createAdminPostService({ db: source, clock, storage, logger });
}

function deliver(at: Date, source: Db = db) {
  return deliverScheduledAnnouncements({ platform, db: source, logger }, at, 25);
}

/** A workspace with an admin and two active employees (plus one deactivated, never notified). */
async function workspace(orgId: string, tag: string): Promise<Workspace> {
  const { user: admin } = await createUser(db, {
    orgId,
    role: 'admin',
    email: `admin@${tag}.test`,
  });
  const staffIds: string[] = [];
  for (const n of [1, 2]) {
    const { user } = await createUser(db, { orgId, email: `staff${n}@${tag}.test` });
    staffIds.push(user.id);
  }
  await createUser(db, { orgId, email: `left@${tag}.test`, isActive: false });
  return { orgId, admin: { id: admin.id, orgId, ip: null }, staffIds };
}

async function scheduled(
  ws: Workspace,
  kind: 'announcement' | 'news' = 'announcement',
  title = 'Scheduled',
): Promise<string> {
  const post = await service().create(ws.admin, { kind, title });
  await service().publish(ws.admin, post.id, { publishedAt: T.toISOString() });
  return post.id;
}

async function notifications(): Promise<{ orgId: string; userId: string; link: string }[]> {
  const { rows } = await owner.query<{ orgId: string; userId: string; link: string }>(
    `select org_id as "orgId", user_id as "userId", link from notifications order by org_id, user_id`,
  );
  return rows;
}

let a: Workspace;
let b: Workspace;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  const bravo = await createOrg({ slug: 'bravo' });
  a = await workspace(TEST_ORG_ID, 'alpha');
  b = await workspace(bravo.id, 'bravo');
});

describe('deliverScheduledAnnouncements', () => {
  it('before the time nothing is notified; at the time each workspace audience is notified once', async () => {
    const aPost = await scheduled(a);
    const bPost = await scheduled(b);

    expect(await deliver(new Date(T.getTime() - 1))).toBe(0);
    expect(await notifications()).toEqual([]);

    expect(await deliver(T)).toBe(2);
    const sent = await notifications();
    expect(sent).toHaveLength(4);
    for (const row of sent) {
      const ws = row.orgId === a.orgId ? a : b;
      expect(ws.staffIds).toContain(row.userId);
      expect(row.link).toBe(`/posts/${ws === a ? aPost : bPost}`);
    }

    expect(await deliver(new Date(T.getTime() + HOUR))).toBe(0);
    expect(await notifications()).toHaveLength(4);
  });

  it('two passes at once notify each announcement once', async () => {
    await scheduled(a);
    await scheduled(b);

    const counts = await Promise.all([deliver(T), deliver(T)]);

    expect(counts[0] + counts[1]).toBe(2);
    const sent = await notifications();
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map((row) => `${row.userId}:${row.link}`)).size).toBe(4);
  });

  it('news, drafts, and announcements unpublished before their time are skipped', async () => {
    await scheduled(a, 'news', 'News');
    await service().create(a.admin, { kind: 'announcement', title: 'Draft' });
    const pulled = await scheduled(a, 'announcement', 'Pulled');
    await service().unpublish(a.admin, pulled);

    expect(await deliver(T)).toBe(0);
    expect(await notifications()).toEqual([]);
  });

  it('an announcement re-published after unpublishing is not notified again', async () => {
    const post = await service().create(a.admin, { kind: 'announcement', title: 'Again' });
    await service().publish(a.admin, post.id, {});
    expect(await notifications()).toHaveLength(2);
    await service().unpublish(a.admin, post.id);
    await service().publish(a.admin, post.id, { publishedAt: T.toISOString() });

    expect(await deliver(T)).toBe(0);
    expect(await notifications()).toHaveLength(2);
  });

  it('one failing workspace does not stop the others', async () => {
    const aPost = await scheduled(a);
    await scheduled(b);
    const broken: OrgDb = {
      orgId: a.orgId,
      query: () => Promise.reject(new Error('workspace A is down')),
      withTransaction: () => Promise.reject(new Error('workspace A is down')),
    };
    const failing: Db = {
      ...db,
      forOrg: (orgId) => (orgId === a.orgId ? broken : db.forOrg(orgId)),
    };
    const errors = jest.spyOn(logger, 'error');

    expect(await deliver(T, failing)).toBe(1);

    expect((await notifications()).map((row) => row.orgId)).toEqual([b.orgId, b.orgId]);
    expect(errors).toHaveBeenCalledWith(
      expect.objectContaining({ postId: aPost, err: expect.any(Error) }),
      expect.any(String),
    );
    errors.mockRestore();
  });
});

describe('the announcement loop', () => {
  const MINUTE = 60_000;
  const START = Date.parse(NOW);

  afterEach(() => {
    jest.useRealTimers();
  });

  /** Lets real database work finish while timers are fake: resolves once condition holds. */
  async function until(condition: () => Promise<boolean> | boolean): Promise<void> {
    const deadline = process.hrtime.bigint() + 5_000_000_000n;
    while (!(await condition())) {
      if (process.hrtime.bigint() > deadline) throw new Error('timed out waiting for the loop');
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it('an announcement scheduled 20 minutes ahead is delivered at its time', async () => {
    const post = await service().create(a.admin, { kind: 'announcement', title: 'Soon' });
    const at = new Date(START + 20 * MINUTE);
    await service().publish(a.admin, post.id, { publishedAt: at.toISOString() });

    // A pass ends with the query for the next due time, so its answers count finished passes.
    let passes = 0;
    const counting: PlatformDb = {
      ...platform,
      query: async (text: string, params?: unknown[]) => {
        const result = await platform.query(text, params);
        if (text.includes('min(published_at)')) passes += 1;
        return result as never;
      },
    };
    jest.useFakeTimers({ now: START, doNotFake: ['setImmediate', 'hrtime', 'nextTick'] });
    const loop = createAnnouncementLoop({
      platform: counting,
      db,
      logger,
      clock: { now: () => new Date() },
      env: testEnv,
    });
    loop.start();
    try {
      await until(() => passes === 1);
      await jest.advanceTimersByTimeAsync(20 * MINUTE - 1);
      expect(passes).toBe(1);
      expect(await notifications()).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(1);
      await until(async () => (await notifications()).length === 2);
    } finally {
      await loop.stop();
    }
  });

  /** Runs the loop for ms of fake time over stubs, counting tries to deliver the overdue post. */
  async function attemptsIn(ms: number, next: Date | null, deliver: () => Promise<number>) {
    jest.useFakeTimers({ now: START });
    const overdue = new Date(START - MINUTE);
    const stub = {
      query: (text: string) =>
        Promise.resolve({
          rows: text.includes('min(published_at)')
            ? [{ earliest: overdue, next }]
            : [{ orgId: TEST_ORG_ID, id: 'p1' }],
        }),
    } as unknown as PlatformDb;
    let attempts = 0;
    const loop = createAnnouncementLoop({
      platform: stub,
      db: {
        ...db,
        forOrg: () =>
          ({
            withTransaction: () => {
              attempts += 1;
              return deliver();
            },
          }) as unknown as OrgDb,
      },
      logger,
      clock: { now: () => new Date() },
      env: testEnv,
    });
    loop.start();
    try {
      await jest.advanceTimersByTimeAsync(ms);
      return attempts;
    } finally {
      await loop.stop();
    }
  }
  const failing = () => Promise.reject(new Error('workspace A is down'));

  it('an announcement that keeps failing is retried every 15 minutes, not every minute', async () => {
    // At 0, 15, 30, 45 and 60 minutes.
    expect(await attemptsIn(60 * MINUTE, null, failing)).toBe(5);
  });

  it('a failing announcement does not hold up one that falls due sooner', async () => {
    expect(await attemptsIn(4 * MINUTE, new Date(START + 4 * MINUTE), failing)).toBe(2);
  });

  it('a backlog larger than one pass is worked off a minute apart', async () => {
    expect(await attemptsIn(3 * MINUTE, null, () => Promise.resolve(1))).toBe(4);
  });
});
