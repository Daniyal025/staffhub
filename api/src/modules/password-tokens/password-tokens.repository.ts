import type { Queryable } from '../../db/db';

/** invite and reset set a password; verify_email confirms a new workspace's owner at sign-up. */
export type PasswordTokenPurpose = 'invite' | 'reset' | 'verify_email';

export interface PasswordTokenRow {
  id: string;
  userId: string;
  purpose: PasswordTokenPurpose;
  expiresAt: Date;
  usedAt: Date | null;
}

interface PasswordTokenRecord {
  id: string;
  user_id: string;
  purpose: PasswordTokenPurpose;
  expires_at: Date;
  used_at: Date | null;
}

const map = (r: PasswordTokenRecord): PasswordTokenRow => ({
  id: r.id,
  userId: r.user_id,
  purpose: r.purpose,
  expiresAt: r.expires_at,
  usedAt: r.used_at,
});

const SELECT_BY_HASH = `select id, user_id, purpose, expires_at, used_at
  from password_tokens where token_hash = $1`;

export async function findPasswordToken(
  q: Queryable,
  tokenHash: string,
): Promise<PasswordTokenRow | null> {
  const { rows } = await q.query<PasswordTokenRecord>(SELECT_BY_HASH, [tokenHash]);
  return rows[0] ? map(rows[0]) : null;
}

/** Locks the token row. Lock the owning user first (user, then tokens). */
export async function findPasswordTokenForUpdate(
  q: Queryable,
  tokenHash: string,
): Promise<PasswordTokenRow | null> {
  const { rows } = await q.query<PasswordTokenRecord>(`${SELECT_BY_HASH} for update`, [tokenHash]);
  return rows[0] ? map(rows[0]) : null;
}

export async function insertPasswordToken(
  q: Queryable,
  input: {
    userId: string;
    purpose: PasswordTokenPurpose;
    tokenHash: string;
    expiresAt: Date;
    createdAt: Date;
  },
): Promise<void> {
  await q.query(
    `insert into password_tokens (user_id, purpose, token_hash, expires_at, created_at)
     values ($1, $2, $3, $4, $5)`,
    [input.userId, input.purpose, input.tokenHash, input.expiresAt, input.createdAt],
  );
}

/** Whether the user has a token of this purpose, used or not, created after since. */
export async function hasTokenCreatedSince(
  q: Queryable,
  userId: string,
  purpose: PasswordTokenPurpose,
  since: Date,
): Promise<boolean> {
  const { rowCount } = await q.query(
    `select 1 from password_tokens
      where user_id = $1 and purpose = $2 and created_at > $3
      limit 1`,
    [userId, purpose, since],
  );
  return (rowCount ?? 0) > 0;
}

/** How many tokens of this purpose the user has ever been issued, used or not. */
export async function countTokens(
  q: Queryable,
  userId: string,
  purpose: PasswordTokenPurpose,
): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    `select count(*)::int as n from password_tokens where user_id = $1 and purpose = $2`,
    [userId, purpose],
  );
  return rows[0]?.n ?? 0;
}

/** Marks the user's unused tokens of one purpose as used, so only the newest link works. */
export async function invalidateOpenTokens(
  q: Queryable,
  userId: string,
  purpose: PasswordTokenPurpose,
  at: Date,
): Promise<void> {
  await q.query(
    `update password_tokens set used_at = $3
     where user_id = $1 and purpose = $2 and used_at is null`,
    [userId, purpose, at],
  );
}

/** Marks every unused token of the user, whatever its purpose, as used. */
export async function invalidateAllOpenTokens(
  q: Queryable,
  userId: string,
  at: Date,
): Promise<void> {
  await q.query(
    `update password_tokens set used_at = $2
     where user_id = $1 and used_at is null`,
    [userId, at],
  );
}

export async function markPasswordTokenUsed(q: Queryable, id: string, at: Date): Promise<void> {
  await q.query(`update password_tokens set used_at = $2 where id = $1`, [id, at]);
}
