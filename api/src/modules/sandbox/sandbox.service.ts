import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL } from '../../lib/sandbox';
import type { AuthResult, AuthService } from '../auth/auth.service';
import { touchLastActive } from '../organization/organization.repository';
import { findActor, findUserByEmail } from '../users/users.repository';
import type { SandboxPersona } from './sandbox.schemas';

const PERSONA_EMAILS: Record<SandboxPersona, string> = {
  admin: DEMO_ADMIN_EMAIL,
  employee: DEMO_EMPLOYEE_EMAIL,
};

interface Deps {
  db: Db;
  clock: Clock;
  auth: Pick<AuthService, 'startSession'>;
}

export interface PersonaService {
  /**
   * Signs the caller in as one of the sandbox's demo accounts, in the same workspace.
   * Answers 403 NOT_A_SANDBOX in a real workspace.
   */
  switchPersona(
    caller: { orgId: string; userId: string },
    persona: SandboxPersona,
    userAgent?: string,
  ): Promise<AuthResult>;
}

export function createPersonaService({ db, clock, auth }: Deps): PersonaService {
  return {
    async switchPersona(caller, persona, userAgent) {
      return db.forOrg(caller.orgId).withTransaction(async (tx) => {
        const actor = await findActor(tx, caller.userId);
        if (!actor?.orgIsSandbox) {
          throw new AppError(403, 'NOT_A_SANDBOX', 'Only a demo workspace can switch persona');
        }
        const target = await findUserByEmail(tx, PERSONA_EMAILS[persona]);
        if (!target?.isActive) {
          throw new AppError(403, 'ACCOUNT_DISABLED', 'This demo account has been deactivated');
        }
        const result = await auth.startSession(tx, caller.orgId, target, userAgent);
        await touchLastActive(tx, clock.now());
        return result;
      });
    },
  };
}
