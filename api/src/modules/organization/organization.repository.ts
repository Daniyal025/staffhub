import type { Queryable } from '../../db/db';
import type { OrgStatus, OrgTemplate } from '../../lib/organization-types';

/** The organisation as its members see it. */
export interface OrganizationRecord {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  status: OrgStatus;
  isSandbox: boolean;
  /** When a sandbox closes; always null for a real workspace. */
  expiresAt: Date | null;
  /** When the owner asked for the workspace to be deleted; null unless pending deletion. */
  deletionRequestedAt: Date | null;
  /** The stored logo file, if the owner set one. */
  logoKey: string | null;
}

/** The organisation, if it is the one the transaction is scoped to (row-level security hides others). */
export async function findOrganization(
  q: Queryable,
  id: string,
): Promise<OrganizationRecord | null> {
  const { rows } = await q.query<OrganizationRecord>(
    `select id, slug::text as slug, name, template, status, is_sandbox as "isSandbox",
            case when is_sandbox then expires_at end as "expiresAt",
            deletion_requested_at as "deletionRequestedAt", logo_key as "logoKey"
       from organizations where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * Sets (or clears) the logo of the organisation the transaction is scoped to and returns the key
 * it replaced. Locks the row so two uploads cannot both miss each other's file.
 */
export async function replaceLogoKey(q: Queryable, key: string | null): Promise<string | null> {
  const { rows } = await q.query<{ logoKey: string | null }>(
    `select logo_key as "logoKey" from organizations where id = app_current_org() for update`,
  );
  await q.query('update organizations set logo_key = $1 where id = app_current_org()', [key]);
  return rows[0]?.logoKey ?? null;
}

/**
 * Records activity on the organisation the transaction is scoped to, at most once an hour, so
 * signing in does not write the row on every request.
 */
export async function touchLastActive(q: Queryable, at: Date): Promise<void> {
  await q.query(
    `update organizations set last_active_at = $1
      where id = app_current_org()
        and (last_active_at is null or last_active_at < $1::timestamptz - interval '1 hour')`,
    [at],
  );
}

/**
 * Schedules deletion of the organisation the transaction is serving: active -> pending_deletion.
 * Returns when deletion was requested (the first request, if it was already pending), or null when
 * the workspace is in any other state.
 */
export async function requestWorkspaceDeletion(q: Queryable, at: Date): Promise<Date | null> {
  const { rows } = await q.query<{ at: Date | null }>(
    'select app_request_workspace_deletion($1) as at',
    [at],
  );
  return rows[0]?.at ?? null;
}

/** Cancels a scheduled deletion: pending_deletion -> active. False when nothing was pending. */
export async function cancelWorkspaceDeletion(q: Queryable): Promise<boolean> {
  const { rows } = await q.query<{ ok: boolean }>('select app_cancel_workspace_deletion() as ok');
  return rows[0]?.ok ?? false;
}
