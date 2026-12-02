import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  directoryIdParams,
  directoryPageSchema,
  directoryProfileSchema,
  directoryQuery,
} from './directory.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const tags = ['Directory'];

registry.registerPath({
  method: 'get',
  path: '/api/v1/directory',
  tags,
  summary: 'Search the staff directory',
  description:
    'Active people only. `q` matches name, job title, location, the part of the email before the @, and department name, by word prefix. With `q`, best matches come first; otherwise the list is sorted by name.',
  security: bearerSecurity,
  request: { query: directoryQuery },
  responses: {
    200: { description: 'A page of people', ...json(directoryPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/directory/{id}',
  tags,
  summary: 'A person profile with manager and direct reports',
  description: 'Inactive and unknown people return 404. An inactive manager is shown as null.',
  security: bearerSecurity,
  request: { params: directoryIdParams },
  responses: {
    200: { description: 'The profile', ...json(directoryProfileSchema) },
    ...problemResponses(400, 401, 404),
  },
});
