import { randomUUID } from 'node:crypto';
import type { Env } from '../../config/env';
import type { Db, Queryable } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { FileStorage } from '../../lib/storage';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../lib/password';
import { generateOrgToken, parseOrgToken, sha256Hex, signAccessToken } from '../../lib/tokens';
import { touchLastActive } from '../organization/organization.repository';
import {
  findActor,
  findUserByEmail,
  findUserById,
  lockUser,
  updatePasswordHash,
} from '../users/users.repository';
import {
  pendingDeletion,
  resolveActiveWorkspace,
  sessionWorkspaceError,
} from '../workspaces/resolve-workspace';
import { createUserPresenter } from '../users/user-presenter';
import type { PublicUser, UserRow } from '../users/users.types';
import {
  findRefreshToken,
  findRefreshTokenForUpdate,
  insertRefreshToken,
  markRotated,
  revokeAllForUser,
  revokeFamily,
} from './refresh-tokens.repository';

/** A rotated token presented again within this window is treated as a benign race, not theft. */
export const REFRESH_RACE_WINDOW_MS = 30_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface AuthResult {
  user: PublicUser;
  tokens: TokenPair;
}

export interface AuthService {
  login(input: {
    workspace: string;
    email: string;
    password: string;
    userAgent?: string;
  }): Promise<AuthResult>;
  refresh(refreshToken: string, userAgent?: string): Promise<AuthResult>;
  logout(refreshToken: string | undefined): Promise<void>;
  /**
   * Starts a new session (a new refresh family) for a user already proven to be who they say,
   * on the caller's transaction. Login calls it after the password check; email verification
   * after the token check.
   */
  startSession(q: Queryable, orgId: string, user: UserRow, userAgent?: string): Promise<AuthResult>;
  logoutAll(orgId: string, userId: string): Promise<void>;
  /** The caller's public profile. Throws 401 ACCOUNT_DISABLED if missing or inactive. */
  getUser(orgId: string, userId: string): Promise<PublicUser>;
  changePassword(
    orgId: string,
    userId: string,
    currentPassword: string,
    newPassword: string,
    userAgent?: string,
  ): Promise<AuthResult>;
}

interface Deps {
  db: Db;
  clock: Clock;
  env: Env;
  storage: FileStorage;
}

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');

