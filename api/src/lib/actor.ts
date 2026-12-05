import type { Request } from 'express';
import { authOf } from '../middleware/auth';

/** Who is making an admin change, for the audit row. */
export interface Actor {
  id: string;
  orgId: string;
  ip: string | null;
}

/** The authenticated caller as an Actor. Use only on routes behind requireAuth. */
export function actorOf(req: Request): Actor {
  const auth = authOf(req);
  return { id: auth.userId, orgId: auth.orgId, ip: req.ip ?? null };
}
