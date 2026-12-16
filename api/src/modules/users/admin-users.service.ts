import { unassignTicketsOf } from '../helpdesk/helpdesk.repository';
import { cancelPendingForUser } from '../leave/leave.repository';
import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { toCsv } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import type { Page, PageQuery } from '../../lib/pagination';
import type { FileStorage } from '../../lib/storage';
import type { PasswordTokenService } from '../password-tokens/password-tokens.service';
import * as repo from './admin-users.repository';
import type { CreateAdminUserBody, UpdateAdminUserBody } from './admin-users.schemas';

/** The most rows one invite import may carry. */
export const MAX_IMPORT_ROWS = 100;
import { createUserPresenter } from './user-presenter';
import { revokeAllForUser } from '../auth/refresh-tokens.repository';
import { findUserById, insertUser, lockUser, setUserActive } from './users.repository';
import type { PublicUser } from './users.types';

export interface AdminUser extends PublicUser {
  phone: string | null;
  extension: string | null;
  location: string | null;
  managerId: string | null;
  isActive: boolean;
  isDeleted: boolean;
  hiredOn: string | null;
  createdAt: string;
  departmentName: string | null;
}

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  passwordTokens: PasswordTokenService;
  /** Invitations one workspace may send per UTC day. */
  invitesPerDay: number;
}

/** The literal hash of an invited user: verifyPassword never matches it, so no login works. */
const INVITED_PASSWORD_HASH = '!invited';

const EDITABLE_FIELDS = [
  'email',
  'fullName',
  'jobTitle',
  'phone',
  'extension',
  'location',
  'departmentId',
  'managerId',
  'role',
  'hiredOn',
] as const satisfies (keyof repo.EditableUser)[];

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'User not found');

const userDeleted = (): AppError =>
  new AppError(409, 'USER_DELETED', 'This person deleted their account; it cannot be changed');

const ownerProtected = (): AppError =>
  new AppError(
    403,
    'OWNER_PROTECTED',
    'The organisation owner cannot be changed this way; transfer ownership first',
  );

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

const invalidReference = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

