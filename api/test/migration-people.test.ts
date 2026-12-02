import { createUser } from './helpers/factories';
import { getTestDb, truncateAll } from './helpers/db';

const db = getTestDb();

beforeEach(async () => {
  await truncateAll(db);
});

describe('people migration', () => {
  it('users.search matches name prefixes', async () => {
    await createUser(db, { fullName: 'Fatima Qureshi' });
    const { rowCount } = await db.query(
      `select 1 from users where search @@ to_tsquery('simple', 'fati:*')`,
    );
    expect(rowCount).toBe(1);
  });

  it('departments.search matches name prefixes', async () => {
    await db.query(`insert into departments (name, slug, description) values ($1, $2, $3)`, [
      'Engineering',
      'engineering',
      'Builds things',
    ]);
    const { rowCount } = await db.query(
      `select 1 from departments where search @@ to_tsquery('simple', 'engin:*')`,
    );
    expect(rowCount).toBe(1);
  });

  it('department_links rejects non-http urls', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into departments (name, slug) values ('Ops', 'ops') returning id`,
    );
    await expect(
      db.query(`insert into department_links (department_id, label, url) values ($1, 'x', $2)`, [
        rows[0]?.id,
        'javascript:alert(1)',
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('password_tokens enforces unique hashes and cascades with the user', async () => {
    const { user } = await createUser(db);
    await db.query(
      `insert into password_tokens (user_id, purpose, token_hash, expires_at)
       values ($1, 'invite', 'h1', now())`,
      [user.id],
    );
    await expect(
      db.query(
        `insert into password_tokens (user_id, purpose, token_hash, expires_at)
         values ($1, 'reset', 'h1', now())`,
        [user.id],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(
      db.query(
        `insert into password_tokens (user_id, purpose, token_hash, expires_at)
         values ($1, 'other', 'h2', now())`,
        [user.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await db.query('delete from users where id = $1', [user.id]);
    const { rowCount } = await db.query('select 1 from password_tokens');
    expect(rowCount).toBe(0);
  });
});
