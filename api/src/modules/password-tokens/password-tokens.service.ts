import type { Env } from '../../config/env';
import type { Db, Queryable } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Mailer } from '../../lib/mailer';
import { hashPassword } from '../../lib/password';
import { generateOpaqueToken, sha256Hex } from '../../lib/tokens';
import { revokeAllForUser } from '../auth/refresh-tokens.repository';
import {
  findUserByEmail,
  findUserById,
  lockUser,
  updatePasswordHash,
} from '../users/users.repository';
import type { UserRow } from '../users/users.types';
import {
  findPasswordToken,
  findPasswordTokenForUpdate,
  insertPasswordToken,
  invalidateAllOpenTokens,
  invalidateOpenTokens,
  markPasswordTokenUsed,
  type PasswordTokenPurpose,
  type PasswordTokenRow,
} from './password-tokens.repository';

const HOUR_MS = 3_600_000;
const TTL_MS: Record<PasswordTokenPurpose, number> = { invite: 72 * HOUR_MS, reset: HOUR_MS };

export interface PasswordTokenInfo {
  purpose: PasswordTokenPurpose;
  email: string;
  fullName: string;
}

export interface PasswordTokenService {
  /**
   * Replaces the user's open tokens of this purpose with a new one and emails the link.
   * Runs on the caller's transaction; callers that change the user lock the user row first.
   */
  issue(q: Queryable, user: UserRow, purpose: PasswordTokenPurpose): Promise<void>;
  /** Marks every unused token of any purpose as used. Callers hold the user lock. */
  revokeOpenTokens(q: Queryable, userId: string, at: Date): Promise<void>;
  /** Emails a reset link to an active, non-demo user. Silent for anyone else. */
  requestReset(email: string): Promise<void>;
  inspect(token: string): Promise<PasswordTokenInfo>;
  complete(token: string, newPassword: string, context?: { ip?: string | null }): Promise<void>;
}

const invalidToken = (): AppError =>
  new AppError(400, 'PASSWORD_TOKEN_INVALID', 'This link is invalid or has expired');

function usable(row: PasswordTokenRow | null, now: Date): row is PasswordTokenRow {
  return row !== null && row.usedAt === null && row.expiresAt.getTime() > now.getTime();
}

export function createPasswordTokenService(deps: {
  db: Db;
  clock: Clock;
  env: Env;
  mailer: Mailer;
}): PasswordTokenService {
  const { db, clock, env, mailer } = deps;

  async function issue(q: Queryable, user: UserRow, purpose: PasswordTokenPurpose): Promise<void> {
    const now = clock.now();
    const token = generateOpaqueToken();
    await invalidateOpenTokens(q, user.id, purpose, now);
    await insertPasswordToken(q, {
      userId: user.id,
      purpose,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(now.getTime() + TTL_MS[purpose]),
    });
    const base = env.APP_WEB_URL.replace(/\/+$/, '');
    if (purpose === 'invite') {
      await mailer.send({
        to: user.email,
        subject: "You're invited to StaffHub",
        text: `Hello ${user.fullName},\n\nYou have been invited to StaffHub. Set your password here (the link works once and expires in 72 hours):\n\n${base}/set-password?token=${token}\n`,
      });
    } else {
      await mailer.send({
        to: user.email,
        subject: 'Reset your StaffHub password',
        text: `Hello ${user.fullName},\n\nReset your StaffHub password here (the link works once and expires in 1 hour):\n\n${base}/reset-password?token=${token}\n\nIf you did not ask for this, you can ignore this email.\n`,
      });
    }
  }

  return {
    issue,

    revokeOpenTokens: invalidateAllOpenTokens,

    async requestReset(email) {
      const user = await findUserByEmail(db, email);
      if (!user?.isActive || user.isDemoProtected) return;
      await db.withTransaction(async (tx) => {
        await lockUser(tx, user.id, 'update');
        await issue(tx, user, 'reset');
      });
    },

    async inspect(token) {
      const row = await findPasswordToken(db, sha256Hex(token));
      if (!usable(row, clock.now())) throw invalidToken();
      const user = await findUserById(db, row.userId);
      if (!user?.isActive) throw invalidToken();
      return { purpose: row.purpose, email: user.email, fullName: user.fullName };
    },

    async complete(token, newPassword, context = {}) {
      const tokenHash = sha256Hex(token);
      const found = await findPasswordToken(db, tokenHash);
      if (!usable(found, clock.now())) throw invalidToken();
      const newHash = await hashPassword(newPassword);

      await db.withTransaction(async (tx) => {
        // Lock order: user row, then token rows.
        await lockUser(tx, found.userId, 'update');
        const row = await findPasswordTokenForUpdate(tx, tokenHash);
        const now = clock.now();
        if (!usable(row, now)) throw invalidToken();
        const user = await findUserById(tx, row.userId);
        if (!user?.isActive) throw invalidToken();
        if (user.isDemoProtected) {
          throw new AppError(403, 'DEMO_PROTECTED', 'Demo accounts cannot change their password');
        }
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
