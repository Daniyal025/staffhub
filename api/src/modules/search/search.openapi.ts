import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import { searchQuery, searchResultsSchema } from './search.schemas';

registry.registerPath({
  method: 'get',
  path: '/api/v1/search',
  tags: ['Search'],
  summary: 'Search people, posts and documents at once',
  description:
    'Each group is ranked by match and holds only what the caller may see: active people, ' +
    'published posts for everyone or their department, and documents for everyone or their ' +
    'department (admins see every document). Text without letters or digits finds nothing.',
  security: bearerSecurity,
  request: { query: searchQuery },
  responses: {
    200: {
      description: 'The results',
      content: { 'application/json': { schema: searchResultsSchema } },
    },
    ...problemResponses(400, 401),
  },
});
