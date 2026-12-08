import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { createLoginRateLimiters, createUserRateLimiter } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import {
  changePasswordBody,
  loginBody,
  refreshBody,
  type ChangePasswordBody,
  type LoginBody,
  type RefreshBody,
} from './auth.schemas';
import { createAuthService, type AuthResult, type TokenPair } from './auth.service';

export const REFRESH_COOKIE = 'staffhub_rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

const isMobile = (req: Request): boolean => req.get('X-Client-Type')?.toLowerCase() === 'mobile';
const userAgent = (req: Request): string | undefined => req.get('user-agent')?.slice(0, 300);

function cookieOptions(env: Env): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE, path: REFRESH_COOKIE_PATH };
}

/** Sets the httpOnly refresh cookie that web clients present to /auth/refresh. */
export function setRefreshCookie(res: Response, env: Env, tokens: TokenPair): void {
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...cookieOptions(env),
    expires: new Date(tokens.refreshTokenExpiresAt),
  });
}

/** The login-shaped body for a browser: the refresh token goes only in the httpOnly cookie. */
export function webSessionBody(
  res: Response,
  env: Env,
  { user, tokens }: AuthResult,
): Record<string, unknown> {
  setRefreshCookie(res, env, tokens);
  return {
    user,
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt,
  };
}

/** The login body: web clients get the refresh token as a cookie, mobile clients in the body. */
export function sessionBody(
  req: Request,
  res: Response,
  env: Env,
  result: AuthResult,
): Record<string, unknown> {
  if (!isMobile(req)) return webSessionBody(res, env, result);
  const { user, tokens } = result;
  return {
    user,
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt,
    refreshToken: tokens.refreshToken,
    refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
  };
}

function cookieToken(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

export function createAuthRouter({ env, db, clock, storage }: Deps): Router {
  const auth = createAuthService({ db, clock, env, storage });
  const requireAuth = createRequireAuth({ db, clock, env });
  // The owner of a workspace being deleted may still see who they are and sign out everywhere.
  const requireAuthOwnerDuringDeletion = createRequireAuth(
    { db, clock, env },
    { allowOwnerDuringDeletion: true },
  );
  const router = Router();

  function sendSession(req: Request, res: Response, result: AuthResult): void {
    res.status(200).json(sessionBody(req, res, env, result));
  }

  const presentedRefreshToken = (req: Request): string | undefined =>
    isMobile(req) ? (req.body as RefreshBody).refreshToken : cookieToken(req);

  router.post(
    '/login',
    ...createLoginRateLimiters(env),
    validate({ body: loginBody }),
    async (req, res) => {
      const { workspace, email, password } = req.body as LoginBody;
      const ua = userAgent(req);
      sendSession(
        req,
        res,
        await auth.login({ workspace, email, password, ...(ua && { userAgent: ua }) }),
      );
    },
  );

  router.post('/refresh', validate({ body: refreshBody }), async (req, res) => {
    const token = presentedRefreshToken(req) ?? '';
    sendSession(req, res, await auth.refresh(token, userAgent(req)));
  });

  router.post('/logout', async (req, res) => {
    // Logout must always clear the cookie, so a malformed body is treated as empty.
    const parsed = refreshBody.safeParse(req.body);
    req.body = parsed.success ? parsed.data : {};
    await auth.logout(presentedRefreshToken(req) ?? cookieToken(req));
    res.clearCookie(REFRESH_COOKIE, cookieOptions(env));
    res.status(204).end();
  });

  router.post('/logout-all', requireAuthOwnerDuringDeletion, async (req, res) => {
    await auth.logoutAll(authOf(req).orgId, authOf(req).userId);
    res.clearCookie(REFRESH_COOKIE, cookieOptions(env));
    res.status(204).end();
  });

  router.get('/me', requireAuthOwnerDuringDeletion, async (req, res) => {
    res.json({ user: await auth.getUser(authOf(req).orgId, authOf(req).userId) });
  });

  router.post(
    '/change-password',
    requireAuth,
    createUserRateLimiter(env),
    validate({ body: changePasswordBody }),
    async (req, res) => {
      const { currentPassword, newPassword } = req.body as ChangePasswordBody;
      const caller = authOf(req);
      const result = await auth.changePassword(
        caller.orgId,
        caller.userId,
        currentPassword,
        newPassword,
        userAgent(req),
      );
      sendSession(req, res, result);
    },
  );

  return router;
}
