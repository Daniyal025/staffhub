import { z } from 'zod';
import { userSummarySchema } from '../departments/departments.schemas';

export const searchQuery = z.object({
  q: z.string().trim().min(1).max(100).meta({ description: 'Words to look for; prefixes match' }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(20)
    .default(5)
    .meta({ description: 'The most results in each group' }),
});

const ref = z.object({ id: z.uuid(), name: z.string() });

export const searchResultsSchema = z
  .object({
    people: z.array(userSummarySchema.extend({ department: ref.nullable() })),
    posts: z.array(
      z.object({
        id: z.uuid(),
        kind: z.enum(['news', 'announcement']),
        title: z.string(),
        summary: z.string(),
        publishedAt: z.iso.datetime(),
      }),
    ),
    documents: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        folder: ref.nullable(),
        updatedAt: z.iso.datetime(),
      }),
    ),
  })
  .meta({ id: 'SearchResults' });

export type SearchQuery = z.infer<typeof searchQuery>;
