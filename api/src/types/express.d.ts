import type { Role } from '../lib/tokens';

declare global {
  namespace Express {
    interface Request {
      /** Query values parsed by the validate middleware (Express 5 makes req.query read-only). */
      validatedQuery?: unknown;
      /** The authenticated caller, set by requireAuth. */
      auth?: { orgId: string; userId: string; role: Role; departmentId: string | null };
      /** The signed-in operator, set by requireOperator. */
      operator?: { id: string };
    }
  }
}

export {};
