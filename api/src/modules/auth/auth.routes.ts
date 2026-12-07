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

function cookieToken(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

export function createAuthRouter({ env, db, clock, storage }: Deps): Router {
  const auth = createAuthService({ db, clock, env, storage });
  const requireAuth = createRequireAuth({ db, clock, env });
  const router = Router();

  /** Web clients get the refresh token only as an httpOnly cookie; mobile clients in the body. */
  function sendSession(req: Request, res: Response, result: AuthResult): void {
    const { user, tokens } = result;
    const body: Record<string, unknown> = {
      user,
      accessToken: tokens.accessToken,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
    };
    if (isMobile(req)) {
      body.refreshToken = tokens.refreshToken;
      body.refreshTokenExpiresAt = tokens.refreshTokenExpiresAt;
    } else {
      setRefreshCookie(res, env, tokens);
    }
    res.status(200).json(body);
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

  router.post('/logout-all', requireAuth, async (req, res) => {
    await auth.logoutAll(authOf(req).orgId, authOf(req).userId);
    res.clearCookie(REFRESH_COOKIE, cookieOptions(env));
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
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
