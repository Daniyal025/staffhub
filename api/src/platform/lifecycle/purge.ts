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

type Outcome = { kind: 'none' } | { kind: 'purged' } | { kind: 'failed'; id: string };

/**
 * Deletes up to limit workspaces that are due for reason at now, with their files, one transaction
 * each. The row stays locked while its files go, so a concurrent change to it (an owner cancelling a
 * deletion) waits and then finds no workspace: nothing is ever left with its files gone. A workspace
 * whose files cannot be deleted is kept, logged and retried on the next pass.
 */
export async function purgeDueWorkspaces(
  deps: { platform: PlatformDb; storage: FileStorage; logger: Logger },
  reason: PurgeReason,
  now: Date,
  limit: number,
): Promise<number> {
  const { platform, storage, logger } = deps;
  const rule = DUE[reason];
  const cutoff = rule.cutoff(now);
  const failed: string[] = [];
  let purged = 0;

  while (purged < limit) {
    const outcome = await platform.withTransaction<Outcome>(async (tx) => {
      const { rows } = await tx.query<{ id: string; slug: string }>(
        `select id, slug from organizations
          where (${rule.where}) and not (id = any($2::uuid[]))
          order by id
          limit 1
          for update skip locked`,
        [cutoff, failed],
      );
      const org = rows[0];
      if (!org) return { kind: 'none' };
      try {
        await storage.deletePrefix(orgPrefix(org.id));
      } catch (err) {
        logger.error({ err, orgId: org.id, reason }, 'Could not delete workspace files');
        return { kind: 'failed', id: org.id };
      }
      await recordPlatformAudit(tx, {
        operatorId: null,
        action: 'workspace.purged',
        targetType: 'organization',
        targetId: org.id,
        details: { slug: org.slug, reason },
        at: now,
      });
      await tx.query('delete from organizations where id = $1', [org.id]);
      return { kind: 'purged' };
    });
    if (outcome.kind === 'none') break;
    if (outcome.kind === 'failed') failed.push(outcome.id);
    else purged += 1;
  }
  return purged;
}
