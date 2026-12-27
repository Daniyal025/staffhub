import type { Env } from '../../config/env';
import type { Db, Queryable } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { hashPassword } from '../../lib/password';
import { generateOrgToken, parseOrgToken, sha256Hex } from '../../lib/tokens';
import { enqueueEmail } from '../mail/outbox.repository';
import { findOrganization } from '../organization/organization.repository';
import { resolveActiveWorkspace, sessionWorkspaceError } from '../workspaces/resolve-workspace';
import { revokeAllForUser } from '../auth/refresh-tokens.repository';
import {
  findActor,
  findUserByEmail,
  lockUser,
  updatePasswordHash,
  type ActorRow,
} from '../users/users.repository';
import type { UserRow } from '../users/users.types';
import {
  findPasswordToken,
  findPasswordTokenForUpdate,
  hasTokenCreatedSince,
  insertPasswordToken,
  invalidateAllOpenTokens,
  invalidateOpenTokens,
  markPasswordTokenUsed,
  type PasswordTokenPurpose,
  type PasswordTokenRow,
} from './password-tokens.repository';

const HOUR_MS = 3_600_000;
const TTL_MS: Record<PasswordTokenPurpose, number> = {
  invite: 72 * HOUR_MS,
  reset: HOUR_MS,
  verify_email: 24 * HOUR_MS,
};
/** A self-service reset request issues at most one link per account in this window. */
export const RESET_MAIL_COOLDOWN_MS = 5 * 60_000;

/** The purposes whose links set a password; inspect and complete accept only these. */
export type PasswordSettingPurpose = Exclude<PasswordTokenPurpose, 'verify_email'>;

export interface PasswordTokenInfo {
  purpose: PasswordSettingPurpose;
  email: string;
  fullName: string;
  /** Where the user signs in once the password is set. */
  workspace: { slug: string; name: string };
}

export interface PasswordTokenService {
  /**
   * Replaces the user's open tokens of this purpose with a new one and queues the link's email.
   * Runs on the caller's transaction, so the mail goes out only if it commits; callers that
   * change the user lock the user row first.
   */
  issue(q: Queryable, orgId: string, user: UserRow, purpose: PasswordTokenPurpose): Promise<void>;
  /** Marks every unused token of any purpose as used. Callers hold the user lock. */
  revokeOpenTokens(q: Queryable, userId: string, at: Date): Promise<void>;
  /**
   * Queues a reset link for an active user of an active workspace, at most once per
   * RESET_MAIL_COOLDOWN_MS per account. Silent for anyone else, and inside the cooldown.
   */
  requestReset(workspace: string, email: string): Promise<void>;
  inspect(token: string): Promise<PasswordTokenInfo>;
  complete(token: string, newPassword: string, context?: { ip?: string | null }): Promise<void>;
}

const invalidToken = (): AppError =>
  new AppError(400, 'PASSWORD_TOKEN_INVALID', 'This link is invalid or has expired');

/**
 * Whether a link may still set this user's password at now: an active user, in a workspace they may
 * sign in to. A suspended workspace, an expired sandbox, or a workspace being deleted (except for its
 * owner) answer like an unknown link.
 */
function usableBy(user: ActorRow | null, now: Date): user is ActorRow {
  if (!user?.isActive) return false;
  return (
    sessionWorkspaceError(user, now, { role: user.role, allowOwnerDuringDeletion: true }) === null
  );
}

type PasswordSettingToken = PasswordTokenRow & { purpose: PasswordSettingPurpose };

/** Unused, unexpired and one that sets a password: a verify_email token never does. */
function usable(row: PasswordTokenRow | null, now: Date): row is PasswordSettingToken {
  return (
    row !== null &&
    row.purpose !== 'verify_email' &&
    row.usedAt === null &&
    row.expiresAt.getTime() > now.getTime()
  );
}

