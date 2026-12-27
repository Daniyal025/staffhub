import { randomBytes } from 'node:crypto';
import { hashPassword } from '../../lib/password';
import { generateTotpSecret, otpauthUri } from '../../lib/totp';
import type { PlatformDb } from '../platform-db';
import { insertOperator } from './operators.repository';

export interface CreatedOperator {
  id: string;
  /** Shown once; only its hash is stored. */
  password: string;
  /** The TOTP secret, base32, for entering by hand. */
  secret: string;
  /** The otpauth:// URI for an authenticator app. */
  uri: string;
}

/**
 * Creates an operator with a random 24-character password and a fresh TOTP secret. Authenticator apps
 * list the entry under productName.
 */
export async function createOperator(
  platform: PlatformDb,
  email: string,
  productName: string,
): Promise<CreatedOperator> {
  const normalised = email.trim();
  const password = randomBytes(18).toString('base64url');
  const secret = generateTotpSecret();
  const id = await insertOperator(platform, {
    email: normalised,
    passwordHash: await hashPassword(password),
    totpSecret: secret,
  });
  if (!id) throw new Error('An operator with this email already exists');
  return { id, password, secret, uri: otpauthUri(secret, normalised, productName) };
}
