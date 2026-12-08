import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';
import type { PostKind, PostStatus, PostStatusFilter } from './posts.schemas';

/** A post with its department and author, as every post response needs it. */
export interface PostRow {
  id: string;
  kind: PostKind;
  title: string;
  summary: string;
  bodyMd: string;
  coverKey: string | null;
  departmentId: string | null;
  departmentName: string | null;
  departmentSlug: string | null;
  isPinned: boolean;
  requiresAck: boolean;
  status: PostStatus;
  publishedAt: Date | null;
  authorId: string | null;
  authorFullName: string | null;
  authorJobTitle: string | null;
  authorAvatarKey: string | null;
  acknowledgedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export const POST_COLUMNS = `
  p.id, p.kind, p.title, p.summary, p.body_md as "bodyMd", p.cover_key as "coverKey",
  p.department_id as "departmentId", d.name as "departmentName", d.slug as "departmentSlug",
  p.is_pinned as "isPinned", p.requires_ack as "requiresAck", p.status,
  p.published_at as "publishedAt", p.author_id as "authorId",
  u.full_name as "authorFullName", u.job_title as "authorJobTitle",
  u.avatar_key as "authorAvatarKey",
  (select count(*) from post_acknowledgements a where a.post_id = p.id)::int as "acknowledgedCount",
  p.created_at as "createdAt", p.updated_at as "updatedAt"`;

export const POST_JOINS = `
  from posts p
  left join departments d on d.id = p.department_id
  left join users u on u.id = p.author_id`;

/**
 * The one rule for who may see a post (spec §7.3): published, its time has come, and meant for
 * everyone or for the caller's department. `nowParam` and `departmentParam` are placeholders such
 * as `$2`; the department parameter is null for someone without a department.
 */
export function postVisibleSql(alias: string, nowParam: string, departmentParam: string): string {
  return `(${alias}.status = 'published' and ${alias}.published_at <= ${nowParam}
    and (${alias}.department_id is null or ${alias}.department_id = ${departmentParam}::uuid))`;
}

export async function findPost(q: Queryable, id: string): Promise<PostRow | null> {
  const { rows } = await q.query<PostRow>(`select ${POST_COLUMNS} ${POST_JOINS} where p.id = $1`, [
    id,
  ]);
  return rows[0] ?? null;
}

/** Locks the post row for the rest of the transaction. Returns false when there is none. */
export async function lockPost(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query('select 1 from posts where id = $1 for update', [id]);
  return rows.length > 0;
}

export interface NewPost {
  kind: PostKind;
  title: string;
  summary: string;
  bodyMd: string;
  departmentId: string | null;
  isPinned: boolean;
  requiresAck: boolean;
  authorId: string;
  now: Date;
}

export async function insertPost(q: Queryable, post: NewPost): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    `insert into posts (kind, title, summary, body_md, department_id, is_pinned, requires_ack,
                        author_id, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning id`,
    [
      post.kind,
      post.title,
      post.summary,
      post.bodyMd,
      post.departmentId,
      post.isPinned,
      post.requiresAck,
      post.authorId,
      post.now,
    ],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('The post was not created');
  return id;
}

export interface PostEdits {
  title: string;
  summary: string;
  bodyMd: string;
  departmentId: string | null;
  isPinned: boolean;
  requiresAck: boolean;
}

/** updated_at is kept by the table's trigger, as on every other table. */
export async function updatePost(q: Queryable, id: string, edits: PostEdits): Promise<void> {
  await q.query(
    `update posts set title = $2, summary = $3, body_md = $4, department_id = $5,
                      is_pinned = $6, requires_ack = $7
      where id = $1`,
    [
      id,
      edits.title,
      edits.summary,
      edits.bodyMd,
      edits.departmentId,
      edits.isPinned,
      edits.requiresAck,
    ],
  );
}

export async function setPostStatus(
  q: Queryable,
  id: string,
  status: PostStatus,
  publishedAt: Date | null,
): Promise<void> {
  await q.query('update posts set status = $2, published_at = $3 where id = $1', [
    id,
    status,
    publishedAt,
  ]);
}

export async function setCoverKey(
  q: Queryable,
  id: string,
  coverKey: string | null,
): Promise<void> {
  await q.query('update posts set cover_key = $2 where id = $1', [id, coverKey]);
}

export async function deletePost(q: Queryable, id: string): Promise<void> {
  await q.query('delete from posts where id = $1', [id]);
}

export async function departmentExists(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query('select 1 from departments where id = $1', [id]);
  return rows.length > 0;
}

export interface AdminPostFilter {
  status: PostStatusFilter | undefined;
  kind: PostKind | undefined;
  departmentId: string | undefined;
  /** A prefix tsquery from toPrefixTsQuery, or null for no text search. */
  tsQuery: string | null;
  now: Date;
}

/** Every post of the workspace, whatever its status, newest first. */
export async function listAdminPosts(
  q: Queryable,
  filter: AdminPostFilter,
  page: PageQuery,
): Promise<{ rows: PostRow[]; total: number }> {
  const where = `
    where ($1::text is null
           or ($1 = 'draft' and p.status = 'draft')
           or ($1 = 'archived' and p.status = 'archived')
           or ($1 = 'published' and p.status = 'published' and p.published_at <= $2)
           or ($1 = 'scheduled' and p.status = 'published' and p.published_at > $2))
      and ($3::text is null or p.kind = $3)
      and ($4::uuid is null or p.department_id = $4)
      and ($5::text is null or p.search @@ to_tsquery('simple', $5))`;
  const params = [
    filter.status ?? null,
    filter.now,
    filter.kind ?? null,
    filter.departmentId ?? null,
    filter.tsQuery,
  ];
  const { rows } = await q.query<PostRow>(
    `select ${POST_COLUMNS} ${POST_JOINS} ${where}
      order by p.created_at desc, p.id desc
      limit $6 offset $7`,
    [...params, page.pageSize, offsetOf(page)],
  );
  const { rows: counted } = await q.query<{ total: number }>(
    `select count(*)::int as total from posts p ${where}`,
    params,
  );
  return { rows, total: counted[0]?.total ?? 0 };
}
