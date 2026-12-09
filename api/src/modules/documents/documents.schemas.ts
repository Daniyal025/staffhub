import { z } from 'zod';

const folderName = z.string().trim().min(1).max(100);

export const idParams = z.object({ id: z.uuid() });

export const createFolderBody = z.object({
  name: folderName,
  parentId: z.uuid().optional().meta({ description: 'Leave out for a top-level folder' }),
  departmentId: z.uuid().optional().meta({
    description:
      'Only on a top-level folder: only that department (and admins) see it. Subfolders inherit.',
  }),
});

export const updateFolderBody = z.object({
  name: folderName.optional(),
  departmentId: z
    .uuid()
    .nullable()
    .optional()
    .meta({
      description:
        'Only on a top-level folder; moves every folder and document below it. Null makes it ' +
        'workspace-wide.',
    }),
});

const departmentRef = z.object({ id: z.uuid(), name: z.string() });

export const folderSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    parentId: z.uuid().nullable(),
    department: departmentRef
      .nullable()
      .meta({ description: 'Null: everyone in the workspace sees it' }),
    documentCount: z.number().int().meta({ description: 'Documents in it the caller may see' }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'DocumentFolder' });

export const folderListSchema = z.object({ items: z.array(folderSchema) });

export type CreateFolderBody = z.infer<typeof createFolderBody>;
export type UpdateFolderBody = z.infer<typeof updateFolderBody>;
