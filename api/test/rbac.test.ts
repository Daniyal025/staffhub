import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getTestDb, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import {
  documentedRoutes as allRoutes,
  fillPath,
  PUBLIC_PATHS,
  type Method,
} from './helpers/routes';

const db = getTestDb();
const { app } = buildTestApp();

interface Route {
  method: Method;
  template: string;
  url: string;
}

/** Every path + method in the OpenAPI document, with `{param}` placeholders filled by random UUIDs. */
function documentedRoutes(): Route[] {
  return allRoutes().map(({ method, template }) => ({
    method,
    template,
    url: fillPath(template, () => randomUUID()),
  }));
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
