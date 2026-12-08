import {
  addDays,
  DELETION_GRACE_DAYS,
  INACTIVITY_DELETE_AFTER_WARN_DAYS,
  UNVERIFIED_TTL_DAYS,
} from '../../lib/lifecycle-policy';
import type { Logger } from '../../lib/logger';
import { orgPrefix, type FileStorage } from '../../lib/storage';
import type { PlatformDb } from '../platform-db';
import { recordPlatformAudit } from '../platform-audit';

export type PurgeReason = 'sandbox_expired' | 'unverified' | 'deletion_requested' | 'inactive';

interface DueRule {
  /** A condition on organizations; $1 is the cutoff. */
  where: string;
  cutoff(now: Date): Date;
}

const DUE: Record<PurgeReason, DueRule> = {
  // Any sandbox past its expiry, including an empty one left by a crash between claim and seed.
  sandbox_expired: { where: 'is_sandbox and expires_at <= $1', cutoff: (now) => now },
  unverified: {
    where: `status = 'pending_verification' and created_at <= $1`,
    cutoff: (now) => addDays(now, -UNVERIFIED_TTL_DAYS),
  },
  deletion_requested: {
    where: `status = 'pending_deletion' and deletion_requested_at <= $1`,
    cutoff: (now) => addDays(now, -DELETION_GRACE_DAYS),
  },
  // Warned 30 days ago, and nobody signed in since the warning.
  inactive: {
    where: `status = 'active' and not is_sandbox and inactivity_warned_at <= $1
            and coalesce(last_active_at, created_at) <= inactivity_warned_at`,
    cutoff: (now) => addDays(now, -INACTIVITY_DELETE_AFTER_WARN_DAYS),
  },
};

/**
 * Deletes up to limit workspaces that are due for reason at now, one transaction each. The
 * transaction writes the audit row, queues the workspace's files for deletion and deletes the
 * workspace, all or nothing; the files go only after it commits. A failure before the commit leaves
 * the workspace and every file; a failure deleting the files leaves them queued for
 * purgeQueuedFiles. A concurrent change to the row (an owner cancelling) waits for the lock and then
 * finds no workspace.
 */
export async function purgeDueWorkspaces(
  deps: { platform: PlatformDb; storage: FileStorage; logger: Logger },
  reason: PurgeReason,
  now: Date,
  limit: number,
): Promise<number> {
  const { platform, logger } = deps;
  const rule = DUE[reason];
  const cutoff = rule.cutoff(now);
  let purged = 0;

  while (purged < limit) {
    const prefix = await platform.withTransaction<string | null>(async (tx) => {
      const { rows } = await tx.query<{ id: string; slug: string }>(
        `select id, slug from organizations
          where (${rule.where})
          order by id
          limit 1
          for update skip locked`,
        [cutoff],
      );
      const org = rows[0];
      if (!org) return null;
      const orgFiles = orgPrefix(org.id);
      await recordPlatformAudit(tx, {
        operatorId: null,
        action: 'workspace.purged',
        targetType: 'organization',
        targetId: org.id,
        details: { slug: org.slug, reason },
        at: now,
      });
      await tx.query(
        `insert into storage_purge_queue (prefix, created_at) values ($1, $2)
         on conflict (prefix) do nothing`,
        [orgFiles, now],
      );
      await tx.query('delete from organizations where id = $1', [org.id]);
      return orgFiles;
    });
    if (prefix === null) break;
    purged += 1;
    if (!(await deleteQueuedPrefix(deps, prefix, now))) {
      logger.warn({ prefix, reason }, 'Workspace purged; its files stay queued for the next pass');
    }
  }
  return purged;
}

/** Deletes one queued prefix's files and its queue row. Returns false (and counts the attempt) on failure. */
async function deleteQueuedPrefix(
  deps: { platform: PlatformDb; storage: FileStorage; logger: Logger },
  prefix: string,
  now: Date,
): Promise<boolean> {
  try {
    await deps.storage.deletePrefix(prefix);
  } catch (err) {
    deps.logger.error({ err, prefix }, 'Could not delete workspace files');
    await deps.platform.query(
      `update storage_purge_queue set attempts = attempts + 1, last_error_at = $2 where prefix = $1`,
      [prefix, now],
    );
    return false;
  }
  await deps.platform.query('delete from storage_purge_queue where prefix = $1', [prefix]);
  return true;
}

/** Retries the files of purged workspaces whose deletion failed earlier. Returns how many it removed. */
export async function purgeQueuedFiles(
  deps: { platform: PlatformDb; storage: FileStorage; logger: Logger },
  now: Date,
  limit: number,
): Promise<number> {
  const { rows } = await deps.platform.query<{ prefix: string }>(
    'select prefix from storage_purge_queue order by created_at, prefix limit $1',
    [limit],
  );
  let removed = 0;
  for (const { prefix } of rows) {
    if (await deleteQueuedPrefix(deps, prefix, now)) removed += 1;
  }
  return removed;
}
