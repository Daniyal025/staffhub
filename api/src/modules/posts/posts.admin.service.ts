import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { Page, PageQuery } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import type { FileStorage } from '../../lib/storage';
import { notifyAnnouncementIfDue } from './announcement-notifications';
import {
  presentAdminPost,
  presentAdminPostListItem,
  type AdminPost,
  type AdminPostListItem,
} from './post-presenter';
import * as repo from './posts.repository';
import type {
  AdminPostsQuery,
  CreatePostBody,
  PostStatus,
  PublishPostBody,
  UpdatePostBody,
} from './posts.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

/** How far ahead a post may be scheduled. */
export const MAX_SCHEDULE_DAYS = 365;
const DAY_MS = 86_400_000;

/** The fields an edit records in the audit log. The body is too large: only "changed" is kept. */
const AUDITED_FIELDS = ['title', 'summary', 'departmentId', 'isPinned', 'requiresAck'] as const;

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Post not found');

const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

const invalidTransition = (from: PostStatus, action: string): AppError =>
  new AppError(409, 'POST_INVALID_TRANSITION', `A ${from} post cannot be ${action}`);

export function createAdminPostService({ db, clock, storage }: Deps) {
  const presenter = { storage, clock };

  async function lockedOrThrow(tx: Queryable, id: string): Promise<repo.PostRow> {
    if (!(await repo.lockPost(tx, id))) throw notFound();
    const row = await repo.findPost(tx, id);
    if (!row) throw notFound();
    return row;
  }

  async function reload(tx: Queryable, id: string): Promise<AdminPost> {
    const row = await repo.findPost(tx, id);
    if (!row) throw notFound();
    return presentAdminPost(presenter, row);
  }

  async function requireDepartment(tx: Queryable, departmentId: string | null): Promise<void> {
    if (departmentId && !(await repo.departmentExists(tx, departmentId))) {
      throw invalid('departmentId', 'Must be a department in this workspace');
    }
  }

  function requireAckAllowed(kind: string, requiresAck: boolean): void {
    if (requiresAck && kind !== 'announcement') {
      throw invalid('requiresAck', 'Only announcements can require acknowledgement');
    }
  }

  /** Runs one status change: checks the current status, applies it, and records the audit row. */
  async function transition(
    actor: Actor,
    id: string,
    change: {
      from: PostStatus[];
      to: PostStatus;
      action: 'published' | 'unpublished' | 'archived';
      verb: string;
      publishedAt: (row: repo.PostRow, now: Date) => Date | null;
    },
  ): Promise<AdminPost> {
    return db.forOrg(actor.orgId).withTransaction(async (tx) => {
      const row = await lockedOrThrow(tx, id);
      if (!change.from.includes(row.status)) throw invalidTransition(row.status, change.verb);
      const now = clock.now();
      const publishedAt = change.publishedAt(row, now);
      await repo.setPostStatus(tx, id, change.to, publishedAt);
      await recordAudit(tx, {
        actorId: actor.id,
        action: `post.${change.action}`,
        entityType: 'post',
        entityId: id,
        changes: {
          before: { status: row.status, publishedAt: row.publishedAt },
          after: { status: change.to, publishedAt },
        },
        ip: actor.ip,
        at: now,
      });
      if (change.to === 'published') await notifyAnnouncementIfDue(tx, id, now);
      return reload(tx, id);
    });
  }

  return {
    async list(orgId: string, query: AdminPostsQuery): Promise<Page<AdminPostListItem>> {
      const page: PageQuery = { page: query.page, pageSize: query.pageSize };
      const { rows, total } = await repo.listAdminPosts(
        db.forOrg(orgId),
        {
          status: query.status,
          kind: query.kind,
          departmentId: query.departmentId,
          tsQuery: toPrefixTsQuery(query.q ?? ''),
          now: clock.now(),
        },
        page,
      );
      return {
        items: rows.map((row) => presentAdminPostListItem(presenter, row)),
        page: page.page,
        pageSize: page.pageSize,
        total,
      };
    },

    async get(orgId: string, id: string): Promise<AdminPost> {
      const row = await repo.findPost(db.forOrg(orgId), id);
      if (!row) throw notFound();
      return presentAdminPost(presenter, row);
    },

    /** Every new post starts as a draft. */
    async create(actor: Actor, input: CreatePostBody): Promise<AdminPost> {
      const requiresAck = input.requiresAck ?? false;
      requireAckAllowed(input.kind, requiresAck);
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const departmentId = input.departmentId ?? null;
        await requireDepartment(tx, departmentId);
        const now = clock.now();
        const id = await repo.insertPost(tx, {
          kind: input.kind,
          title: input.title,
          summary: input.summary ?? '',
          bodyMd: input.bodyMd ?? '',
          departmentId,
          isPinned: input.isPinned ?? false,
          requiresAck,
          authorId: actor.id,
          now,
        });
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'post.created',
          entityType: 'post',
          entityId: id,
          changes: {
            after: {
              kind: input.kind,
              title: input.title,
              departmentId,
              isPinned: input.isPinned ?? false,
              requiresAck,
            },
          },
          ip: actor.ip,
          at: now,
        });
        return reload(tx, id);
      });
    },

    async update(actor: Actor, id: string, input: UpdatePostBody): Promise<AdminPost> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await lockedOrThrow(tx, id);
        const next: repo.PostEdits = {
          title: input.title ?? row.title,
          summary: input.summary ?? row.summary,
          bodyMd: input.bodyMd ?? row.bodyMd,
          departmentId: input.departmentId !== undefined ? input.departmentId : row.departmentId,
          isPinned: input.isPinned ?? row.isPinned,
          requiresAck: input.requiresAck ?? row.requiresAck,
        };
        requireAckAllowed(row.kind, next.requiresAck);
        if (next.departmentId !== row.departmentId) await requireDepartment(tx, next.departmentId);
        const diff = diffFields(row, { ...row, ...next }, [...AUDITED_FIELDS]);
        const bodyChanged = next.bodyMd !== row.bodyMd;
        if (!diff && !bodyChanged) return presentAdminPost(presenter, row);
        const now = clock.now();
        await repo.updatePost(tx, id, next);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'post.updated',
          entityType: 'post',
          entityId: id,
          changes: {
            before: diff?.before ?? {},
            after: diff?.after ?? {},
            ...(bodyChanged && { bodyChanged: true }),
          },
          ip: actor.ip,
          at: now,
        });
        return reload(tx, id);
      });
    },

    async remove(actor: Actor, id: string): Promise<void> {
      await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await lockedOrThrow(tx, id);
        await repo.deletePost(tx, id);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'post.deleted',
          entityType: 'post',
          entityId: id,
          changes: { before: { title: row.title, kind: row.kind, status: row.status } },
          ip: actor.ip,
          at: clock.now(),
        });
      });
    },

    /** Draft to published, now or at a later time; a live announcement notifies its audience. */
    async publish(actor: Actor, id: string, input: PublishPostBody): Promise<AdminPost> {
      const now = clock.now();
      let at: Date | null = null;
      if (input?.publishedAt) {
        at = new Date(input.publishedAt);
        if (at.getTime() < now.getTime()) throw invalid('publishedAt', 'Must not be in the past');
        if (at.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * DAY_MS) {
          throw invalid('publishedAt', `Must be at most ${String(MAX_SCHEDULE_DAYS)} days ahead`);
        }
      }
      return transition(actor, id, {
        from: ['draft'],
        to: 'published',
        action: 'published',
        verb: 'published',
        publishedAt: (_row, current) => at ?? current,
      });
    },

    /** Back to draft, from published (which also cancels a schedule) or archived. */
    async unpublish(actor: Actor, id: string): Promise<AdminPost> {
      return transition(actor, id, {
        from: ['published', 'archived'],
        to: 'draft',
        action: 'unpublished',
        verb: 'unpublished',
        publishedAt: () => null,
      });
    },

    async archive(actor: Actor, id: string): Promise<AdminPost> {
      return transition(actor, id, {
        from: ['published'],
        to: 'archived',
        action: 'archived',
        verb: 'archived',
        publishedAt: (row) => row.publishedAt,
      });
    },
  };
}

export type AdminPostService = ReturnType<typeof createAdminPostService>;
