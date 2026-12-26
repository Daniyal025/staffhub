import { pino } from 'pino';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import { orgPrefix, type FileStorage } from '../src/lib/storage';
import { createJobRunner, type LifecycleJob } from '../src/platform/lifecycle/job-runner';
import { createLifecycleJobs } from '../src/platform/lifecycle/jobs';
import { createPlatformDb, type PlatformDb } from '../src/platform/platform-db';
import {
  insertOrganization,
  insertSandboxOrganization,
} from '../src/platform/organizations.repository';
import { getOwnerTestDb, getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';
import { testEnv, testPlatformUrl } from './helpers/env';
import { createTestStorage } from './helpers/storage';

const NOW = '2026-12-08T12:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const db = getTestDb();
const owner = getOwnerTestDb();
const platform = getPlatformTestDb();
const storage = createTestStorage();
const logger = createLogger(testEnv);

let clock: FixedClock;

function runner(opts: { pool?: PlatformDb; files?: FileStorage; jobs?: LifecycleJob[] } = {}) {
  return createJobRunner({
    clock,
    logger,
    intervalMs: HOUR,
    jobs:
      opts.jobs ??
      createLifecycleJobs({
        platform: opts.pool ?? platform,
        storage: opts.files ?? storage,
        logger,
        env: testEnv,
      }),
  });
}

async function sandbox(slug: string, expiresAt: Date): Promise<string> {
  const org = await insertSandboxOrganization(platform, {
    slug,
    name: slug,
    expiresAt,
    maxUsers: 60,
  });
  return org.id;
}

/** A user and a stored file in the workspace, so the purge has rows and files to remove. */
async function populate(orgId: string): Promise<void> {
  await db
    .forOrg(orgId)
    .query(`insert into users (email, password_hash, full_name) values ($1, 'h', 'Person')`, [
      `person@${orgId.slice(0, 8)}.test`,
    ]);
  await storage.put(`${orgPrefix(orgId)}avatars/a.png`, Buffer.from('file'), 'image/png');
}

async function orgExists(id: string): Promise<boolean> {
  const { rowCount } = await owner.query('select 1 from organizations where id = $1', [id]);
  return (rowCount ?? 0) > 0;
}

async function setCreatedAt(id: string, at: Date): Promise<void> {
  await owner.query('update organizations set created_at = $2 where id = $1', [id, at]);
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
});

