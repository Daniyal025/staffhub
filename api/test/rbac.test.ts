import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { buildOpenApiDocument } from '../src/openapi/document';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';

const db = getTestDb();
const { app } = buildTestApp();

const PUBLIC_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/password-tokens/{token}',
  '/api/v1/workspaces/{slug}',
  '/api/v1/workspaces/find',
]);

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Method = (typeof METHODS)[number];

interface Route {
  method: Method;
  template: string;
  url: string;
}

/** Every path + method in the OpenAPI document, with `{param}` placeholders filled by random UUIDs. */
function documentedRoutes(): Route[] {
  const routes: Route[] = [];
  for (const [template, item] of Object.entries(buildOpenApiDocument().paths ?? {})) {
    for (const method of METHODS) {
      if (!(method in item)) continue;
      routes.push({
        method,
        template,
        url: template.replace(/\{[^}]+\}/g, () => randomUUID()),
      });
    }
  }
  return routes;
}

async function call(route: Route, headers: Record<string, string>): Promise<request.Response> {
  const req = request(app)[route.method](route.url).set(headers);
  // A body where the method takes one: auth must answer before validation looks at it.
  return route.method === 'get' || route.method === 'delete' ? req : req.send({});
}

describe('RBAC sweep', () => {
  beforeEach(() => truncateAll());

  it('walks a non-trivial number of routes', () => {
    const routes = documentedRoutes();
    expect(routes.filter((r) => r.template.startsWith('/api/v1/admin/')).length).toBeGreaterThan(8);
  });

  it('every admin route answers 403 to an employee', async () => {
    const { user } = await createUser(db, { role: 'employee' });
    const headers = bearerFor(user);
    const failures: string[] = [];
    for (const route of documentedRoutes()) {
      if (!route.template.startsWith('/api/v1/admin/')) continue;
      const res = await call(route, headers);
      const code = (res.body as { code?: string }).code;
      if (res.status !== 403 || code !== 'FORBIDDEN') {
        failures.push(
          `${route.method.toUpperCase()} ${route.template} -> ${String(res.status)} ${String(code)}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it('the owner passes every admin route', async () => {
    const { user } = await createUser(db, { role: 'owner' });
    const headers = bearerFor(user);
    const failures: string[] = [];
    for (const route of documentedRoutes()) {
      if (!route.template.startsWith('/api/v1/admin/')) continue;
      const res = await call(route, headers);
      if (res.status === 403 || res.status === 401 || res.status >= 500) {
        const code = (res.body as { code?: string }).code;
        failures.push(
          `${route.method.toUpperCase()} ${route.template} -> ${String(res.status)} ${String(code)}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  it('every protected route answers 401 without a token', async () => {
    const failures: string[] = [];
    for (const route of documentedRoutes()) {
      if (!route.template.startsWith('/api/v1/') || PUBLIC_PATHS.has(route.template)) continue;
      const res = await call(route, {});
      if (res.status !== 401) {
        failures.push(`${route.method.toUpperCase()} ${route.template} -> ${String(res.status)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
