import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';

export const directoryQuery = pageQuery.extend({
  q: z.string().trim().max(100).optional(),
  departmentId: z.uuid().optional(),
});

export const directoryIdParams = z.object({ id: z.uuid() });

export const directoryEntrySchema = userSummarySchema
  .extend({
    email: z.string(),
    departmentId: z.uuid().nullable(),
    departmentName: z.string().nullable(),
    phone: z.string().nullable(),
    extension: z.string().nullable(),
    location: z.string().nullable(),
  })
  .meta({ id: 'DirectoryEntry' });

export const directoryPageSchema = pageSchema(directoryEntrySchema).meta({
  id: 'DirectoryPage',
});

export const directoryProfileSchema = directoryEntrySchema
  .extend({
    hiredOn: z.string().nullable().meta({ description: 'YYYY-MM-DD' }),
    manager: z.union([userSummarySchema, z.null()]),
    directReports: z
      .array(userSummarySchema)
      .meta({ description: 'Active people, sorted by name' }),
  })
  .meta({ id: 'DirectoryProfile' });

export type DirectoryQuery = z.infer<typeof directoryQuery>;
