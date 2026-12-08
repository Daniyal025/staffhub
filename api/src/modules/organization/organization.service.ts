import type { Db } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { addDays, DELETION_GRACE_DAYS } from '../../lib/lifecycle-policy';
import type { OrgStatus, OrgTemplate } from '../../lib/organization-types';
import { verifyPassword } from '../../lib/password';
import { lockUsersInOrder, setUserRole } from '../users/admin-users.repository';
import { findUserById } from '../users/users.repository';
import {
  cancelWorkspaceDeletion,
  findOrganization,
  requestWorkspaceDeletion,
} from './organization.repository';

/** The organisation as GET /organization answers it. */
export interface Organization {
  id: string;
  slug: string;
  name: string;
  template: OrgTemplate;
  status: OrgStatus;
  isSandbox: boolean;
  expiresAt: string | null;
  deletionRequestedAt: string | null;
  deletionScheduledFor: string | null;
}

/** A scheduled workspace deletion, as POST /admin/organization/deletion answers it. */
export interface DeletionSchedule {
  status: 'pending_deletion';
  deletionRequestedAt: string;
  deletionScheduledFor: string;
}

const scheduledFor = (requestedAt: Date): string =>
  addDays(requestedAt, DELETION_GRACE_DAYS).toISOString();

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
      const requested = organization.deletionRequestedAt;
      return {
        id: organization.id,
        slug: organization.slug,
        name: organization.name,
        template: organization.template,
        status: organization.status,
        isSandbox: organization.isSandbox,
        expiresAt: organization.expiresAt?.toISOString() ?? null,
        deletionRequestedAt: requested?.toISOString() ?? null,
        deletionScheduledFor: requested ? scheduledFor(requested) : null,
      };
    },

    /**
     * Owner only. Moves the workspace to pending_deletion for the grace period, after the owner
     * re-enters their password and types the workspace name. Asking again keeps the first schedule.
     */
    async requestDeletion(
      actor: Actor,
      password: string,
      confirmSlug: string,
    ): Promise<DeletionSchedule> {
      const scoped = db.forOrg(actor.orgId);
      const organization = await findOrganization(scoped, actor.orgId);
      if (!organization) throw new AppError(404, 'NOT_FOUND', 'Organisation not found');
      if (organization.isSandbox) {
        throw new AppError(403, 'SANDBOX_NOT_DELETABLE', 'A demo workspace closes by itself');
      }
      const user = await findUserById(scoped, actor.id);
      if (!user || !(await verifyPassword(user.passwordHash, password))) {
        throw new AppError(400, 'PASSWORD_INCORRECT', 'Current password is incorrect');
      }
      if (confirmSlug.trim().toLowerCase() !== organization.slug.toLowerCase()) {
        throw new AppError(422, 'CONFIRMATION_MISMATCH', 'Type the workspace name to confirm');
      }
      return scoped.withTransaction(async (tx) => {
        const now = clock.now();
        const requestedAt = await requestWorkspaceDeletion(tx, now);
        if (!requestedAt) {
          throw new AppError(
            409,
            'WORKSPACE_STATE_CONFLICT',
            'This workspace cannot be deleted now',
          );
        }
        if (organization.status === 'active') {
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'organization.deletion_requested',
            entityType: 'organization',
            entityId: actor.orgId,
            ip: actor.ip,
            at: now,
          });
        }
        return {
          status: 'pending_deletion',
          deletionRequestedAt: requestedAt.toISOString(),
          deletionScheduledFor: scheduledFor(requestedAt),
        };
      });
    },

    /** Owner only. Cancels a scheduled deletion; 409 when none is pending (or it already ran). */
    async cancelDeletion(actor: Actor): Promise<{ status: 'active' }> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        if (!(await cancelWorkspaceDeletion(tx))) {
          throw new AppError(
            409,
            'WORKSPACE_NOT_PENDING_DELETION',
            'This workspace is not scheduled for deletion',
          );
        }
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'organization.deletion_cancelled',
          entityType: 'organization',
          entityId: actor.orgId,
          ip: actor.ip,
          at: clock.now(),
        });
      });
      return { status: 'active' };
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
