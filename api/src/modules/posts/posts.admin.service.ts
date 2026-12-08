import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { detectImageType, IMAGE_FILE_TYPES } from '../../lib/image-type';
import type { Logger } from '../../lib/logger';
import type { Page, PageQuery } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import { SANDBOX_MAX_UPLOAD_BYTES } from '../../lib/sandbox';
import type { FileStorage } from '../../lib/storage';
import { findOrganization } from '../organization/organization.repository';
import { notifyAnnouncementIfDue } from './announcement-notifications';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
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

export interface ReadStatistics {
  audienceCount: number;
  acknowledgedCount: number;
  acknowledged: { user: UserSummary; acknowledgedAt: string }[];
  pending: UserSummary[];
}

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Post not found');

const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

const invalidTransition = (from: PostStatus, action: string): AppError =>
  new AppError(409, 'POST_INVALID_TRANSITION', `A ${from} post cannot be ${action}`);

export function createAdminPostService({ db, clock, storage, logger }: Deps) {
  const presenter = { storage, clock };

  /** File clean-up must never fail a request that already committed; log and move on. */
  async function deleteQuietly(key: string): Promise<void> {
    try {
      await storage.delete(key);
    } catch (error) {
      logger.warn({ err: error, key }, 'Could not delete a stored cover file');
    }
  }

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

    /** Who has acknowledged the post, and who in today's audience has not yet. */
    async readStatistics(orgId: string, id: string): Promise<ReadStatistics> {
      return db.forOrg(orgId).withTransaction(async (tx) => {
        const row = await repo.findPost(tx, id);
        if (!row) throw notFound();
        const audience = await repo.listAudience(tx, row.departmentId);
        const acknowledgements = await repo.listAcknowledgements(tx, id);
        const acknowledgedIds = new Set(acknowledgements.map((a) => a.id));
        const pending = audience.filter((u) => !acknowledgedIds.has(u.id));
        return {
          audienceCount: audience.length,
          // Out of today's audience, so the figure never reads "all done" while people are pending.
          acknowledgedCount: audience.length - pending.length,
          acknowledged: acknowledgements.map((a) => ({
            user: presentUserSummary(presenter, a),
            acknowledgedAt: a.acknowledgedAt.toISOString(),
          })),
          pending: pending.map((u) => presentUserSummary(presenter, u)),
        };
      });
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

    /** Deletes the post (acknowledgements cascade); its cover file goes after the commit. */
    async remove(actor: Actor, id: string): Promise<void> {
      const coverKey = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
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
        return row.coverKey;
      });
      if (coverKey) await deleteQuietly(coverKey);
    },

    /** Stores the new file first, swaps the key in one transaction, then drops the old file. */
    async setCover(actor: Actor, id: string, file: Buffer): Promise<AdminPost> {
      // Demo workspaces take smaller files; only a file over that limit needs the lookup.
      if (file.length > SANDBOX_MAX_UPLOAD_BYTES) {
        const org = await findOrganization(db.forOrg(actor.orgId), actor.orgId);
        if (org?.isSandbox) {
          throw new AppError(
            413,
            'FILE_TOO_LARGE',
            'In a demo workspace the image must be 1 MB or smaller',
          );
        }
      }
      const type = detectImageType(file);
      if (!type) {
        throw new AppError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'The cover must be a PNG, JPEG or WebP image',
        );
      }
      const { extension, contentType } = IMAGE_FILE_TYPES[type];
      const key = `orgs/${actor.orgId}/posts/${id}/${randomUUID()}.${extension}`;
      await storage.put(key, file, contentType);

      let result: { post: AdminPost; oldKey: string | null };
      try {
        result = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await lockedOrThrow(tx, id);
          await repo.setCoverKey(tx, id, key);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'post.cover_updated',
            entityType: 'post',
            entityId: id,
            changes: { before: { coverKey: row.coverKey }, after: { coverKey: key } },
            ip: actor.ip,
            at: clock.now(),
          });
          return { post: await reload(tx, id), oldKey: row.coverKey };
        });
      } catch (error) {
        await deleteQuietly(key);
        throw error;
      }
      if (result.oldKey) await deleteQuietly(result.oldKey);
      return result.post;
    },

    /** Clears the cover. Having none already is fine. */
    async removeCover(actor: Actor, id: string): Promise<void> {
      const oldKey = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await lockedOrThrow(tx, id);
        if (!row.coverKey) return null;
        await repo.setCoverKey(tx, id, null);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'post.cover_removed',
          entityType: 'post',
          entityId: id,
          changes: { before: { coverKey: row.coverKey }, after: { coverKey: null } },
          ip: actor.ip,
          at: clock.now(),
        });
        return row.coverKey;
      });
      if (oldKey) await deleteQuietly(oldKey);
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
