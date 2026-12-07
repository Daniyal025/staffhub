import type { Db } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { OrgTemplate } from '../../lib/organization-types';
import { lockUsersInOrder, setUserRole } from '../users/admin-users.repository';
import { findUserById } from '../users/users.repository';
import { findOrganization } from './organization.repository';

/** The organisation as GET /organization answers it. */
export interface Organization {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  isSandbox: boolean;
  expiresAt: string | null;
}

interface Deps {
  db: Db;
  clock: Clock;
}

const invalidTarget = (detail: string): AppError =>
  new AppError(422, 'TRANSFER_TARGET_INVALID', detail);

export function createOrganizationService({ db, clock }: Deps) {
  return {
    async get(orgId: string): Promise<Organization> {
      const organization = await findOrganization(db.forOrg(orgId), orgId);
      if (!organization) throw new AppError(404, 'NOT_FOUND', 'Organisation not found');
      return { ...organization, expiresAt: organization.expiresAt?.toISOString() ?? null };
    },

    /** Makes an active admin the owner and the caller an admin, if the caller is still the owner. */
    async transferOwnership(actor: Actor, userId: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        // Concurrent transfers all lock the owner's row, so they run one at a time.
        await lockUsersInOrder(tx, [actor.id, userId]);

        const caller = await findUserById(tx, actor.id);
        if (caller?.role !== 'owner' || !caller.isActive) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only the organisation owner can transfer ownership',
          );
        }
        if (userId === actor.id) throw invalidTarget('You already own this organisation');
        const target = await findUserById(tx, userId);
        if (!target) throw new AppError(404, 'NOT_FOUND', 'User not found');
        if (target.role !== 'admin' || !target.isActive) {
          throw invalidTarget('Ownership can only go to an active admin');
        }

        // Demote first: at most one owner per organisation is enforced by a unique index.
        await setUserRole(tx, actor.id, 'admin');
        await setUserRole(tx, userId, 'owner');
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'organization.ownership_transferred',
          entityType: 'organization',
          entityId: actor.orgId,
          changes: { before: { ownerId: actor.id }, after: { ownerId: userId } },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },
  };
}

export type OrganizationService = ReturnType<typeof createOrganizationService>;
