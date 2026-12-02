import { createDb } from '../src/db/db';
import { getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';

const db = getTestDb();

beforeEach(async () => {
  await truncateAll(db);
});

describe('Db', () => {
  it('answers ping', async () => {
    await expect(db.ping()).resolves.toBeUndefined();
  });

  it('commits a successful transaction and returns its value', async () => {
    const id = await db.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `insert into departments (name, slug) values ($1, $2) returning id`,
        ['Operations', 'operations'],
      );
      return rows[0]!.id;
    });
    const { rowCount } = await db.query(`select 1 from departments where id = $1`, [id]);
    expect(rowCount).toBe(1);
  });

  it('rolls back the whole transaction when the callback throws', async () => {
    await expect(
      db.withTransaction(async (tx) => {
        await tx.query(`insert into departments (name, slug) values ('Ops', 'ops')`);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rowCount } = await db.query(`select 1 from departments where slug = 'ops'`);
    expect(rowCount).toBe(0);
  });

  it('rethrows the original error even when ROLLBACK fails', async () => {
    await expect(
      db.withTransaction(async (tx) => {
        await tx.query('select pg_terminate_backend(pg_backend_pid())').catch(() => undefined);
        throw new Error('original');
      }),
    ).rejects.toThrow('original');
  });

  it('truncateAll refuses a database whose name does not end in _test', async () => {
    const other = createDb(testEnv.DATABASE_URL.replace(/staffhub_test/, 'postgres'));
    try {
      await expect(truncateAll(other)).rejects.toThrow(/refusing to truncate/i);
    } finally {
      await other.close();
    }
  });

  it('treats emails case-insensitively at the database level', async () => {
    await db.query(
      `insert into users (email, password_hash, full_name) values ('A@x.test', 'h', 'A')`,
    );
    await expect(
      db.query(`insert into users (email, password_hash, full_name) values ('a@X.test', 'h', 'B')`),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('maintains updated_at on update', async () => {
    await db.query(
      `insert into departments (name, slug, updated_at) values ('IT', 'it', '2020-01-01')`,
    );
    await db.query(`update departments set description = 'x' where slug = 'it'`);
    const { rows } = await db.query<{ updated_at: Date }>(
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
      const { rows } = await victim.query<{ pid: number }>('select pg_backend_pid() as pid');
      await db.query('select pg_terminate_backend($1)', [rows[0]!.pid]);
      for (let i = 0; i < 50 && onIdleError.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(onIdleError).toHaveBeenCalledWith(expect.any(Error));
      await expect(victim.ping()).resolves.toBeUndefined();
    } finally {
      await victim.close();
    }
  });
});
