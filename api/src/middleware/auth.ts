import type { Request, RequestHandler } from 'express';
import type { Env } from '../config/env';
import type { Db } from '../db/db';
import type { Clock } from '../lib/clock';
import { AppError } from '../lib/errors';
import { verifyAccessToken, type Role } from '../lib/tokens';
import { findActor } from '../modules/users/users.repository';
import { sessionWorkspaceError } from '../modules/workspaces/resolve-workspace';

interface Deps {
  db: Db;
  clock: Clock;
  env: Env;
}

/**
 * Requires a valid Bearer access token for an active user of an active workspace and sets req.auth.
 * The role, both statuses and the sandbox expiry come from the database, so a demotion,
 * deactivation, workspace suspension or sandbox expiry applies immediately. A workspace being
 * deleted is closed to everyone, except to its owner on the few routes that pass
 * allowOwnerDuringDeletion (reading their session and the organisation, and cancelling).
 */
export function createRequireAuth(
  { db, clock, env }: Deps,
  options: { allowOwnerDuringDeletion?: boolean } = {},
): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    const match = header ? /^Bearer\s+(\S+)$/i.exec(header) : null;
    const token = match?.[1];
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');

    const claims = verifyAccessToken(token, { secret: env.JWT_ACCESS_SECRET, now: clock.now() });
    const user = await findActor(db.forOrg(claims.org), claims.sub);
    if (!user?.isActive) {
      throw new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
    }
    const closed = sessionWorkspaceError(user, clock.now(), {
      role: user.role,
      allowOwnerDuringDeletion: options.allowOwnerDuringDeletion ?? false,
    });
    if (closed) throw closed;
    req.auth = {
      orgId: claims.org,
      userId: user.id,
      role: user.role,
      departmentId: user.departmentId,
    };
    next();
  };
}

/** The authenticated caller. Use only on routes behind requireAuth. */
export function authOf(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  return req.auth;
}

/** Allows the request only if the authenticated user has one of the given roles. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this resource');
    }
    next();
  };
}

/** Allows owners and admins: the guard for every /api/v1/admin route. */
export function requireAdmin(): RequestHandler {
  return requireRole('owner', 'admin');
}