export function createAdminUserService({
  db,
  clock,
  storage,
  passwordTokens,
  invitesPerDay,
}: Deps) {
  const present = createUserPresenter({ storage, clock });

  const toAdminUser = (row: repo.AdminUserRow): AdminUser => ({
    ...present(row),
    phone: row.phone,
    extension: row.extension,
    location: row.location,
    managerId: row.managerId,
    isActive: row.isActive,
    isDeleted: row.deletedAt !== null,
    hiredOn: row.hiredOn,
    createdAt: row.createdAt.toISOString(),
    departmentName: row.departmentName,
  });

  async function adminUserById(q: Queryable, id: string): Promise<AdminUser> {
    const row = await repo.findAdminUser(q, id);
    if (!row) throw notFound();
    return toAdminUser(row);
  }

  /**
   * Runs a write, turning a unique violation (only the email is unique) into EMAIL_TAKEN. path
   * names the email field the collision belongs to, for a batch.
   */
  async function guardDuplicateEmail<T>(fn: () => Promise<T>, path?: string): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (isUniqueViolation(error)) {
        const message = 'A user with this email already exists';
        throw new AppError(409, 'EMAIL_TAKEN', message, path ? [{ path, message }] : undefined);
      }
      throw error;
    }
  }

  async function requireDepartment(q: Queryable, departmentId: string, prefix = ''): Promise<void> {
    if (!(await repo.departmentExists(q, departmentId))) {
      throw invalidReference(`${prefix}departmentId`, 'Department not found');
    }
  }

  async function requireManager(q: Queryable, managerId: string, prefix = ''): Promise<void> {
    if (!(await repo.userExists(q, managerId))) {
      throw invalidReference(`${prefix}managerId`, 'Manager not found');
    }
  }

  /** Refuses with USER_LIMIT_REACHED when `count` more active users would exceed max_users. */
  async function requireRoomForActiveUser(q: Queryable, count = 1): Promise<void> {
    await repo.lockUserLimit(q);
    const [active, max] = await Promise.all([repo.countActiveUsers(q), repo.findMaxUsers(q)]);
    if (active + count > max) {
      throw new AppError(
        422,
        'USER_LIMIT_REACHED',
        `This workspace has reached its limit of ${max} active users`,
      );
    }
  }

  /** Refuses with INVITE_LIMIT_REACHED when `count` more invitations would pass today's limit. */
  async function requireInviteAllowance(q: Queryable, count = 1): Promise<void> {
    const now = clock.now();
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if ((await repo.countInvitesSince(q, midnight)) + count > invitesPerDay) {
      throw new AppError(
        429,
        'INVITE_LIMIT_REACHED',
        'This workspace has sent its daily limit of invitations; try again tomorrow',
      );
    }
  }

  /**
   * Creates one invited user in the caller's transaction: checks its references, issues the
   * invitation (queuing its mail) and writes the user.created audit row. Returns the new id.
   * prefix places reference errors at the row of a batch, such as "users.3.".
   */
  async function inviteOne(
    tx: Queryable,
    actor: Actor,
    input: CreateAdminUserBody,
    prefix = '',
  ): Promise<string> {
    if (input.departmentId) await requireDepartment(tx, input.departmentId, prefix);
    if (input.managerId) await requireManager(tx, input.managerId, prefix);
    const user = await insertUser(tx, {
      email: input.email,
      passwordHash: INVITED_PASSWORD_HASH,
      fullName: input.fullName,
      ...(input.jobTitle !== undefined && { jobTitle: input.jobTitle }),
      ...(input.role !== undefined && { role: input.role }),
      ...(input.departmentId !== undefined && { departmentId: input.departmentId }),
      ...(input.managerId !== undefined && { managerId: input.managerId }),
      ...(input.hiredOn !== undefined && { hiredOn: input.hiredOn }),
    });
    await passwordTokens.issue(tx, actor.orgId, user, 'invite');
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'user.created',
      entityType: 'user',
      entityId: user.id,
      changes: {
        after: {
          email: user.email,
          fullName: user.fullName,
          jobTitle: user.jobTitle,
          role: user.role,
          departmentId: user.departmentId,
          managerId: user.managerId,
          hiredOn: user.hiredOn,
        },
      },
      ip: actor.ip,
      at: clock.now(),
    });
    return user.id;
  }

  const CSV_HEADER = [
    'Name',
    'Email',
    'Job title',
    'Department',
    'Role',
    'Status',
    'Phone',
    'Extension',
    'Location',
    'Hired on',
  ];

  return {
    async list(
      orgId: string,
      filters: repo.AdminUserFilters,
      page: PageQuery,
    ): Promise<Page<AdminUser>> {
      const { rows, total } = await repo.listAdminUsers(db.forOrg(orgId), filters, page);
      return { items: rows.map(toAdminUser), page: page.page, pageSize: page.pageSize, total };
    },

    get(orgId: string, id: string): Promise<AdminUser> {
      return adminUserById(db.forOrg(orgId), id);
    },

    async create(actor: Actor, input: CreateAdminUserBody): Promise<AdminUser> {
      return guardDuplicateEmail(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          await requireRoomForActiveUser(tx);
          await requireInviteAllowance(tx);
          return adminUserById(tx, await inviteOne(tx, actor, input));
        }),
      );
    },

    /**
     * Invites every row or none, in one transaction: room for all of them as active users and
     * as today's invitations is checked once, then each row goes through the same path as create.
     */
    async importInvites(actor: Actor, rows: CreateAdminUserBody[]): Promise<AdminUser[]> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await requireRoomForActiveUser(tx, rows.length);
        await requireInviteAllowance(tx, rows.length);
        const ids: string[] = [];
        for (const [index, input] of rows.entries()) {
          ids.push(
            await guardDuplicateEmail(
              () => inviteOne(tx, actor, input, `users.${String(index)}.`),
              `users.${String(index)}.email`,
            ),
          );
        }
        const created: AdminUser[] = [];
        for (const id of ids) created.push(await adminUserById(tx, id));
        return created;
      });
    },

    async update(actor: Actor, id: string, input: UpdateAdminUserBody): Promise<AdminUser> {
      return guardDuplicateEmail(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          // A role change also locks every active admin (in id order) for the last-admin count.
          if (input.role === undefined) await lockUser(tx, id, 'update');
          else await repo.lockUserAndActiveAdmins(tx, id);

          const before = await repo.findAdminUser(tx, id);
          if (!before) throw notFound();
          if (before.deletedAt) throw userDeleted();

          const emailChanged = input.email !== undefined && input.email !== before.email;
          const roleChanged = input.role !== undefined && input.role !== before.role;

          // Only the owner may change the owner's email: otherwise an admin could redirect the
          // owner's password reset to an address they control.
          if (before.role === 'owner' && (roleChanged || (emailChanged && actor.id !== id))) {
            throw ownerProtected();
          }
          if (roleChanged && actor.id === id) {
            throw new AppError(409, 'CANNOT_MODIFY_SELF', 'You cannot change your own role');
          }
          if (
            roleChanged &&
            before.role === 'admin' &&
            before.isActive &&
            (await repo.countOtherActiveAdmins(tx, id)) === 0
          ) {
            throw new AppError(409, 'LAST_ADMIN', 'At least one active admin must remain');
          }

          const after: repo.EditableUser = {
            email: input.email ?? before.email,
            fullName: input.fullName ?? before.fullName,
            jobTitle: input.jobTitle ?? before.jobTitle,
            phone: input.phone === undefined ? before.phone : input.phone,
            extension: input.extension === undefined ? before.extension : input.extension,
            location: input.location === undefined ? before.location : input.location,
            departmentId:
              input.departmentId === undefined ? before.departmentId : input.departmentId,
            managerId: input.managerId === undefined ? before.managerId : input.managerId,
            role: input.role ?? before.role,
            hiredOn: input.hiredOn === undefined ? before.hiredOn : input.hiredOn,
          };

          if (after.departmentId && after.departmentId !== before.departmentId) {
            await requireDepartment(tx, after.departmentId);
          }
          if (after.managerId && after.managerId !== before.managerId) {
            await repo.lockManagerChanges(tx);
            await requireManager(tx, after.managerId);
            if (await repo.wouldCreateCycle(tx, after.managerId, id)) {
              throw new AppError(
                422,
                'MANAGER_CYCLE',
                'A user cannot be their own manager, directly or through the reporting chain',
              );
            }
          }

          // A changed address of someone still invited gets a new invite, which counts against
          // the day's cap like any other.
          if (
            emailChanged &&
            (await findUserById(tx, id))?.passwordHash === INVITED_PASSWORD_HASH
          ) {
            await requireInviteAllowance(tx);
          }

          const changes = diffFields<repo.EditableUser>(before, after, [...EDITABLE_FIELDS]);
          if (changes) {
            await repo.updateUserFields(tx, id, after);
            // Someone who stops being an admin can no longer work tickets.
            if (before.role === 'admin' && after.role === 'employee') {
              await unassignTicketsOf(tx, id, actor.id, clock.now());
            }
            if (emailChanged) {
              // Links sent to the old address must not survive; a pending invite goes to the new one.
              await passwordTokens.revokeOpenTokens(tx, id, clock.now());
              const updated = await findUserById(tx, id);
              if (updated?.passwordHash === INVITED_PASSWORD_HASH) {
                await passwordTokens.issue(tx, actor.orgId, updated, 'invite');
              }
            }
            await recordAudit(tx, {
              actorId: actor.id,
              action: 'user.updated',
              entityType: 'user',
              entityId: id,
              changes,
              ip: actor.ip,
              at: clock.now(),
            });
          }
          return adminUserById(tx, id);
        }),
      );
    },

    async deactivate(actor: Actor, id: string): Promise<AdminUser> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        // Deactivating an admin can leave no active admin, so take the same locks as a role change.
        await repo.lockUserAndActiveAdmins(tx, id);
        const before = await repo.findAdminUser(tx, id);
        if (!before) throw notFound();
        if (actor.id === id) {
          throw new AppError(409, 'CANNOT_MODIFY_SELF', 'You cannot deactivate your own account');
        }
        if (before.role === 'owner') throw ownerProtected();
        if (!before.isActive) return toAdminUser(before);
        if (before.role === 'admin' && (await repo.countOtherActiveAdmins(tx, id)) === 0) {
          throw new AppError(409, 'LAST_ADMIN', 'At least one active admin must remain');
        }
        const now = clock.now();
        await setUserActive(tx, id, false);
        await cancelPendingForUser(tx, id, now);
        await unassignTicketsOf(tx, id, actor.id, now);
        await revokeAllForUser(tx, id, 'deactivated', now);
        await passwordTokens.revokeOpenTokens(tx, id, now);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'user.deactivated',
          entityType: 'user',
          entityId: id,
          changes: { before: { isActive: true }, after: { isActive: false } },
          ip: actor.ip,
          at: now,
        });
        return adminUserById(tx, id);
      });
    },

    async reactivate(actor: Actor, id: string): Promise<AdminUser> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await lockUser(tx, id, 'update');
        const before = await repo.findAdminUser(tx, id);
        if (!before) throw notFound();
        if (before.deletedAt) throw userDeleted();
        if (before.isActive) return toAdminUser(before);
        await requireRoomForActiveUser(tx);
        await setUserActive(tx, id, true);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'user.reactivated',
          entityType: 'user',
          entityId: id,
          changes: { before: { isActive: false }, after: { isActive: true } },
          ip: actor.ip,
          at: clock.now(),
        });
        return adminUserById(tx, id);
      });
    },

    async sendPasswordReset(actor: Actor, id: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await lockUser(tx, id, 'update');
        const user = await findUserById(tx, id);
        if (!user) throw notFound();
        if (user.deletedAt) throw userDeleted();
        if (user.role === 'owner') throw ownerProtected();
        if (!user.isActive) {
          throw new AppError(422, 'VALIDATION_FAILED', 'Reactivate the user first');
        }
        await passwordTokens.issue(tx, actor.orgId, user, 'reset');
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'user.password_reset_sent',
          entityType: 'user',
          entityId: id,
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },

    /** The filtered users as CSV text (UTF-8 BOM first) and the download filename. */
    async exportCsv(
      actor: Actor,
      filters: repo.AdminUserFilters,
    ): Promise<{ csv: string; filename: string }> {
      const now = clock.now();
      const rows = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const found = await repo.listAdminUsersForExport(tx, filters);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'user.exported',
          entityType: 'user',
          entityId: null,
          changes: { count: found.length },
          ip: actor.ip,
          at: now,
        });
        return found;
      });
      const body = rows.map((r) => [
        r.fullName,
        r.email,
        r.jobTitle,
        r.departmentName ?? '',
        r.role,
        r.isActive ? 'Active' : 'Inactive',
        r.phone ?? '',
        r.extension ?? '',
        r.location ?? '',
        r.hiredOn ?? '',
      ]);
      return {
        csv: `\uFEFF${toCsv([CSV_HEADER, ...body])}`,
        filename: `staffhub-users-${now.toISOString().slice(0, 10)}.csv`,
      };
    },
  };
}

export type AdminUserService = ReturnType<typeof createAdminUserService>;