export function createPasswordTokenService(deps: {
  db: Db;
  clock: Clock;
  env: Env;
}): PasswordTokenService {
  const { db, clock, env } = deps;

  async function issue(
    q: Queryable,
    orgId: string,
    user: UserRow,
    purpose: PasswordTokenPurpose,
  ): Promise<void> {
    const org = await findOrganization(q, orgId);
    if (!org) throw new Error(`organisation ${orgId} is not visible to this transaction`);
    const now = clock.now();
    const token = generateOrgToken(orgId);
    // The mail carries the same expiry: held past it by a daily cap, it is never sent.
    const expiresAt = new Date(now.getTime() + TTL_MS[purpose]);
    await invalidateOpenTokens(q, user.id, purpose, now);
    await insertPasswordToken(q, {
      userId: user.id,
      purpose,
      tokenHash: sha256Hex(token),
      expiresAt,
      createdAt: now,
    });
    const product = env.PRODUCT_NAME;
    const base = env.APP_WEB_URL.replace(/\/+$/, '');
    // Sign-in needs the workspace, so every mail says which one and links to its sign-in page.
    const workspaceLine = `Workspace: ${org.name} — ${base}/w/${org.slug}`;
    if (purpose === 'invite') {
      await enqueueEmail(
        q,
        {
          kind: 'invite',
          to: user.email,
          subject: `You're invited to ${product}`,
          body: `Hello ${user.fullName},\n\nYou have been invited to ${product}. Set your password here (the link works once and expires in 72 hours):\n\n${base}/set-password?token=${token}\n\n${workspaceLine}\n`,
          expiresAt,
        },
        now,
      );
    } else if (purpose === 'verify_email') {
      await enqueueEmail(
        q,
        {
          kind: 'verify_email',
          to: user.email,
          subject: `Confirm your ${product} workspace`,
          body: `Hello ${user.fullName},\n\nConfirm your email address to open your ${product} workspace, ${org.name}. The link works once and expires in 24 hours. When you open it, you will be asked for the password you chose when you signed up:\n\n${base}/verify-email?token=${token}\n\n${workspaceLine}\n\nIf you did not sign up for ${product}, you can ignore this email.\n`,
          expiresAt,
        },
        now,
      );
    } else {
      await enqueueEmail(
        q,
        {
          kind: 'reset',
          to: user.email,
          subject: `Reset your ${product} password`,
          body: `Hello ${user.fullName},\n\nReset your ${product} password here (the link works once and expires in 1 hour):\n\n${base}/reset-password?token=${token}\n\n${workspaceLine}\n\nIf you did not ask for this, you can ignore this email.\n`,
          expiresAt,
        },
        now,
      );
    }
  }

  return {
    issue,

    revokeOpenTokens: invalidateAllOpenTokens,

    async requestReset(workspace, email) {
      // An unknown or closed workspace is silent, so this endpoint never reveals workspaces.
      const ref = await resolveActiveWorkspace(db, workspace, clock.now(), {
        admitPendingDeletion: true,
      }).catch((error: unknown) => {
        if (error instanceof AppError) return null;
        throw error;
      });
      if (!ref) return;
      const scoped = db.forOrg(ref.orgId);
      const user = await findUserByEmail(scoped, email);
      if (!user?.isActive) return;
      // Only the owner of a workspace being deleted may still reset a password, to cancel it.
      if (ref.status === 'pending_deletion' && user.role !== 'owner') return;
      await scoped.withTransaction(async (tx) => {
        // The user lock serialises two requests for one account, so both cannot pass the check.
        await lockUser(tx, user.id, 'update');
        const since = new Date(clock.now().getTime() - RESET_MAIL_COOLDOWN_MS);
        // Any recent reset token counts, an admin-sent one included; admin resets are not throttled.
        if (await hasTokenCreatedSince(tx, user.id, 'reset', since)) return;
        await issue(tx, ref.orgId, user, 'reset');
      });
    },

    async inspect(token) {
      const parsed = parseOrgToken(token);
      if (!parsed) throw invalidToken();
      const scoped = db.forOrg(parsed.orgId);
      const row = await findPasswordToken(scoped, sha256Hex(token));
      if (!usable(row, clock.now())) throw invalidToken();
      const user = await findActor(scoped, row.userId);
      if (!usableBy(user, clock.now())) throw invalidToken();
      const org = await findOrganization(scoped, parsed.orgId);
      if (!org) throw invalidToken();
      return {
        purpose: row.purpose,
        email: user.email,
        fullName: user.fullName,
        workspace: { slug: org.slug, name: org.name },
      };
    },

    async complete(token, newPassword, context = {}) {
      const parsed = parseOrgToken(token);
      if (!parsed) throw invalidToken();
      const scoped = db.forOrg(parsed.orgId);
      const tokenHash = sha256Hex(token);
      const found = await findPasswordToken(scoped, tokenHash);
      if (!usable(found, clock.now())) throw invalidToken();
      const newHash = await hashPassword(newPassword);

      await scoped.withTransaction(async (tx) => {
        // Lock order: user row, then token rows.
        await lockUser(tx, found.userId, 'update');
        const row = await findPasswordTokenForUpdate(tx, tokenHash);
        const now = clock.now();
        if (!usable(row, now)) throw invalidToken();
        const user = await findActor(tx, row.userId);
        if (!usableBy(user, now)) throw invalidToken();
        await updatePasswordHash(tx, user.id, newHash);
        await markPasswordTokenUsed(tx, row.id, now);
        await revokeAllForUser(tx, user.id, 'password_changed', now);
        await recordAudit(tx, {
          actorId: user.id,
          action: row.purpose === 'reset' ? 'auth.password_reset' : 'auth.invite_accepted',
          entityType: 'user',
          entityId: user.id,
          ip: context.ip ?? null,
          at: now,
        });
      });
    },
  };
}
