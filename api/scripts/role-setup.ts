// The per-role work of db-roles.ts, kept apart from its env handling so it can be tested.
import type pg from 'pg';

export interface RoleSpec {
  name: string;
  password: string;
}

// Attributes the app roles must not have. Only a superuser may change SUPERUSER, BYPASSRLS or REPLICATION, so a
// least-privilege owner cannot reset them: an existing role that has any of these is refused instead.
const FORBIDDEN_ATTRIBUTES = [
  ['rolsuper', 'SUPERUSER'],
  ['rolbypassrls', 'BYPASSRLS'],
  ['rolcreatedb', 'CREATEDB'],
  ['rolcreaterole', 'CREATEROLE'],
  ['rolreplication', 'REPLICATION'],
] as const;

type RoleFlags = Record<(typeof FORBIDDEN_ATTRIBUTES)[number][0], boolean>;

/**
 * Creates the role, or refreshes the password of an existing one, then grants what the app needs.
 * `database` is the current database's name. Safe to re-run under a CREATEROLE owner that is not a
 * superuser: the re-run path only sets LOGIN, NOINHERIT and the password.
 */
export async function ensureRole(
  client: pg.ClientBase,
  role: RoleSpec,
  database: string,
): Promise<void> {
  const name = client.escapeIdentifier(role.name);
  const password = client.escapeLiteral(role.password);
  const { rows } = await client.query<RoleFlags>(
    `select rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication from pg_roles where rolname = $1`,
    [role.name],
  );
  const existing = rows[0];
  if (!existing) {
    await client.query(
      `CREATE ROLE ${name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT PASSWORD ${password}`,
    );
  } else {
    for (const [column, attribute] of FORBIDDEN_ATTRIBUTES) {
      if (existing[column]) {
        throw new Error(
          `Role ${role.name} already exists with ${attribute}; remove it (ALTER ROLE ${name} NO${attribute}), then re-run`,
        );
      }
    }
    await client.query(`ALTER ROLE ${name} LOGIN NOINHERIT PASSWORD ${password}`);
  }
  // The migrations hand function ownership to staffhub_platform, which a non-superuser needs membership for.
  await client.query(`GRANT ${name} TO CURRENT_USER`);
  await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(database)} TO ${name}`);
  await client.query(`GRANT USAGE ON SCHEMA public TO ${name}`);
}
