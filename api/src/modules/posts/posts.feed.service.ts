import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Page } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import type { FileStorage } from '../../lib/storage';
import {
  presentFeedPost,
  presentFeedPostDetail,
  type FeedPost,
  type FeedPostDetail,
} from './post-presenter';
import * as repo from './posts.repository';
import type { FeedQuery } from './posts.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

/** The signed-in reader: their workspace, and the department read from the database this request. */
export interface Reader extends repo.Viewer {
  orgId: string;
}

// Not visible and not existing look the same, so a hidden post's existence never leaks.
const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Post not found');

/** What every signed-in person reads: published posts for everyone or for their department. */
export function createPostFeedService({ db, clock, storage }: Deps) {
  const presenter = { storage, clock };

  return {
    async list(reader: Reader, query: FeedQuery): Promise<Page<FeedPost>> {
      const page = { page: query.page, pageSize: query.pageSize };
      const { rows, total } = await repo.listFeed(
        db.forOrg(reader.orgId),
        reader,
        clock.now(),
        { kind: query.kind, tsQuery: toPrefixTsQuery(query.q ?? '') },
        page,
      );
      return {
        items: rows.map((row) => presentFeedPost(presenter, row)),
        page: page.page,
        pageSize: page.pageSize,
        total,
      };
    },

    async get(reader: Reader, id: string): Promise<FeedPostDetail> {
      const row = await repo.findFeedPost(db.forOrg(reader.orgId), reader, clock.now(), id);
      if (!row) throw notFound();
      return presentFeedPostDetail(presenter, row);
    },

    /** Idempotent: a repeat returns the first acknowledgement's time. */
    async acknowledge(reader: Reader, id: string): Promise<{ acknowledgedAt: string }> {
      return db.forOrg(reader.orgId).withTransaction(async (tx) => {
        const now = clock.now();
        const post = await repo.lockVisiblePost(tx, reader, now, id);
        if (!post) throw notFound();
        if (!post.requiresAck) {
          throw new AppError(409, 'ACK_NOT_REQUIRED', 'This post does not ask for acknowledgement');
        }
        const at = await repo.acknowledgePost(tx, id, reader.userId, now);
        return { acknowledgedAt: at.toISOString() };
      });
    },
  };
}

export type PostFeedService = ReturnType<typeof createPostFeedService>;
