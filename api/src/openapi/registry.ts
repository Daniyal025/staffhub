import { OpenAPIRegistry, type ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

/** Every module registers its paths here; document.ts turns it into the OpenAPI document. */
export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'Short-lived access token from login or refresh.',
});

export const refreshCookie = registry.registerComponent('securitySchemes', 'refreshCookie', {
  type: 'apiKey',
  in: 'cookie',
  name: 'staffhub_rt',
  description: 'httpOnly refresh token cookie used by the web portal.',
});

export const problemSchema = z
  .object({
    type: z.literal('about:blank'),
    title: z.string(),
    status: z.number().int(),
    code: z.string().meta({ description: 'Stable machine-readable error code' }),
    detail: z.string().optional(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    requestId: z.string(),
  })
  .meta({ id: 'Problem', description: 'RFC 9457 problem details' });

const STATUS_TEXT: Record<number, string> = {
  400: 'Invalid request',
  401: 'Not authenticated or session invalid',
  403: 'Not allowed',
  404: 'Not found',
  409: 'Conflict',
  413: 'Payload too large',
  415: 'Unsupported file type',
  422: 'Business rule violated',
  429: 'Too many requests',
  503: 'Temporarily unavailable',
};

/** Problem+json responses for the given status codes. */
export function problemResponses(...statuses: number[]): Record<number, ResponseConfig> {
  return Object.fromEntries(
    statuses.map((status) => [
      status,
      {
        description: STATUS_TEXT[status] ?? 'Error',
        content: { 'application/problem+json': { schema: problemSchema } },
      },
    ]),
  );
}

/** Security requirement for routes behind requireAuth. */
export const bearerSecurity = [{ [bearerAuth.name]: [] }];

export const operatorAuth = registry.registerComponent('securitySchemes', 'operatorAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description:
    'Operator token from operator sign-in. A workspace token is refused, and the reverse.',
});

/** Security requirement for routes behind requireOperator. */
export const operatorSecurity = [{ [operatorAuth.name]: [] }];
