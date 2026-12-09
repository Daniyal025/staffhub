import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { toPrefixTsQuery } from '../../lib/search';
import type { FileStorage } from '../../lib/storage';
import type { Role } from '../../lib/tokens';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import * as repo from './search.repository';
import type { SearchQuery } from './search.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

export interface SearchViewer {
  orgId: string;
  role: Role;
  departmentId: string | null;
}

export interface SearchResults {
  people: (UserSummary & { department: { id: string; name: string } | null })[];
  posts: { id: string; kind: string; title: string; summary: string; publishedAt: string }[];
  documents: {
    id: string;
    title: string;
    folder: { id: string; name: string } | null;
    updatedAt: string;
  }[];
}

/** One search box across people, posts and documents, each group limited to what the viewer may see. */
export function createSearchService({ db, clock, storage }: Deps) {
  const deps = { storage, clock };
  return {
    async search(viewer: SearchViewer, query: SearchQuery): Promise<SearchResults> {
      const tsQuery = toPrefixTsQuery(query.q);
      if (!tsQuery) return { people: [], posts: [], documents: [] };
      const q = db.forOrg(viewer.orgId);
      const isAdmin = viewer.role === 'admin' || viewer.role === 'owner';
      const [people, posts, documents] = await Promise.all([
        repo.searchPeople(q, tsQuery, query.limit),
        repo.searchPosts(q, viewer, tsQuery, clock.now(), query.limit),
        repo.searchDocuments(
          q,
          { isAdmin, departmentId: viewer.departmentId },
          tsQuery,
          query.limit,
        ),
      ]);
      return {
        people: people.map((p) => ({ ...presentUserSummary(deps, p), department: p.department })),
        posts: posts.map((p) => ({
          id: p.id,
          kind: p.kind,
          title: p.title,
          summary: p.summary,
          publishedAt: p.publishedAt.toISOString(),
        })),
        documents: documents.map((d) => ({
          id: d.id,
          title: d.title,
          folder: d.folder,
          updatedAt: d.updatedAt.toISOString(),
        })),
      };
    },
  };
}

export type SearchService = ReturnType<typeof createSearchService>;
