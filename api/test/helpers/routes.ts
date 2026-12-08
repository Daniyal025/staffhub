import { buildOpenApiDocument } from '../../src/openapi/document';

/** Routes that take no access token. */
export const PUBLIC_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/password-tokens/{token}',
  '/api/v1/workspaces/{slug}',
  '/api/v1/workspaces/find',
  '/api/v1/signup/workspace-availability',
  '/api/v1/signup',
  '/api/v1/signup/verify',
  '/api/v1/signup/resend',
  '/api/v1/sandboxes',
  '/api/v1/operator/auth/login',
  '/api/v1/abuse-reports',
]);

/** Operator routes act outside every organisation; they take an operator token, never a workspace one. */
export const OPERATOR_PREFIX = '/api/v1/operator/';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
export type Method = (typeof METHODS)[number];

export interface PathParam {
  name: string;
  /** The schema's `format`, for example `uuid`. */
  format: string | undefined;
}

export interface DocumentedRoute {
  method: Method;
  /** The OpenAPI path, with `{param}` placeholders. */
  template: string;
  /** `METHOD template`, for example `PATCH /api/v1/admin/users/{id}`. */
  key: string;
  pathParams: PathParam[];
}

interface ParameterLike {
  name?: unknown;
  in?: unknown;
  schema?: { format?: unknown };
}

function pathParamsOf(operation: { parameters?: unknown }): PathParam[] {
  const parameters = (operation.parameters ?? []) as ParameterLike[];
  return parameters
    .filter((p) => p.in === 'path' && typeof p.name === 'string')
    .map((p) => ({
      name: p.name as string,
      format: typeof p.schema?.format === 'string' ? p.schema.format : undefined,
    }));
}

/** Every path and method in the OpenAPI document. */
export function documentedRoutes(): DocumentedRoute[] {
  const routes: DocumentedRoute[] = [];
  for (const [template, item] of Object.entries(buildOpenApiDocument().paths ?? {})) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      routes.push({
        method,
        template,
        key: `${method.toUpperCase()} ${template}`,
        pathParams: pathParamsOf(operation),
      });
    }
  }
  return routes;
}

/** Fills each `{param}` placeholder with valueOf(name), percent-encoded. */
export function fillPath(template: string, valueOf: (name: string) => string): string {
  return template.replace(/\{([^}]+)\}/g, (_match, name: string) =>
    encodeURIComponent(valueOf(name)),
  );
}