describe('clean-up jobs', () => {
  it('purges an expired sandbox and its files', async () => {
    const id = await sandbox('demo-old', new Date(Date.parse(NOW) - HOUR));
    await populate(id);

    const report = await runner().runOnce();

    expect(report).toEqual({
      'purge-expired-sandboxes': 1,
      'purge-unverified-workspaces': 0,
      'purge-pending-deletions': 0,
      'prune-outbox': 0,
      'warn-inactive-workspaces': 0,
      'purge-inactive-workspaces': 0,
      'purge-stored-files': 0,
    });
    expect(await orgExists(id)).toBe(false);
    const users = await owner.query('select 1 from users where org_id = $1', [id]);
    expect(users.rowCount).toBe(0);
    expect(await storage.usage(orgPrefix(id))).toBe(0);
    const audit = await owner.query<{
      action: string;
      operator_id: string | null;
      target_type: string;
      target_id: string;
      details: unknown;
      created_at: Date;
    }>(
      'select action, operator_id, target_type, target_id, details, created_at from platform_audit_log',
    );
    expect(audit.rows).toEqual([
      {
        action: 'workspace.purged',
        operator_id: null,
        target_type: 'organization',
        target_id: id,
        details: { slug: 'demo-old', reason: 'sandbox_expired' },
        created_at: new Date(NOW),
      },
    ]);
  });

  it('keeps a live sandbox and an active workspace', async () => {
    const live = await sandbox('demo-live', new Date(Date.parse(NOW) + HOUR));
    const active = await insertOrganization(platform, { slug: 'acme', name: 'Acme' });
    await populate(live);
    await populate(active.id);

    const report = await runner().runOnce();

    expect(report['purge-expired-sandboxes']).toBe(0);
    expect(await orgExists(live)).toBe(true);
    expect(await orgExists(active.id)).toBe(true);
    expect(await storage.usage(orgPrefix(live))).toBeGreaterThan(0);
    await storage.deletePrefix(orgPrefix(live));
    await storage.deletePrefix(orgPrefix(active.id));
  });

  it('purges an empty sandbox with no users', async () => {
    const id = await sandbox('demo-empty', new Date(NOW));
    expect((await runner().runOnce())['purge-expired-sandboxes']).toBe(1);
    expect(await orgExists(id)).toBe(false);
  });

  it('purges a pending workspace after 7 days and keeps one at 6 days 23 hours', async () => {
    const old = await insertOrganization(platform, {
      slug: 'old-pending',
      name: 'Old',
      status: 'pending_verification',
    });
    const recent = await insertOrganization(platform, {
      slug: 'new-pending',
      name: 'New',
      status: 'pending_verification',
    });
    const active = await insertOrganization(platform, { slug: 'old-active', name: 'Active' });
    await setCreatedAt(old.id, new Date(Date.parse(NOW) - 7 * DAY));
    await setCreatedAt(recent.id, new Date(Date.parse(NOW) - 7 * DAY + HOUR));
    await setCreatedAt(active.id, new Date(Date.parse(NOW) - 70 * DAY));

    const report = await runner().runOnce();

    expect(report['purge-unverified-workspaces']).toBe(1);
    expect(await orgExists(old.id)).toBe(false);
    expect(await orgExists(recent.id)).toBe(true);
    expect(await orgExists(active.id)).toBe(true);
    const audit = await owner.query<{ details: unknown }>('select details from platform_audit_log');
    expect(audit.rows).toEqual([{ details: { slug: 'old-pending', reason: 'unverified' } }]);
  });

  it('prunes sent, failed, suppressed and expired outbox rows older than 30 days, and keeps pending rows of any age', async () => {
    const old = new Date(Date.parse(NOW) - 30 * DAY);
    const recent = new Date(Date.parse(NOW) - 30 * DAY + HOUR);
    const rows: [string, Date][] = [
      ['sent', old],
      ['failed', old],
      ['suppressed', old],
      ['expired', old],
      ['pending', old],
      ['sent', recent],
    ];
    for (const [status, createdAt] of rows) {
      await owner.query(
        `insert into email_outbox (org_id, kind, to_address, subject, body, status, created_at,
                                   send_after, sent_at)
         values (null, 'workspace_list', 'a@b.test', 's', 'b', $1, $2, $2,
                 case when $1 = 'sent' then $2::timestamptz end)`,
        [status, createdAt],
      );
    }

    const report = await runner().runOnce();

    expect(report['prune-outbox']).toBe(4);
    const left = await owner.query<{ status: string }>(
      'select status from email_outbox order by status',
    );
    expect(left.rows.map((row) => row.status)).toEqual(['pending', 'sent']);
  });

  it('a database failure during a purge leaves the workspace and every one of its files', async () => {
    const id = await sandbox('demo-db-fails', new Date(NOW));
    await populate(id);
    const usage = await storage.usage(orgPrefix(id));
    // The organisation delete fails, as a deadlock, a dropped connection or a deploy would make it.
    const failing: PlatformDb = {
      ...platform,
      withTransaction: (fn) =>
        platform.withTransaction((tx) =>
          fn({
            query: (text, params) =>
              /^\s*delete from organizations/i.test(text)
                ? Promise.reject(new Error('deadlock detected'))
                : tx.query(text, params),
          }),
        ),
    };

    const report = await runner({ pool: failing }).runOnce();

    expect(report['purge-expired-sandboxes']).toBe(-1);
    expect(await orgExists(id)).toBe(true);
    expect(await storage.usage(orgPrefix(id))).toBe(usage);
    expect((await owner.query('select 1 from platform_audit_log')).rowCount).toBe(0);
    await storage.deletePrefix(orgPrefix(id));
  });

  it('files that cannot be deleted are queued and removed by a later pass; the workspace is purged', async () => {
    const broken = await sandbox('demo-broken', new Date(NOW));
    const fine = await sandbox('demo-fine', new Date(NOW));
    await populate(broken);
    const flaky: FileStorage = {
      ...storage,
      deletePrefix: (prefix) =>
        prefix === orgPrefix(broken)
          ? Promise.reject(new Error('disk gone'))
          : storage.deletePrefix(prefix),
    };

    const first = await runner({ files: flaky }).runOnce();

    expect(first['purge-expired-sandboxes']).toBe(2);
    expect(first['purge-stored-files']).toBe(0);
    expect(await orgExists(broken)).toBe(false);
    expect(await orgExists(fine)).toBe(false);
    expect(await storage.usage(orgPrefix(broken))).toBeGreaterThan(0);
    const queued = await owner.query<{ prefix: string }>('select prefix from storage_purge_queue');
    expect(queued.rows).toEqual([{ prefix: orgPrefix(broken) }]);

    const second = await runner().runOnce();

    expect(second['purge-stored-files']).toBe(1);
    expect(await storage.usage(orgPrefix(broken))).toBe(0);
    expect((await owner.query('select 1 from storage_purge_queue')).rowCount).toBe(0);
  });

  it('two passes at once purge each workspace exactly once', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const id = await sandbox(`demo-race-${String(i)}`, new Date(NOW));
      await populate(id);
      ids.push(id);
    }
    const second = createPlatformDb(testPlatformUrl);
    try {
      const [a, b] = await Promise.all([runner().runOnce(), runner({ pool: second }).runOnce()]);
      expect(a['purge-expired-sandboxes']! + b['purge-expired-sandboxes']!).toBe(6);
      expect(a['purge-expired-sandboxes']).toBeGreaterThanOrEqual(0);
      expect(b['purge-expired-sandboxes']).toBeGreaterThanOrEqual(0);
    } finally {
      await second.close();
    }
    const audit = await owner.query('select 1 from platform_audit_log');
    expect(audit.rowCount).toBe(6);
    const left = await owner.query('select 1 from organizations where id = any($1::uuid[])', [ids]);
    expect(left.rowCount).toBe(0);
  });
});

