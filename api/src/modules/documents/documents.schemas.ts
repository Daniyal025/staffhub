import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';
import { userSummarySchema } from '../departments/departments.schemas';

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

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(2000);
/** A multipart field left empty counts as not sent. */
const emptyAsMissing = (value: unknown): unknown => (value === '' ? undefined : value);

export const documentsQuery = pageQuery.extend({
  folderId: z
    .uuid()
    .optional()
    .meta({ description: 'List one folder; leave out for the top level' }),
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .meta({ description: 'Search titles and descriptions of every document the caller may see' }),
});

export const downloadQuery = z.object({
  versionId: z.uuid().optional().meta({ description: 'Leave out for the current version' }),
});

/** The text fields of a document upload. */
export const createDocumentFields = z.object({
  title,
  description: z.preprocess(emptyAsMissing, description.optional()),
  folderId: z.preprocess(emptyAsMissing, z.uuid().optional()),
});

export const updateDocumentBody = z.object({
  title: title.optional(),
  description: description.optional(),
  folderId: z.uuid().nullable().optional().meta({
    description: 'Moves the document; it takes the department of its new folder. Null: top level.',
  }),
});

const FILE_DESCRIPTION =
  'PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, at most 20 MB (1 MB in a demo workspace). ' +
  'The type is checked from the bytes.';

export const documentUploadBody = z.object({
  file: z.string().meta({ format: 'binary', description: FILE_DESCRIPTION }),
  title,
  description: description.optional(),
  folderId: z.uuid().optional().meta({ description: 'Leave out to file it at the top level' }),
});

export const versionUploadBody = z.object({
  file: z.string().meta({ format: 'binary', description: FILE_DESCRIPTION }),
});

export const documentVersionSchema = z
  .object({
    id: z.uuid(),
    versionNo: z.number().int(),
    fileName: z.string(),
    mime: z.string(),
    sizeBytes: z.number().int(),
    uploadedBy: userSummarySchema.nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'DocumentVersion' });

const documentFields = {
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  folder: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  department: departmentRef.nullable().meta({ description: 'Null: everyone sees it' }),
  current: documentVersionSchema,
  updatedAt: z.iso.datetime(),
};

export const documentListItemSchema = z.object(documentFields).meta({ id: 'DocumentListItem' });
export const documentSchema = z
  .object({ ...documentFields, versions: z.array(documentVersionSchema) })
  .meta({ id: 'Document' });
export const documentPageSchema = pageSchema(documentListItemSchema).meta({ id: 'DocumentPage' });

export const downloadSchema = z
  .object({
    url: z.url().meta({ description: 'Downloads the file under its name' }),
    fileName: z.string(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'DocumentDownload' });

export type DocumentsQuery = z.infer<typeof documentsQuery>;
export type DownloadQuery = z.infer<typeof downloadQuery>;
export type CreateDocumentFields = z.infer<typeof createDocumentFields>;
export type UpdateDocumentBody = z.infer<typeof updateDocumentBody>;
