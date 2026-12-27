import type { Env } from '../config/env';
import { createPool, type Queryable } from './db';

const VARIABLES = {
  staffhub_app: 'DATABASE_URL',
  staffhub_platform: 'PLATFORM_DATABASE_URL',
} as const;
type RestrictedRole = keyof typeof VARIABLES;

/**
 * Throws unless the connection's role is expected and row-level security applies to it. The
 * database owner, a superuser and a BYPASSRLS role all skip those policies, and with them the wall
 * between one workspace's data and another's.
 */
export async function assertRestrictedRole(q: Queryable, expected: RestrictedRole): Promise<void> {
  const variable = VARIABLES[expected];
  const { rows } = await q.query<{ name: string; superuser: boolean; bypassrls: boolean }>(
    `select rolname as name, rolsuper as superuser, rolbypassrls as bypassrls
       from pg_roles where rolname = current_user`,
  );
  const role = rows[0];
  if (role?.name !== expected) {
    throw new Error(`${variable} must connect as ${expected}, not as ${role?.name ?? 'unknown'}`);
  }
  if (role.superuser || role.bypassrls) {
    const attribute = role.superuser ? 'SUPERUSER' : 'BYPASSRLS';
    throw new Error(
      `${variable} connects as ${expected}, but that role has ${attribute}: it would skip row-level security`,
    );
  }
}

/** Checks both database URLs over connections of its own. */
export async function assertRestrictedRoles(
  env: Pick<Env, (typeof VARIABLES)[RestrictedRole]>,
): Promise<void> {
  for (const role of Object.keys(VARIABLES) as RestrictedRole[]) {
    const pool = createPool(env[VARIABLES[role]]);
    try {
      await assertRestrictedRole(pool, role);
    } finally {
      await pool.end();
    }
  }
}
