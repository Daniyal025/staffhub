// Creates (or refreshes the password of) the two application database roles.
// Roles are cluster-level objects, so this runs outside the migrations; migrations only grant privileges to them.
import 'dotenv/config';
import pg from 'pg';

interface RoleSpec {
  name: 'staffhub_app' | 'staffhub_platform';
  password: string;
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (see api/.env.example)`);
  return value;
}

function roleFromUrl(envName: string, expectedUser: RoleSpec['name']): RoleSpec {
  const url = new URL(requiredEnv(envName));
  const user = decodeURIComponent(url.username);
  if (user !== expectedUser) {
    throw new Error(`${envName} must connect as ${expectedUser}, not "${user}"`);
  }
  const password = decodeURIComponent(url.password);
  if (!password) throw new Error(`${envName} must include a password`);
  return { name: expectedUser, password };
}

async function main(): Promise<void> {
  const prefix = process.argv.includes('--test') ? 'TEST_' : '';
  const migrationUrl = requiredEnv(`${prefix}MIGRATION_DATABASE_URL`);
  const roles = [
    roleFromUrl(`${prefix}DATABASE_URL`, 'staffhub_app'),
    roleFromUrl(`${prefix}PLATFORM_DATABASE_URL`, 'staffhub_platform'),
  ];

  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>('select current_database() as name');
    const current = rows[0];
    if (!current) throw new Error('could not read the current database name');
    const database = client.escapeIdentifier(current.name);
    for (const role of roles) {
      const name = client.escapeIdentifier(role.name);
      const password = client.escapeLiteral(role.password);
      const existing = await client.query('select 1 from pg_roles where rolname = $1', [role.name]);
      if (existing.rowCount === 0) {
        await client.query(
          `CREATE ROLE ${name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT PASSWORD ${password}`,
        );
      } else {
        await client.query(`ALTER ROLE ${name} PASSWORD ${password}`);
      }
      await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${name}`);
      await client.query(`GRANT USAGE ON SCHEMA public TO ${name}`);
    }
  } finally {
    await client.end();
  }
  console.log(`Database roles ready: ${roles.map((role) => role.name).join(', ')}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
