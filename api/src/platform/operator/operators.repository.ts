import type { Queryable } from '../../db/db';

export interface OperatorRow {
  id: string;
  email: string;
  passwordHash: string;
  totpSecret: string;
  totpLastStep: number | null;
  isActive: boolean;
}

const COLUMNS = `id, email::text as "email", password_hash as "passwordHash",
  totp_secret as "totpSecret", totp_last_step::float8 as "totpLastStep", is_active as "isActive"`;

export async function findOperatorByEmail(
  q: Queryable,
  email: string,
): Promise<OperatorRow | null> {
  const { rows } = await q.query<OperatorRow>(
    `select ${COLUMNS} from platform_operators where email = $1`,
    [email],
  );
  return rows[0] ?? null;
}

export async function findOperatorById(q: Queryable, id: string): Promise<OperatorRow | null> {
  const { rows } = await q.query<OperatorRow>(
    `select ${COLUMNS} from platform_operators where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * Records a successful sign-in and claims its TOTP step. Returns false when the step (or a later one)
 * was already used, which happens on a replay or when two sign-ins race with one code.
 */
export async function claimTotpStep(
  q: Queryable,
  id: string,
  step: number,
  now: Date,
): Promise<boolean> {
  const { rowCount } = await q.query(
    `update platform_operators set totp_last_step = $2, last_login_at = $3
      where id = $1 and is_active and (totp_last_step is null or totp_last_step < $2)`,
    [id, step, now],
  );
  return rowCount === 1;
}

/** Inserts an operator. Returns null when the email is already taken. */
export async function insertOperator(
  q: Queryable,
  input: { email: string; passwordHash: string; totpSecret: string },
): Promise<string | null> {
  const { rows } = await q.query<{ id: string }>(
    `insert into platform_operators (email, password_hash, totp_secret) values ($1, $2, $3)
     on conflict (email) do nothing
     returning id`,
    [input.email, input.passwordHash, input.totpSecret],
  );
  return rows[0]?.id ?? null;
}
