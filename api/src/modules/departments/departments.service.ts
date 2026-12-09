import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { slugify } from '../../lib/slug';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import * as repo from './departments.repository';
import type {
  CreateDepartmentBody,
  CreateLinkBody,
  UpdateDepartmentBody,
  UpdateLinkBody,
} from './departments.schemas';

export interface DepartmentListItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  memberCount: number;
  head: UserSummary | null;
}

export interface DepartmentLink {
  id: string;
  label: string;
  url: string;
  position: number;
}

export interface DepartmentPage extends DepartmentListItem {
  members: UserSummary[];
  links: DepartmentLink[];
}

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

const DEPARTMENT_FIELDS = ['name', 'description', 'headUserId'] as const;
const LINK_FIELDS = ['label', 'url', 'position'] as const;

export { slugify };

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Department not found');

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

function toLink(row: repo.LinkRow): DepartmentLink {
  return { id: row.id, label: row.label, url: row.url, position: row.position };
}

export function createDepartmentService({ db, clock, storage }: Deps) {
  const presenterDeps = { storage, clock };

  const toListItem = (row: repo.DepartmentListRow): DepartmentListItem => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    memberCount: row.memberCount,
    head: row.head ? presentUserSummary(presenterDeps, row.head) : null,
  });

  async function itemById(q: Queryable, id: string): Promise<DepartmentListItem> {
    const row = (await repo.listDepartments(q, { id }))[0];
    if (!row) throw notFound();
    return toListItem(row);
  }

  async function requireActiveHead(q: Queryable, headUserId: string): Promise<void> {
    if (!(await repo.isActiveUser(q, headUserId))) {
      throw new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [
        { path: 'headUserId', message: 'Must be an active user' },
      ]);
    }
  }

  /** Runs a write, turning a unique violation on name or slug into DEPARTMENT_EXISTS. */
  async function guardDuplicate<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'DEPARTMENT_EXISTS', 'A department with this name already exists');
      }
      throw error;
    }
  }

  async function lockedOrThrow(q: Queryable, id: string): Promise<repo.DepartmentRow> {
    const row = await repo.lockDepartment(q, id);
    if (!row) throw notFound();
    return row;
  }

  return {
    async list(orgId: string): Promise<DepartmentListItem[]> {
      return (await repo.listDepartments(db.forOrg(orgId))).map(toListItem);
    },

    async getPage(orgId: string, slug: string): Promise<DepartmentPage> {
      return db.forOrg(orgId).withTransaction(async (tx) => {
        const row = (await repo.listDepartments(tx, { slug }))[0];
        if (!row) throw notFound();
        const members = await repo.listActiveMembers(tx, row.id);
        const links = await repo.listLinks(tx, row.id);
        return {
          ...toListItem(row),
          members: members.map((m) => presentUserSummary(presenterDeps, m)),
          links: links.map(toLink),
        };
      });
    },

    async create(actor: Actor, input: CreateDepartmentBody): Promise<DepartmentListItem> {
      const slug = slugify(input.name);
      if (!slug) {
        throw new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [
          { path: 'name', message: 'Must contain at least one letter or digit' },
        ]);
      }
      return guardDuplicate(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          if (input.headUserId) await requireActiveHead(tx, input.headUserId);
          const row = await repo.insertDepartment(tx, {
            name: input.name,
            slug,
            description: input.description ?? '',
            headUserId: input.headUserId ?? null,
          });
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'department.created',
            entityType: 'department',
            entityId: row.id,
            changes: {
              after: {
                name: row.name,
                slug: row.slug,
                description: row.description,
                headUserId: row.headUserId,
              },
            },
            ip: actor.ip,
            at: clock.now(),
          });
          return itemById(tx, row.id);
        }),
      );
    },

    /** Renaming keeps the slug so existing links to the department page keep working. */
    async update(
      actor: Actor,
      id: string,
      input: UpdateDepartmentBody,
    ): Promise<DepartmentListItem> {
      return guardDuplicate(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const before = await lockedOrThrow(tx, id);
          const after = {
            ...before,
            name: input.name ?? before.name,
            description: input.description ?? before.description,
            headUserId: input.headUserId === undefined ? before.headUserId : input.headUserId,
          };
          if (after.headUserId && after.headUserId !== before.headUserId) {
            await requireActiveHead(tx, after.headUserId);
          }
          const changes = diffFields(before, after, [...DEPARTMENT_FIELDS]);
          if (changes) {
            await repo.updateDepartment(tx, id, after);
            await recordAudit(tx, {
              actorId: actor.id,
              action: 'department.updated',
              entityType: 'department',
              entityId: id,
              changes,
              ip: actor.ip,
              at: clock.now(),
            });
          }
          return itemById(tx, id);
        }),
      );
    },

    async remove(actor: Actor, id: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await lockedOrThrow(tx, id);
        if (await repo.departmentHasMembers(tx, id)) {
          throw new AppError(
            409,
            'DEPARTMENT_NOT_EMPTY',
            'Move or remove the department members first',
          );
        }
        if (await repo.departmentHasPosts(tx, id)) {
          throw new AppError(
            409,
            'DEPARTMENT_HAS_POSTS',
            'Move or delete the posts meant for this department first',
          );
        }
        if (await repo.departmentHasDocuments(tx, id)) {
          throw new AppError(
            409,
            'DEPARTMENT_HAS_DOCUMENTS',
            "Move or delete this department's folders first",
          );
        }
        await repo.deleteDepartment(tx, id);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'department.deleted',
          entityType: 'department',
          entityId: id,
          changes: { before: { name: row.name, slug: row.slug } },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },

    async createLink(
      actor: Actor,
      departmentId: string,
      input: CreateLinkBody,
    ): Promise<DepartmentLink> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await lockedOrThrow(tx, departmentId);
        const link = await repo.insertLink(tx, {
          departmentId,
          label: input.label,
          url: input.url,
          ...(input.position !== undefined && { position: input.position }),
        });
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'department_link.created',
          entityType: 'department_link',
          entityId: link.id,
          changes: {
            after: { departmentId, label: link.label, url: link.url, position: link.position },
          },
          ip: actor.ip,
          at: clock.now(),
        });
        return toLink(link);
      });
    },

    async updateLink(
      actor: Actor,
      departmentId: string,
      linkId: string,
      input: UpdateLinkBody,
    ): Promise<DepartmentLink> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await lockedOrThrow(tx, departmentId);
        const before = await repo.findLink(tx, departmentId, linkId);
        if (!before) throw new AppError(404, 'NOT_FOUND', 'Link not found');
        const after = {
          ...before,
          label: input.label ?? before.label,
          url: input.url ?? before.url,
          position: input.position ?? before.position,
        };
        const changes = diffFields(before, after, [...LINK_FIELDS]);
        if (!changes) return toLink(before);
        const saved = await repo.updateLink(tx, linkId, after);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'department_link.updated',
          entityType: 'department_link',
          entityId: linkId,
          changes,
          ip: actor.ip,
          at: clock.now(),
        });
        return toLink(saved);
      });
    },

    async removeLink(actor: Actor, departmentId: string, linkId: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        await lockedOrThrow(tx, departmentId);
        const link = await repo.findLink(tx, departmentId, linkId);
        if (!link) throw new AppError(404, 'NOT_FOUND', 'Link not found');
        await repo.deleteLink(tx, linkId);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'department_link.deleted',
          entityType: 'department_link',
          entityId: linkId,
          changes: {
            before: { departmentId, label: link.label, url: link.url, position: link.position },
          },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },
  };
}

export type DepartmentService = ReturnType<typeof createDepartmentService>;
