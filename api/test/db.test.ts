import pg from 'pg';
import { createDb } from '../src/db/db';
import { createPlatformDb } from '../src/platform/platform-db';
import { TEST_ORG_ID, assertTestDatabase, getTestDb, truncateAll } from './helpers/db';
import { testEnv, testMigrationUrl } from './helpers/env';

const db = getTestDb();

beforeEach(async () => {
  await truncateAll();
});

describe('Db', () => {
  it('answers ping', async () => {
    await expect(db.ping()).resolves.toBeUndefined();
  });

  it('forOrg sets app.org_id inside its transaction', async () => {
    const org = getTestDb().forOrg(TEST_ORG_ID);
    const id = await org.withTransaction(
      async (tx) => (await tx.query<{ id: string }>('select app_current_org() as id')).rows[0]!.id,
    );
    expect(id).toBe(TEST_ORG_ID);
  });

  it('forOrg(...).query runs scoped too', async () => {
    const { rows } = await getTestDb()
      .forOrg(TEST_ORG_ID)
      .query<{ id: string }>('select app_current_org() as id');
    expect(rows[0]!.id).toBe(TEST_ORG_ID);
  });

  it('a pooled connection forgets the organisation after the transaction', async () => {
    const pool = new pg.Pool({ connectionString: testEnv.DATABASE_URL, max: 1 });
    const pooled = createDb(testEnv.DATABASE_URL, { pool });
    try {
      await pooled.forOrg(TEST_ORG_ID).withTransaction((tx) => tx.query('select 1'));
      const { rows } = await pool.query<{ id: string | null }>('select app_current_org() as id');
      expect(rows[0]!.id).toBeNull();
    } finally {
      await pooled.close();
    }
  });

  it('forOrg rejects a non-uuid', () => {
    expect(() => getTestDb().forOrg('not-a-uuid')).toThrow('forOrg requires a uuid');
  });

  it('the app connection is not a superuser and cannot bypass row security', async () => {
    const { rows } = await getTestDb()
      .forOrg(TEST_ORG_ID)
      .query<{ s: boolean; b: boolean }>(
        `select rolsuper as s, rolbypassrls as b from pg_roles where rolname = current_user`,
      );
    expect(rows[0]).toEqual({ s: false, b: false });
  });

  it('commits a successful org transaction and returns its value', async () => {
    const org = db.forOrg(TEST_ORG_ID);
    const id = await org.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `insert into departments (name, slug) values ($1, $2) returning id`,
        ['Operations', 'operations'],
      );
      return rows[0]!.id;
    });
    const { rowCount } = await org.query(`select 1 from departments where id = $1`, [id]);
    expect(rowCount).toBe(1);
  });

  it('rolls back the whole org transaction when the callback throws', async () => {
    const org = db.forOrg(TEST_ORG_ID);
    await expect(
      org.withTransaction(async (tx) => {
        await tx.query(`insert into departments (name, slug) values ('Ops', 'ops')`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rowCount } = await org.query(`select 1 from departments where slug = 'ops'`);
    expect(rowCount).toBe(0);
  });

  it('rethrows the original error even when ROLLBACK fails', async () => {
    await expect(
      db.forOrg(TEST_ORG_ID).withTransaction(async (tx) => {
        await tx.query('select pg_terminate_backend(pg_backend_pid())').catch(() => undefined);
        throw new Error('original');
      }),
    ).rejects.toThrow('original');
  });

  it('truncateAll refuses a database whose name does not end in _test', async () => {
    const other = createPlatformDb(testMigrationUrl.replace(/staffhub_test/, 'postgres'));
    try {
      await expect(assertTestDatabase(other)).rejects.toThrow(/refusing to truncate/i);
    } finally {
      await other.close();
    }
  });

  it('treats emails case-insensitively at the database level', async () => {
    await db
      .forOrg(TEST_ORG_ID)
      .query(`insert into users (email, password_hash, full_name) values ('A@x.test', 'h', 'A')`);
    await expect(
      db
        .forOrg(TEST_ORG_ID)
        .query(`insert into users (email, password_hash, full_name) values ('a@X.test', 'h', 'B')`),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('maintains updated_at on update', async () => {
    const scoped = db.forOrg(TEST_ORG_ID);
    await scoped.query(
      `insert into departments (name, slug, updated_at) values ('IT', 'it', '2020-01-01')`,
    );
    await scoped.query(`update departments set description = 'x' where slug = 'it'`);
    const { rows } = await scoped.query<{ updated_at: Date }>(
      `select updated_at from departments where slug = 'it'`,
    );
    expect(rows[0]!.updated_at.getUTCFullYear()).toBeGreaterThan(2020);
  });
});

describe('Db idle connection errors', () => {
  it('reports a dropped idle connection instead of crashing the process', async () => {
    const onIdleError = jest.fn();
    const victim = createDb(testEnv.DATABASE_URL, { onIdleError });
    try {
      const { rows } = await victim
        .forOrg(TEST_ORG_ID)
        .query<{ pid: number }>('select pg_backend_pid() as pid');
      await db.forOrg(TEST_ORG_ID).query('select pg_terminate_backend($1)', [rows[0]!.pid]);
      for (let i = 0; i < 50 && onIdleError.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      // A socket-level ECONNRESET is built by Node outside Jest's realm, so instanceof Error fails;
      // check the shape instead.
      expect(onIdleError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.any(String) }),
      );
      await expect(victim.ping()).resolves.toBeUndefined();
    } finally {
      await victim.close();
    }
  });
});
