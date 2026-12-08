/**
 * How long workspaces and mail live before the clean-up jobs remove them (spec §6.3, §6.5, §7). Request
 * code reads these too, for example to tell an owner when a scheduled deletion will happen.
 */

/** A workspace still waiting for its owner's email confirmation is deleted after this many days. */
export const UNVERIFIED_TTL_DAYS = 7;

/** An owner may cancel a workspace deletion for this many days; then it is deleted. */
export const DELETION_GRACE_DAYS = 7;

/** A workspace nobody signed in to for this many days gets a warning sent to its owner. */
export const INACTIVITY_WARN_DAYS = 180;

/** A warned workspace with no sign-in since is deleted this many days after the warning. */
export const INACTIVITY_DELETE_AFTER_WARN_DAYS = 30;

/** Mail that is no longer pending is deleted this many days after it was queued. */
export const OUTBOX_RETENTION_DAYS = 30;

/** The most workspaces one clean-up job removes in one pass. */
export const JOB_BATCH_SIZE = 25;

const DAY_MS = 86_400_000;

export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * DAY_MS);
}
