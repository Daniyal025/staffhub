import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createFolderBody,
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
