import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createFolderBody,
  documentPageSchema,
  documentSchema,
  documentsQuery,
  documentUploadBody,
  downloadQuery,
  downloadSchema,
  updateDocumentBody,
  versionUploadBody,
  folderListSchema,
  folderSchema,
  idParams,
  updateFolderBody,
} from './documents.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const tags = ['Documents'];
const adminTags = ['Documents (admin)'];
const security = bearerSecurity;
const BASE = '/api/v1/documents';
const ADMIN = '/api/v1/admin/documents';

registry.registerPath({
  method: 'get',
  path: `${BASE}/folders`,
  tags,
  summary: 'The folders the caller may see, by name',
  description:
    'A folder with a department is seen only by that department and admins; subfolders share ' +
    'their top-level folder’s department.',
  security,
  responses: {
    200: { description: 'The folders', ...json(folderListSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/folders`,
  tags: adminTags,
  summary: 'Create a folder',
  description:
    'Names are unique among a folder’s siblings, ignoring case (409 FOLDER_EXISTS). Only a ' +
    'top-level folder takes a department (422 at departmentId on a subfolder).',
  security,
  request: { body: json(createFolderBody) },
  responses: {
    201: { description: 'The new folder', ...json(folderSchema) },
    ...problemResponses(400, 401, 403, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/folders/{id}`,
  tags: adminTags,
  summary: 'Rename a folder or change who sees it',
  description:
    'Changing a top-level folder’s department changes every folder and document below it.',
  security,
  request: { params: idParams, body: json(updateFolderBody) },
  responses: {
    200: { description: 'The folder', ...json(folderSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/folders/{id}`,
  tags: adminTags,
  summary: 'Delete an empty folder',
  description: 'A folder with subfolders or documents answers 409 FOLDER_NOT_EMPTY.',
  security,
  request: { params: idParams },
  responses: { 204: { description: 'Deleted' }, ...problemResponses(400, 401, 403, 404, 409) },
});

const HIDDEN = 'A document scoped to another department answers 404.';
const FILE_RULES =
  'Send the file in the `file` field: PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, ' +
  'detected from its bytes (415 otherwise), at most 20 MB (1 MB in a demo workspace). Files ' +
  'count toward the workspace storage quota (413 STORAGE_QUOTA_EXCEEDED).';

registry.registerPath({
  method: 'get',
  path: BASE,
  tags,
  summary: 'Documents the caller may see',
  description:
    'With folderId, that folder; with q, every visible document ranked by match (inside the ' +
    'folder when folderId is given too); with neither, the top level.',
  security,
  request: { query: documentsQuery },
  responses: {
    200: { description: 'A page of documents', ...json(documentPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/{id}`,
  tags,
  summary: 'One document with every version, newest first',
  description: HIDDEN,
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The document', ...json(documentSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/{id}/download`,
  tags,
  summary: 'A download link for a document',
  description: `The link lasts 5 minutes and always downloads, never opens in the browser. ${HIDDEN}`,
  security,
  request: { params: idParams, query: downloadQuery },
  responses: {
    200: { description: 'The link', ...json(downloadSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: ADMIN,
  tags: adminTags,
  summary: 'Upload a document',
  description: `${FILE_RULES} The document takes its folder’s department (422 at folderId for an unknown folder).`,
  security,
  request: {
    body: { required: true, content: { 'multipart/form-data': { schema: documentUploadBody } } },
  },
  responses: {
    201: { description: 'The new document', ...json(documentSchema) },
    ...problemResponses(400, 401, 403, 413, 415, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/{id}`,
  tags: adminTags,
  summary: 'Edit or move a document',
  description: 'A moved document takes the department of its new folder.',
  security,
  request: { params: idParams, body: json(updateDocumentBody) },
  responses: {
    200: { description: 'The document', ...json(documentSchema) },
    ...problemResponses(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/{id}/versions`,
  tags: adminTags,
  summary: 'Upload a new version of a document',
  description: `${FILE_RULES} Earlier versions are kept. An unknown document answers 404 whatever was sent.`,
  security,
  request: {
    params: idParams,
    body: { required: true, content: { 'multipart/form-data': { schema: versionUploadBody } } },
  },
  responses: {
    201: { description: 'The document', ...json(documentSchema) },
    ...problemResponses(400, 401, 403, 404, 413, 415),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/{id}`,
  tags: adminTags,
  summary: 'Delete a document and every version',
  security,
  request: { params: idParams },
  responses: { 204: { description: 'Deleted' }, ...problemResponses(400, 401, 403, 404) },
});