export function createAuthService({ db, clock, env, storage }: Deps): AuthService {
  const toPublicUser = createUserPresenter({ storage, clock });
  async function issueSession(
    q: Queryable,
    orgId: string,
    user: UserRow,
    familyId: string,
    userAgent?: string,
  ): Promise<{ id: string; result: AuthResult }> {
    const now = clock.now();
    const access = signAccessToken(
      { sub: user.id, org: orgId, role: user.role, dept: user.departmentId },
      { secret: env.JWT_ACCESS_SECRET, ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS, now },
    );
    const refreshToken = generateOrgToken(orgId);
    const refreshExpiresAt = new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);
    const { id } = await insertRefreshToken(q, {
      userId: user.id,
      familyId,
      tokenHash: sha256Hex(refreshToken),
      expiresAt: refreshExpiresAt,
      userAgent,
    });
    return {
      id,
      result: {
        user: toPublicUser(user),
        tokens: {
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt.toISOString(),
          refreshToken,
          refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
        },
      },
    };
  }

  async function startSession(
    q: Queryable,
    orgId: string,
    user: UserRow,
    userAgent?: string,
  ): Promise<AuthResult> {
    const { result } = await issueSession(q, orgId, user, randomUUID(), userAgent);
    return result;
  }

  async function recordReuse(q: Queryable, userId: string, familyId: string): Promise<void> {
    await q.query(
      `insert into audit_log (actor_id, action, entity_type, entity_id, changes, at)
       values ($1, 'auth.refresh_reuse', 'user', $1, $2, $3)`,
      [userId, JSON.stringify({ familyId }), clock.now()],
    );
  }

  /**
   * Validates and rotates inside one transaction. Failures that revoke tokens are returned,
   * not thrown, so the revocation commits before the error reaches the caller.
   */
  async function rotate(
    orgId: string,
    refreshToken: string,
    userAgent?: string,
  ): Promise<AuthResult | AppError> {
    return db.forOrg(orgId).withTransaction(async (tx) => {
      const tokenHash = sha256Hex(refreshToken);
      const owner = await findRefreshToken(tx, tokenHash);
      if (!owner) return new AppError(401, 'REFRESH_INVALID', 'Session is not valid');
      // Lock order: user, then token. Revocations hold the user lock exclusively.
      await lockUser(tx, owner.userId, 'share');
      const row = await findRefreshTokenForUpdate(tx, tokenHash);
      if (!row) return new AppError(401, 'REFRESH_INVALID', 'Session is not valid');
      const now = clock.now();

      if (row.revokedAt) {
        if (row.revokedReason === 'deactivated') {
          // Say why while the account is still off, so the app can tell the person.
          const user = await findActor(tx, row.userId);
          if (user && !user.isActive) {
            return new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
          }
        }
        if (row.revokedReason !== 'rotated') {
          return new AppError(401, 'REFRESH_INVALID', 'Session is not valid');
        }
        if (now.getTime() - row.revokedAt.getTime() <= REFRESH_RACE_WINDOW_MS) {
          return new AppError(401, 'REFRESH_RACE', 'Session was just refreshed; retry');
        }
        await revokeFamily(tx, row.familyId, 'reuse_detected', now);
        await recordReuse(tx, row.userId, row.familyId);
        return new AppError(401, 'REFRESH_REUSED', 'Session was revoked; sign in again');
      }

      if (row.expiresAt.getTime() <= now.getTime()) {
        return new AppError(401, 'REFRESH_EXPIRED', 'Session has expired; sign in again');
      }

      const user = await findActor(tx, row.userId);
      if (!user?.isActive) {
        await revokeFamily(tx, row.familyId, 'deactivated', now);
        return new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
      }
      // The tokens are kept: a suspended workspace may be restored.
      const closed = sessionWorkspaceError(user, now, {
        role: user.role,
        allowOwnerDuringDeletion: true,
      });
      if (closed) return closed;

      const issued = await issueSession(tx, orgId, user, row.familyId, userAgent);
      await markRotated(tx, row.id, issued.id, now);
      await touchLastActive(tx, now);
      return issued.result;
    });
  }

  return {
    async login({ workspace, email, password, userAgent }) {
      const ref = await resolveActiveWorkspace(db, workspace, clock.now(), {
        admitPendingDeletion: true,
      });
      const scoped = db.forOrg(ref.orgId);
      const user = await findUserByEmail(scoped, email.trim());
      if (!user) {
        await verifyAgainstDummy(password);
        throw invalidCredentials();
      }
      if (!(await verifyPassword(user.passwordHash, password))) throw invalidCredentials();
      if (!user.isActive) {
        throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated');
      }
      // Checked after the password, so the deletion is never revealed to someone without it.
      if (ref.status === 'pending_deletion' && user.role !== 'owner') throw pendingDeletion();
      return scoped.withTransaction(async (tx) => {
        const result = await startSession(tx, ref.orgId, user, userAgent);
        await touchLastActive(tx, clock.now());
        return result;
      });
    },

    startSession,

    async refresh(refreshToken, userAgent) {
      const parsed = parseOrgToken(refreshToken);
      if (!parsed) throw new AppError(401, 'REFRESH_INVALID', 'Session is not valid');
      const outcome = await rotate(parsed.orgId, refreshToken, userAgent);
      if (outcome instanceof AppError) throw outcome;
      return outcome;
    },

    async logout(refreshToken) {
      const parsed = refreshToken ? parseOrgToken(refreshToken) : null;
      if (!refreshToken || !parsed) return;
      await db.forOrg(parsed.orgId).withTransaction(async (tx) => {
        const row = await findRefreshToken(tx, sha256Hex(refreshToken));
        if (!row) return;
        await lockUser(tx, row.userId, 'update');
        await revokeFamily(tx, row.familyId, 'logout', clock.now());
      });
    },

    async logoutAll(orgId, userId) {
      await db.forOrg(orgId).withTransaction(async (tx) => {
        await lockUser(tx, userId, 'update');
        await revokeAllForUser(tx, userId, 'logout_all', clock.now());
      });
    },

    async getUser(orgId, userId) {
      const user = await findUserById(db.forOrg(orgId), userId);
      if (!user?.isActive) {
        throw new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
      }
      return toPublicUser(user);
    },

    async changePassword(orgId, userId, currentPassword, newPassword, userAgent) {
      const scoped = db.forOrg(orgId);
      const user = await findUserById(scoped, userId);
      if (!user?.isActive) {
        throw new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
      }
      if (!(await verifyPassword(user.passwordHash, currentPassword))) {
        throw new AppError(400, 'PASSWORD_INCORRECT', 'Current password is incorrect');
      }
      const newHash = await hashPassword(newPassword);
      return scoped.withTransaction(async (tx) => {
        await lockUser(tx, user.id, 'update');
        await updatePasswordHash(tx, user.id, newHash);
        await revokeAllForUser(tx, user.id, 'password_changed', clock.now());
        return startSession(tx, orgId, user, userAgent);
      });
    },
  };
}
