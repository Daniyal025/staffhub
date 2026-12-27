import type { Env } from '../../config/env';
import {
  addDays,
  INACTIVITY_DELETE_AFTER_WARN_DAYS,
  INACTIVITY_WARN_DAYS,
} from '../../lib/lifecycle-policy';
import type { PlatformDb } from '../platform-db';

export function inactivityWarningSubject(productName: string): string {
  return `Your ${productName} workspace will be deleted in ${String(INACTIVITY_DELETE_AFTER_WARN_DAYS)} days`;
}

/**
 * Warns the owners of workspaces nobody signed in to for 180 days, one transaction each, and returns
 * how many it warned. Warnings on workspaces with a sign-in since are cleared first, so a workspace
 * that came back to life can be warned again after another idle stretch. Only active, real
 * workspaces count: a suspended one waits for the operator, a pending one has its own clean-up.
 */
export async function warnInactiveWorkspaces(
  deps: { platform: PlatformDb; env: Pick<Env, 'APP_WEB_URL' | 'PRODUCT_NAME'> },
  now: Date,
  limit: number,
): Promise<number> {
  const { platform, env } = deps;
  await platform.query(
    `update organizations set inactivity_warned_at = null
      where inactivity_warned_at is not null and last_active_at > inactivity_warned_at`,
  );
  const idleSince = addDays(now, -INACTIVITY_WARN_DAYS);
  const deletesOn = addDays(now, INACTIVITY_DELETE_AFTER_WARN_DAYS);
  const base = env.APP_WEB_URL.replace(/\/+$/, '');
  let warned = 0;

  while (warned < limit) {
    const done = await platform.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ id: string; slug: string; name: string }>(
        `select id, slug::text as slug, name from organizations
          where status = 'active' and not is_sandbox and inactivity_warned_at is null
            and coalesce(last_active_at, created_at) <= $1
          order by id
          limit 1
          for update skip locked`,
        [idleSince],
      );
      const org = rows[0];
      if (!org) return true;
      const owner = await tx.query<{ email: string; full_name: string }>(
        `select email, full_name from users where org_id = $1 and role = 'owner'`,
        [org.id],
      );
      const to = owner.rows[0];
      if (to) {
        const date = deletesOn.toISOString().slice(0, 10);
        await tx.query(
          `insert into email_outbox (org_id, kind, to_address, subject, body, send_after, created_at,
                                     expires_at)
           values ($1, 'inactivity_warning', $2, $3, $4, $5, $5, $6)`,
          [
            org.id,
            to.email,
            inactivityWarningSubject(env.PRODUCT_NAME),
            `Hello ${to.full_name},\n\nNobody has signed in to your ${env.PRODUCT_NAME} workspace ${org.name} (${org.slug}) for ${String(INACTIVITY_WARN_DAYS)} days. It and all its files will be deleted on ${date} unless someone signs in before then.\n\nSign in here to keep it: ${base}/w/${org.slug}\n`,
            now,
            deletesOn,
          ],
        );
      }
      // Marked even without an owner to mail, so the 30 days still run and the pass moves on.
      await tx.query('update organizations set inactivity_warned_at = $2 where id = $1', [
        org.id,
        now,
      ]);
      return false;
    });
    if (done) break;
    warned += 1;
  }
  return warned;
}
