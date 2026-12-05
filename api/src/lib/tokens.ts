import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AppError } from './errors';
import { isUuid } from './uuid';

/** `owner` is only accepted by the database from Plan 03 Task 5; the type allows it now. */
export type Role = 'employee' | 'admin' | 'owner';

export interface AccessClaims {
  sub: string;
  /** The organisation the token was issued for. */
  org: string;
  role: Role;
  dept: string | null;
}

const claimsSchema = z.object({
  sub: z.uuid(),
  org: z.uuid(),
  role: z.enum(['employee', 'admin', 'owner']),
  dept: z.string().nullable(),
});

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

export function signAccessToken(
  claims: AccessClaims,
  opts: { secret: string; ttlSeconds: number; now: Date },
): { token: string; expiresAt: Date } {
  const iat = seconds(opts.now);
  const exp = iat + opts.ttlSeconds;
  const token = jwt.sign({ ...claims, iat, exp }, opts.secret, { algorithm: 'HS256' });
  return { token, expiresAt: new Date(exp * 1000) };
}

/** Verifies signature, algorithm, expiry and claim shape. Throws AppError 401 on any problem. */
export function verifyAccessToken(
  token: string,
  opts: { secret: string; now: Date },
): AccessClaims {
  let payload: unknown;
  try {
    payload = jwt.verify(token, opts.secret, {
      algorithms: ['HS256'],
      clockTimestamp: seconds(opts.now),
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'TOKEN_INVALID', 'Access token is invalid');
  }
  const parsed = claimsSchema.safeParse(payload);
  if (!parsed.success) throw new AppError(401, 'TOKEN_INVALID', 'Access token is invalid');
  return parsed.data;
}

/** 32 random bytes, base64url encoded (43 characters). */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

const ORG_TOKEN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

/** An opaque token prefixed with its organisation id: `<org uuid>.<43-char secret>`. */
export function generateOrgToken(orgId: string): string {
  return `${orgId}.${generateOpaqueToken()}`;
}

/** The organisation named by a token, or null if the token is not in the org-prefixed shape. */
export function parseOrgToken(token: string): { orgId: string } | null {
  const match = ORG_TOKEN.exec(token);
  return match?.[1] && isUuid(match[1]) ? { orgId: match[1] } : null;
}
