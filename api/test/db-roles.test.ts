import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { ensureRole } from '../scripts/role-setup';
import { testMigrationUrl } from './helpers/env';

// Throwaway roles with unique names, dropped afterwards. The migration role is a superuser locally
// and in CI, so the least-privilege case runs under SET ROLE to a CREATEROLE role that is not one.
const suffix = randomBytes(4).toString('hex');
const OWNER = `sh_test_owner_${suffix}`;
const created: string[] = [];
const client = new pg.Client({ connectionString: testMigrationUrl });
let database = '';

function throwaway(label: string): string {
  const name = `sh_test_${label}_${suffix}`;
  created.push(name);
  return name;
}

interface RoleAttributes {
  rolcanlogin: boolean;
  rolinherit: boolean;
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
}

async function attributesOf(name: string): Promise<RoleAttributes | undefined> {
  const { rows } = await client.query<RoleAttributes>(
    `select rolcanlogin, rolinherit, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       from pg_roles where rolname = $1`,
    [name],
  );
  return rows[0];
}

/** Connects as the role with the given password, to prove the password was set. */
async function canLogIn(name: string, password: string): Promise<boolean> {
  const url = new URL(testMigrationUrl);
  url.username = encodeURIComponent(name);
  url.password = encodeURIComponent(password);
  const login = new pg.Client({ connectionString: url.toString() });
  try {
    await login.connect();
    return true;
  } catch {
    return false;
  } finally {
    await login.end().catch(() => undefined);
  }
}

beforeAll(async () => {
  await client.connect();
  const { rows } = await client.query<{ name: string }>('select current_database() as name');
  database = rows[0]!.name;
  const db = client.escapeIdentifier(database);
  await client.query(`CREATE ROLE ${OWNER} NOLOGIN CREATEROLE`);
  await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${OWNER} WITH GRANT OPTION`);
  await client.query(`GRANT USAGE ON SCHEMA public TO ${OWNER} WITH GRANT OPTION`);
});

afterAll(async () => {
  try {
    await client.query('RESET ROLE');
    const { rows } = await client.query<{ rolname: string }>(
      'select rolname from pg_roles where rolname = any($1::text[])',
      [[...created, OWNER]],
    );
    const names = rows.map((row) => client.escapeIdentifier(row.rolname));
    if (names.length > 0) {
      // In one statement, so the grants OWNER made through its grant option go with it.
      await client.query(`DROP OWNED BY ${names.join(', ')}`);
      for (const name of names) await client.query(`DROP ROLE ${name}`);
    }
  } finally {
    await client.end();
  }
});

describe('ensureRole', () => {
  it('creates a role, then re-runs under a CREATEROLE owner that is not a superuser', async () => {
    const name = throwaway('app');
    await client.query(`SET ROLE ${OWNER}`);
    try {
      await ensureRole(client, { name, password: 'first-Password-1' }, database);
      await ensureRole(client, { name, password: 'second-Password-2' }, database);
    } finally {
      await client.query('RESET ROLE');
    }
    expect(await attributesOf(name)).toEqual({
      rolcanlogin: true,
      rolinherit: false,
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });
    expect(await canLogIn(name, 'second-Password-2')).toBe(true);
    expect(await canLogIn(name, 'first-Password-1')).toBe(false);
  });

  it('is idempotent when re-run by a superuser', async () => {
    const name = throwaway('rerun');
    await ensureRole(client, { name, password: 'same-Password-1' }, database);
    const before = await attributesOf(name);
    await ensureRole(client, { name, password: 'same-Password-1' }, database);
    expect(await attributesOf(name)).toEqual(before);
    expect(await canLogIn(name, 'same-Password-1')).toBe(true);
  });

  it.each(['SUPERUSER', 'BYPASSRLS', 'CREATEDB', 'CREATEROLE', 'REPLICATION'])(
    'refuses an existing role that has %s, and leaves it as it was',
    async (attribute) => {
      const name = throwaway(attribute.toLowerCase());
      await client.query(`CREATE ROLE ${name} NOLOGIN ${attribute}`);
      await expect(
        ensureRole(client, { name, password: 'any-Password-1' }, database),
      ).rejects.toThrow(`Role ${name} already exists with ${attribute}`);
      const after = await attributesOf(name);
      expect(after?.rolcanlogin).toBe(false);
    },
  );
});
