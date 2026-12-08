import type { Queryable } from '../../db/db';

export type RevokedReason =
  | 'rotated'
  | 'logout'
  | 'logout_all'
  | 'reuse_detected'
  | 'deactivated'
  | 'password_changed'
  | 'account_deleted';

export interface RefreshTokenRow {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: RevokedReason | null;
}

interface RefreshTokenRecord {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: RevokedReason | null;
}

const map = (r: RefreshTokenRecord): RefreshTokenRow => ({
  id: r.id,
  userId: r.user_id,
  familyId: r.family_id,
  expiresAt: r.expires_at,
  revokedAt: r.revoked_at,
  revokedReason: r.revoked_reason,
});

export async function insertRefreshToken(
  q: Queryable,
  input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent?: string | undefined;
  },
): Promise<{ id: string }> {
  const { rows } = await q.query<{ id: string }>(
    `insert into refresh_tokens (user_id, family_id, token_hash, expires_at, user_agent)
     values ($1, $2, $3, $4, $5) returning id`,
    [input.userId, input.familyId, input.tokenHash, input.expiresAt, input.userAgent ?? null],
  );
  const row = rows[0];
  if (!row) throw new Error('insertRefreshToken returned no row');
  return row;
}

const SELECT_BY_HASH = `select id, user_id, family_id, expires_at, revoked_at, revoked_reason
  from refresh_tokens where token_hash = $1`;

/** Locks the row for the rest of the transaction so two refreshes cannot both rotate it. */
export async function findRefreshTokenForUpdate(
  q: Queryable,
  tokenHash: string,
): Promise<RefreshTokenRow | null> {
  const { rows } = await q.query<RefreshTokenRecord>(`${SELECT_BY_HASH} for update`, [tokenHash]);
  return rows[0] ? map(rows[0]) : null;
}

export async function findRefreshToken(
  q: Queryable,
  tokenHash: string,
): Promise<RefreshTokenRow | null> {
  const { rows } = await q.query<RefreshTokenRecord>(SELECT_BY_HASH, [tokenHash]);
  return rows[0] ? map(rows[0]) : null;
}

export async function markRotated(
  q: Queryable,
  id: string,
  replacedBy: string,
  at: Date,
): Promise<void> {
  await q.query(
    `update refresh_tokens set revoked_at = $3, revoked_reason = 'rotated', replaced_by = $2
     where id = $1`,
    [id, replacedBy, at],
  );
}

/** Revokes every still-active token in the family. */
export async function revokeFamily(
  q: Queryable,
  familyId: string,
  reason: RevokedReason,
  at: Date,
): Promise<void> {
  await q.query(
    `update refresh_tokens set revoked_at = $3, revoked_reason = $2
     where family_id = $1 and revoked_at is null`,
    [familyId, reason, at],
  );
}

/** Revokes every still-active token the user holds, across all devices. */
export async function revokeAllForUser(
  q: Queryable,
  userId: string,
  reason: RevokedReason,
  at: Date,
): Promise<void> {
  await q.query(
    `update refresh_tokens set revoked_at = $3, revoked_reason = $2
     where user_id = $1 and revoked_at is null`,
    [userId, reason, at],
  );
}
