import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';

export const POST_KINDS = ['news', 'announcement'] as const;
export const POST_STATUSES = ['draft', 'published', 'archived'] as const;
/** The admin list's status filter: `published` is live now, `scheduled` is published for later. */
export const POST_STATUS_FILTERS = ['draft', 'scheduled', 'published', 'archived'] as const;

export type PostKind = (typeof POST_KINDS)[number];
export type PostStatus = (typeof POST_STATUSES)[number];
export type PostStatusFilter = (typeof POST_STATUS_FILTERS)[number];

const title = z.string().trim().min(1).max(200);
const summary = z.string().trim().max(500);
const bodyMd = z
  .string()
  .max(50_000)
  .meta({ description: 'Markdown, stored and returned as sent' });
const departmentId = z
  .uuid()
  .nullable()
  .meta({ description: 'A department in this workspace, or null for everyone' });

export const createPostBody = z.object({
  kind: z.enum(POST_KINDS),
  title,
  summary: summary.optional(),
  bodyMd: bodyMd.optional(),
  departmentId: departmentId.optional(),
  isPinned: z.boolean().optional(),
  requiresAck: z.boolean().optional().meta({ description: 'Announcements only' }),
});

export const updatePostBody = z.object({
  title: title.optional(),
  summary: summary.optional(),
  bodyMd: bodyMd.optional(),
  departmentId: departmentId.optional(),
  isPinned: z.boolean().optional(),
  requiresAck: z.boolean().optional().meta({ description: 'Announcements only' }),
});

export const publishPostBody = z
  .object({
    publishedAt: z.iso.datetime({ offset: true }).optional().meta({
      description:
        'When the post goes live: now (the default) or a time up to 365 days ahead, which schedules it',
    }),
  })
  .optional();

export const postIdParams = z.object({ id: z.uuid() });

export const adminPostsQuery = pageQuery.extend({
  status: z.enum(POST_STATUS_FILTERS).optional(),
  kind: z.enum(POST_KINDS).optional(),
  departmentId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
});

export const coverUploadBody = z
  .object({
    cover: z.string().meta({
      format: 'binary',
      description: 'PNG, JPEG or WebP image, at most 2 MB. The type is checked from the bytes.',
    }),
  })
  .meta({ id: 'CoverUpload' });

export const postDepartmentSchema = z
  .object({ id: z.uuid(), name: z.string(), slug: z.string() })
  .meta({ id: 'PostDepartment' });

export const adminPostListItemSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(POST_KINDS),
    title: z.string(),
    summary: z.string(),
    coverUrl: z.string().nullable().meta({ description: 'Signed, expiring URL' }),
    department: z.union([postDepartmentSchema, z.null()]),
    isPinned: z.boolean(),
    requiresAck: z.boolean(),
    status: z.enum(POST_STATUSES),
    publishedAt: z.iso.datetime().nullable(),
    author: z.union([userSummarySchema, z.null()]),
    acknowledgedCount: z.number().int().meta({
      description: 'Active people who can see the post today and have acknowledged it',
    }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminPostListItem' });

export const adminPostSchema = adminPostListItemSchema
  .extend({ bodyMd: z.string() })
  .meta({ id: 'AdminPost' });

export const adminPostPageSchema = pageSchema(adminPostListItemSchema).meta({
  id: 'AdminPostPage',
});

export type CreatePostBody = z.infer<typeof createPostBody>;
export type UpdatePostBody = z.infer<typeof updatePostBody>;
export type PublishPostBody = z.infer<typeof publishPostBody>;
export type AdminPostsQuery = z.infer<typeof adminPostsQuery>;

export const feedQuery = pageQuery.extend({
  kind: z.enum(POST_KINDS).optional(),
  q: z.string().trim().max(100).optional(),
});

export const feedPostSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(POST_KINDS),
    title: z.string(),
    summary: z.string(),
    coverUrl: z.string().nullable().meta({ description: 'Signed, expiring URL' }),
    department: z.union([postDepartmentSchema, z.null()]),
    isPinned: z.boolean(),
    requiresAck: z.boolean(),
    publishedAt: z.iso.datetime(),
    author: z.union([userSummarySchema, z.null()]),
    acknowledgedAt: z.iso
      .datetime()
      .nullable()
      .meta({ description: 'When the caller acknowledged it, or null' }),
  })
  .meta({ id: 'FeedPost' });

export const feedPostDetailSchema = feedPostSchema
  .extend({ bodyMd: z.string() })
  .meta({ id: 'FeedPostDetail' });

export const feedPageSchema = pageSchema(feedPostSchema).meta({ id: 'FeedPage' });

export const acknowledgementResultSchema = z
  .object({ acknowledgedAt: z.iso.datetime() })
  .meta({ id: 'AcknowledgementResult' });

export const readStatisticsSchema = z
  .object({
    audienceCount: z
      .number()
      .int()
      .meta({ description: 'Active people who can see the post today' }),
    acknowledgedCount: z.number().int().meta({
      description: 'How many of the audience have acknowledged: audienceCount minus pending',
    }),
    acknowledged: z
      .array(z.object({ user: userSummarySchema, acknowledgedAt: z.iso.datetime() }))
      .meta({ description: 'Oldest first, including people since deactivated' }),
    pending: z
      .array(userSummarySchema)
      .meta({ description: 'Active audience members who have not acknowledged, by name' }),
  })
  .meta({ id: 'ReadStatistics' });

export type FeedQuery = z.infer<typeof feedQuery>;
