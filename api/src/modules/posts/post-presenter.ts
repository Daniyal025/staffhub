import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import type { PostRow } from './posts.repository';
import type { PostKind, PostStatus } from './posts.schemas';

export const COVER_URL_TTL_SECONDS = 86_400;

export interface PostDepartment {
  id: string;
  name: string;
  slug: string;
}

export interface AdminPostListItem {
  id: string;
  kind: PostKind;
  title: string;
  summary: string;
  coverUrl: string | null;
  department: PostDepartment | null;
  isPinned: boolean;
  requiresAck: boolean;
  status: PostStatus;
  publishedAt: string | null;
  author: UserSummary | null;
  acknowledgedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPost extends AdminPostListItem {
  bodyMd: string;
}

export interface PresenterDeps {
  storage: FileStorage;
  clock: Clock;
}

export function coverUrlOf(deps: PresenterDeps, coverKey: string | null): string | null {
  return coverKey
    ? deps.storage.signedUrl(coverKey, { ttlSeconds: COVER_URL_TTL_SECONDS, now: deps.clock.now() })
    : null;
}

export function departmentOf(row: PostRow): PostDepartment | null {
  return row.departmentId && row.departmentName !== null && row.departmentSlug !== null
    ? { id: row.departmentId, name: row.departmentName, slug: row.departmentSlug }
    : null;
}

export function authorOf(deps: PresenterDeps, row: PostRow): UserSummary | null {
  return row.authorId && row.authorFullName !== null
    ? presentUserSummary(deps, {
        id: row.authorId,
        fullName: row.authorFullName,
        jobTitle: row.authorJobTitle ?? '',
        avatarKey: row.authorAvatarKey,
      })
    : null;
}

export function presentAdminPostListItem(deps: PresenterDeps, row: PostRow): AdminPostListItem {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    coverUrl: coverUrlOf(deps, row.coverKey),
    department: departmentOf(row),
    isPinned: row.isPinned,
    requiresAck: row.requiresAck,
    status: row.status,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    author: authorOf(deps, row),
    acknowledgedCount: row.acknowledgedCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function presentAdminPost(deps: PresenterDeps, row: PostRow): AdminPost {
  return { ...presentAdminPostListItem(deps, row), bodyMd: row.bodyMd };
}