describe('job runner', () => {
  it('runOnce during a running pass returns the same pass', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let runs = 0;
    const slow: LifecycleJob = {
      name: 'slow',
      async run() {
        runs += 1;
        await gate;
        return 3;
      },
    };
    const jobs = runner({ jobs: [slow] });
    const first = jobs.runOnce();
    const second = jobs.runOnce();
    try {
      expect(second).toBe(first);
    } finally {
      release();
    }
    expect(await first).toEqual({ slow: 3 });
    expect(runs).toBe(1);
  });

  it('a job that throws is reported as -1 and later jobs still run', async () => {
    const seen: Date[] = [];
    const jobs = runner({
      jobs: [
        {
          name: 'broken',
          run: () => Promise.reject(new Error('boom')),
        },
        {
          name: 'after',
          run: (now) => {
            seen.push(now);
            return Promise.resolve(2);
          },
        },
      ],
    });
    expect(await jobs.runOnce()).toEqual({ broken: -1, after: 2 });
    expect(seen).toEqual([new Date(NOW)]);
  });

  it('a named runner logs its name, and a pass that changed nothing logs at debug', async () => {
    const lines: { level: number; msg: string; report?: unknown }[] = [];
    const captured = pino(
      { level: 'debug' },
      { write: (line: string) => lines.push(JSON.parse(line) as (typeof lines)[number]) },
    );
    let count = 0;
    const jobs = createJobRunner({
      clock,
      logger: captured,
      intervalMs: HOUR,
      name: 'scheduled-announcements',
      jobs: [
        { name: 'deliver', run: () => Promise.resolve(count) },
        { name: 'broken', run: () => Promise.reject(new Error('boom')) },
      ],
    });
    await jobs.runOnce();
    count = 2;
    await jobs.runOnce();
    const DEBUG = 20;
    const INFO = 30;
    const ERROR = 50;
    expect(lines.map((l) => [l.level, l.msg])).toEqual([
      [ERROR, 'scheduled-announcements job failed'],
      [INFO, 'scheduled-announcements pass finished'],
      [ERROR, 'scheduled-announcements job failed'],
      [INFO, 'scheduled-announcements pass finished'],
    ]);

    lines.length = 0;
    const quiet = createJobRunner({
      clock,
      logger: captured,
      intervalMs: HOUR,
      jobs: [{ name: 'idle', run: () => Promise.resolve(0) }],
    });
    await quiet.runOnce();
    expect(lines.map((l) => [l.level, l.msg])).toEqual([[DEBUG, 'clean-up pass finished']]);
  });

  it('calls onChanged after a pass that changed something, and only then', async () => {
    let count: number | Error = 0;
    const onChanged = jest.fn();
    const jobs = createJobRunner({
      clock,
      logger,
      intervalMs: HOUR,
      onChanged,
      jobs: [
        {
          name: 'warn',
          run: () => (count instanceof Error ? Promise.reject(count) : Promise.resolve(count)),
        },
      ],
    });
    await jobs.runOnce();
    count = new Error('boom');
    await jobs.runOnce();
    expect(onChanged).not.toHaveBeenCalled();
    count = 1;
    await jobs.runOnce();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('start runs a pass at once and stop waits for it', async () => {
    let runs = 0;
    const jobs = runner({
      jobs: [
        {
          name: 'count',
          run: () => {
            runs += 1;
            return Promise.resolve(0);
          },
        },
      ],
    });
    jobs.start();
    await jobs.stop();
    expect(runs).toBe(1);
  });
});
