import type { Env } from '../../config/env';
import { addDays, JOB_BATCH_SIZE, OUTBOX_RETENTION_DAYS } from '../../lib/lifecycle-policy';
import type { Logger } from '../../lib/logger';
import type { FileStorage } from '../../lib/storage';
import type { PlatformDb } from '../platform-db';
import type { LifecycleJob } from './job-runner';
import { warnInactiveWorkspaces } from './inactivity';
import { purgeDueWorkspaces, purgeQueuedFiles } from './purge';

const PRUNE_BATCH = 1000;

/** Deletes mail that is no longer pending, 30 days after it was queued. */
async function pruneOutbox(platform: PlatformDb, now: Date): Promise<number> {
  const cutoff = addDays(now, -OUTBOX_RETENTION_DAYS);
  let total = 0;
  for (;;) {
    const { rowCount } = await platform.query(
      `delete from email_outbox
        where id in (select id from email_outbox
                      where status <> 'pending' and created_at <= $1
                      limit $2)`,
      [cutoff, PRUNE_BATCH],
    );
    total += rowCount ?? 0;
    if ((rowCount ?? 0) < PRUNE_BATCH) return total;
  }
}

/** The clean-up jobs, in the order a pass runs them. */
export function createLifecycleJobs(deps: {
  platform: PlatformDb;
  storage: FileStorage;
  logger: Logger;
  env: Pick<Env, 'APP_WEB_URL' | 'PRODUCT_NAME'>;
}): LifecycleJob[] {
  return [
    {
      name: 'purge-expired-sandboxes',
      run: (now) => purgeDueWorkspaces(deps, 'sandbox_expired', now, JOB_BATCH_SIZE),
    },
    {
      name: 'purge-unverified-workspaces',
      run: (now) => purgeDueWorkspaces(deps, 'unverified', now, JOB_BATCH_SIZE),
    },
    {
      name: 'purge-pending-deletions',
      run: (now) => purgeDueWorkspaces(deps, 'deletion_requested', now, JOB_BATCH_SIZE),
    },
    { name: 'prune-outbox', run: (now) => pruneOutbox(deps.platform, now) },
    {
      name: 'warn-inactive-workspaces',
      run: (now) => warnInactiveWorkspaces(deps, now, JOB_BATCH_SIZE),
    },
    {
      name: 'purge-inactive-workspaces',
      run: (now) => purgeDueWorkspaces(deps, 'inactive', now, JOB_BATCH_SIZE),
    },
    {
      name: 'purge-stored-files',
      run: (now) => purgeQueuedFiles(deps, now, JOB_BATCH_SIZE),
    },
  ];
}
