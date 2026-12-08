import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Env } from '../../config/env';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { verifyAgainstDummy, verifyPassword } from '../../lib/password';
import { verifyTotp } from '../../lib/totp';
import { recordPlatformAudit } from '../platform-audit';
import type { PlatformDb } from '../platform-db';
import { claimTotpStep, findOperatorByEmail, findOperatorById } from './operators.repository';

export const OPERATOR_AUDIENCE = 'staffhub-operator';
const OPERATOR_TYPE = 'operator';

type OperatorEnv = Pick<Env, 'OPERATOR_JWT_SECRET' | 'OPERATOR_TOKEN_TTL_SECONDS'>;

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

function secretOf(env: OperatorEnv): string {
  if (!env.OPERATOR_JWT_SECRET) throw new Error('OPERATOR_JWT_SECRET is not set');
  return env.OPERATOR_JWT_SECRET;
}

/** A short-lived operator access token. There is no refresh token: an operator signs in again. */
export function signOperatorToken(env: OperatorEnv, operatorId: string, now: Date): string {
  const iat = seconds(now);
  return jwt.sign(
    { typ: OPERATOR_TYPE, iat, exp: iat + env.OPERATOR_TOKEN_TTL_SECONDS },
    secretOf(env),
    { algorithm: 'HS256', audience: OPERATOR_AUDIENCE, subject: operatorId },
  );
}

const claimsSchema = z.object({ sub: z.uuid(), typ: z.literal(OPERATOR_TYPE) });

const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');

/**
 * Requires a valid operator token for an operator who is still active, and sets req.operator.
 * A workspace token fails here: it is signed with another secret and carries no operator audience.
 */
export function createRequireOperator(deps: {
  env: OperatorEnv;
  platform: PlatformDb;
  clock: Clock;
}): RequestHandler {
  const { env, platform, clock } = deps;
  const secret = secretOf(env);
  return async (req, _res, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    if (!match?.[1]) throw unauthenticated();
    let payload: unknown;
    try {
      payload = jwt.verify(match[1], secret, {
        algorithms: ['HS256'],
        audience: OPERATOR_AUDIENCE,
        clockTimestamp: seconds(clock.now()),
      });
    } catch {
      throw unauthenticated();
    }
    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) throw unauthenticated();
    const operator = await findOperatorById(platform, claims.data.sub);
    if (!operator?.isActive) throw unauthenticated();
    req.operator = { id: operator.id };
    next();
  };
}

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email, password or code is incorrect');

export interface OperatorLoginInput {
  email: string;
  password: string;
  totp: string;
}

export function createOperatorAuthService(deps: {
  env: OperatorEnv;
  platform: PlatformDb;
  clock: Clock;
}) {
  const { env, platform, clock } = deps;

  return {
    /**
     * Checks the password, then the code, then claims the code's step. Every failure is the same
     * 401; an unknown email spends a dummy verification so timing does not reveal it.
     */
    async login(
      input: OperatorLoginInput,
      ip: string | null,
    ): Promise<{ accessToken: string; expiresIn: number }> {
      const now = clock.now();
      const operator = await findOperatorByEmail(platform, input.email);
      if (!operator) {
        await verifyAgainstDummy(input.password);
        throw invalidCredentials();
      }
      const fail = async (): Promise<never> => {
        await recordPlatformAudit(platform, {
          operatorId: operator.id,
          action: 'operator.login_failed',
          ip,
          at: now,
        });
        throw invalidCredentials();
      };
      const passwordOk = await verifyPassword(operator.passwordHash, input.password);
      if (!passwordOk || !operator.isActive) return fail();
      const step = verifyTotp(operator.totpSecret, input.totp, now, operator.totpLastStep);
      if (step === null || !(await claimTotpStep(platform, operator.id, step, now))) return fail();
      await recordPlatformAudit(platform, {
        operatorId: operator.id,
        action: 'operator.login',
        ip,
        at: now,
      });
      return {
        accessToken: signOperatorToken(env, operator.id, now),
        expiresIn: env.OPERATOR_TOKEN_TTL_SECONDS,
      };
    },

    async me(operatorId: string): Promise<{ id: string; email: string }> {
      const operator = await findOperatorById(platform, operatorId);
      if (!operator) throw unauthenticated();
      return { id: operator.id, email: operator.email };
    },
  };
}
