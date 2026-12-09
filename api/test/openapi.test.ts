import { readFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { buildOpenApiDocument } from '../src/openapi/document';
import { buildTestApp } from './helpers/app';

const { app } = buildTestApp();

const AUTH_PATHS = [
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/logout-all',
  '/api/v1/auth/me',
  '/api/v1/auth/change-password',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/password-tokens/{token}',
  '/api/v1/auth/reset-password',
];

describe('OpenAPI', () => {
  it('documents every auth endpoint with problem responses', async () => {
    const res = await request(app).get('/openapi.json').expect(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info.title).toBe('StaffHub API');
    for (const p of AUTH_PATHS) expect(res.body.paths).toHaveProperty([p]);
    expect(res.body.paths['/api/v1/auth/login'].post.responses).toHaveProperty(['401']);
    expect(res.body.paths['/api/v1/auth/me'].get.security).toEqual([{ bearerAuth: [] }]);
    expect(res.body.components.schemas).toHaveProperty(['Problem']);
    expect(res.body.components.securitySchemes).toHaveProperty(['bearerAuth']);
    expect(res.body.components.securitySchemes).toHaveProperty(['refreshCookie']);
  });

  it('keeps UserSummary non-null and expresses nullability only on head', () => {
    const schemas = buildOpenApiDocument().components?.schemas as Record<
      string,
      { type?: unknown; properties?: Record<string, unknown> }
    >;
    expect(schemas.UserSummary?.type).toBe('object');
    const members = schemas.DepartmentPage?.properties?.members as { items: unknown };
    expect(members.items).toEqual({ $ref: '#/components/schemas/UserSummary' });
  });

  it('declares the statuses the sign-up and refresh routes can answer', () => {
    interface Operation {
      description?: string;
      responses: Record<string, unknown>;
    }
    const paths = buildOpenApiDocument().paths as Record<string, { post: Operation }>;
    const schemas = buildOpenApiDocument().components?.schemas as Record<
      string,
      {
        required?: string[];
        properties?: Record<string, { minLength?: number; maxLength?: number }>;
      }
    >;

    const refresh = paths['/api/v1/auth/refresh']!.post;
    expect(Object.keys(refresh.responses).sort()).toEqual(['200', '400', '401', '403']);
    expect(refresh.description).toContain('WORKSPACE_EXPIRED');
    expect(refresh.description).toContain('WORKSPACE_SUSPENDED');

    expect(Object.keys(paths['/api/v1/signup/resend']!.post.responses).sort()).toEqual([
      '202',
      '400',
      '403',
      '429',
    ]);
    expect(schemas.ResendVerificationRequest?.required).toContain('turnstileToken');

    expect([...(schemas.VerifyEmailRequest?.required ?? [])].sort()).toEqual(['password', 'token']);
    expect(schemas.VerifyEmailRequest?.properties?.password).toMatchObject({
      minLength: 1,
      maxLength: 128,
    });
  });

  it('serves Swagger UI at /docs', async () => {
    const res = await request(app).get('/docs/').expect(200);
    expect(res.text).toMatch(/swagger-ui/);
  });

  it('committed openapi.json matches the generated document', () => {
    const committed: unknown = JSON.parse(
      readFileSync(path.join(__dirname, '..', 'openapi.json'), 'utf8'),
    );
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildOpenApiDocument())));
  });

  it('documents every Plan 05 route with the statuses it can answer', () => {
    const paths = buildOpenApiDocument().paths as Record<
      string,
      Record<string, { responses: Record<string, unknown>; security?: unknown }>
    >;
    const expected: [method: string, path: string, statuses: string[]][] = [
      ['post', '/api/v1/admin/organization/deletion', ['200', '400', '401', '403', '409', '422']],
      ['delete', '/api/v1/admin/organization/deletion', ['200', '401', '403', '409']],
      ['delete', '/api/v1/me', ['204', '400', '401', '409']],
      ['post', '/api/v1/operator/auth/login', ['200', '400', '401', '429']],
      ['get', '/api/v1/operator/auth/me', ['200', '401']],
      ['get', '/api/v1/operator/overview', ['200', '401']],
      ['get', '/api/v1/operator/workspaces', ['200', '400', '401']],
      ['get', '/api/v1/operator/workspaces/{id}', ['200', '400', '401', '404']],
      ['post', '/api/v1/operator/workspaces/{id}/suspend', ['200', '400', '401', '404', '409']],
      ['post', '/api/v1/operator/workspaces/{id}/reactivate', ['200', '400', '401', '404', '409']],
      ['get', '/api/v1/operator/audit-log', ['200', '400', '401']],
      ['post', '/api/v1/abuse-reports', ['202', '400', '403', '429']],
      ['get', '/api/v1/operator/abuse-reports', ['200', '400', '401']],
      ['post', '/api/v1/operator/abuse-reports/{id}/resolve', ['200', '400', '401', '404', '409']],
    ];
    for (const [method, path, statuses] of expected) {
      const operation = paths[path]?.[method];
      expect([method, path, Object.keys(operation?.responses ?? {}).sort()]).toEqual([
        method,
        path,
        statuses,
      ]);
      if (path.startsWith('/api/v1/operator/') && path !== '/api/v1/operator/auth/login') {
        expect(operation?.security).toEqual([{ operatorAuth: [] }]);
      }
    }
  });

  it('documents every Plan 06 route with the statuses it can answer', () => {
    const paths = buildOpenApiDocument().paths as Record<
      string,
      Record<string, { responses: Record<string, unknown>; security?: unknown }>
    >;
    const admin = '/api/v1/admin/posts';
    const expected: [method: string, path: string, statuses: string[]][] = [
      ['get', '/api/v1/notifications', ['200', '400', '401']],
      ['get', '/api/v1/notifications/unread-count', ['200', '401']],
      ['post', '/api/v1/notifications/{id}/read', ['204', '400', '401', '404']],
      ['post', '/api/v1/notifications/read-all', ['200', '401']],
      ['get', admin, ['200', '400', '401', '403']],
      ['post', admin, ['201', '400', '401', '403', '422']],
      ['get', `${admin}/{id}`, ['200', '400', '401', '403', '404']],
      ['patch', `${admin}/{id}`, ['200', '400', '401', '403', '404', '422']],
      ['delete', `${admin}/{id}`, ['204', '400', '401', '403', '404']],
      ['post', `${admin}/{id}/publish`, ['200', '400', '401', '403', '404', '409', '422']],
      ['post', `${admin}/{id}/unpublish`, ['200', '400', '401', '403', '404', '409']],
      ['post', `${admin}/{id}/archive`, ['200', '400', '401', '403', '404', '409']],
      ['put', `${admin}/{id}/cover`, ['200', '400', '401', '403', '404', '413', '415']],
      ['delete', `${admin}/{id}/cover`, ['204', '400', '401', '403', '404']],
      ['get', `${admin}/{id}/acknowledgements`, ['200', '400', '401', '403', '404']],
      ['get', '/api/v1/posts', ['200', '400', '401']],
      ['get', '/api/v1/posts/{id}', ['200', '400', '401', '404']],
      ['post', '/api/v1/posts/{id}/acknowledge', ['200', '400', '401', '404', '409']],
      ['delete', '/api/v1/admin/departments/{id}', ['204', '400', '401', '403', '404', '409']],
    ];
    for (const [method, path, statuses] of expected) {
      const operation = paths[path]?.[method];
      expect([method, path, Object.keys(operation?.responses ?? {}).sort()]).toEqual([
        method,
        path,
        statuses,
      ]);
      expect(operation?.security).toEqual([{ bearerAuth: [] }]);
    }
  });

  it('documents every Plan 07 route with the statuses it can answer', () => {
    const paths = buildOpenApiDocument().paths as Record<
      string,
      Record<string, { responses: Record<string, unknown>; security?: unknown }>
    >;
    const admin = '/api/v1/admin/leave';
    const leave = '/api/v1/leave';
    const expected: [method: string, path: string, statuses: string[]][] = [
      ['get', `${admin}/types`, ['200', '401', '403']],
      ['post', `${admin}/types`, ['201', '400', '401', '403', '409']],
      ['patch', `${admin}/types/{id}`, ['200', '400', '401', '403', '404', '409']],
      ['delete', `${admin}/types/{id}`, ['204', '400', '401', '403', '404', '409']],
      ['get', `${admin}/holidays`, ['200', '400', '401', '403']],
      ['post', `${admin}/holidays`, ['201', '400', '401', '403', '409']],
      ['patch', `${admin}/holidays/{id}`, ['200', '400', '401', '403', '404', '409']],
      ['delete', `${admin}/holidays/{id}`, ['204', '400', '401', '403', '404']],
      ['get', `${admin}/entitlements`, ['200', '400', '401', '403']],
      ['put', `${admin}/entitlements`, ['200', '400', '401', '403', '422']],
      ['delete', `${admin}/entitlements/{id}`, ['204', '400', '401', '403', '404']],
      ['get', `${admin}/requests`, ['200', '400', '401', '403']],
      ['get', `${admin}/requests/export.csv`, ['200', '400', '401', '403']],
      ['get', `${admin}/balances`, ['200', '400', '401', '403', '404']],
      ['get', `${leave}/types`, ['200', '401']],
      ['get', `${leave}/working-days`, ['200', '400', '401', '422']],
      ['get', `${leave}/balances`, ['200', '400', '401']],
      ['get', `${leave}/requests`, ['200', '400', '401']],
      ['post', `${leave}/requests`, ['201', '400', '401', '409', '422']],
      ['get', `${leave}/requests/{id}`, ['200', '400', '401', '404']],
      ['post', `${leave}/requests/{id}/cancel`, ['200', '400', '401', '404', '409']],
      ['get', `${leave}/approvals`, ['200', '400', '401']],
      ['post', `${leave}/requests/{id}/approve`, ['200', '400', '401', '403', '404', '409', '422']],
      ['post', `${leave}/requests/{id}/reject`, ['200', '400', '401', '403', '404', '409']],
      ['get', `${leave}/calendar`, ['200', '400', '401', '422']],
      ['get', `${leave}/holidays`, ['200', '400', '401']],
    ];
    for (const [method, path, statuses] of expected) {
      const operation = paths[path]?.[method];
      expect([method, path, Object.keys(operation?.responses ?? {}).sort()]).toEqual([
        method,
        path,
        statuses,
      ]);
      expect(operation?.security).toEqual([{ bearerAuth: [] }]);
    }
    const documented = Object.entries(paths).flatMap(([path, ops]) =>
      path.startsWith(admin) || path.startsWith(leave)
        ? Object.keys(ops).map((m) => `${m} ${path}`)
        : [],
    );
    expect(documented.sort()).toEqual(expected.map(([m, p]) => `${m} ${p}`).sort());
  });

  it('documents every Plan 08 route with the statuses it can answer', () => {
    const paths = buildOpenApiDocument().paths as Record<
      string,
      Record<string, { responses: Record<string, unknown>; security?: unknown }>
    >;
    const hd = '/api/v1/helpdesk';
    const adminHd = '/api/v1/admin/helpdesk';
    const docs = '/api/v1/documents';
    const adminDocs = '/api/v1/admin/documents';
    const expected: [method: string, path: string, statuses: string[]][] = [
      ['get', `${adminHd}/categories`, ['200', '401', '403']],
      ['post', `${adminHd}/categories`, ['201', '400', '401', '403', '409']],
      ['patch', `${adminHd}/categories/{id}`, ['200', '400', '401', '403', '404', '409']],
      ['delete', `${adminHd}/categories/{id}`, ['204', '400', '401', '403', '404', '409']],
      ['get', `${hd}/categories`, ['200', '401']],
      ['get', `${hd}/tickets`, ['200', '400', '401']],
      ['post', `${hd}/tickets`, ['201', '400', '401', '422']],
      ['get', `${hd}/tickets/{id}`, ['200', '400', '401', '404']],
      ['get', `${adminHd}/tickets`, ['200', '400', '401', '403']],
      ['patch', `${adminHd}/tickets/{id}`, ['200', '400', '401', '403', '404', '409', '422']],
      ['get', `${hd}/tickets/{id}/comments`, ['200', '400', '401', '404']],
      ['post', `${hd}/tickets/{id}/comments`, ['201', '400', '401', '403', '404', '409']],
      ['get', `${hd}/tickets/{id}/events`, ['200', '400', '401', '404']],
      ['post', `${hd}/tickets/{id}/reopen`, ['200', '400', '401', '403', '404', '409']],
      ['post', `${hd}/tickets/{id}/close`, ['200', '400', '401', '403', '404', '409']],
      ['post', `${hd}/tickets/{id}/rating`, ['200', '400', '401', '403', '404', '409']],
      ['get', `${hd}/tickets/{id}/attachments`, ['200', '400', '401', '404']],
      ['post', `${hd}/tickets/{id}/attachments`, ['201', '400', '401', '404', '409', '413', '415']],
      ['get', `${docs}/folders`, ['200', '401']],
      ['post', `${adminDocs}/folders`, ['201', '400', '401', '403', '409', '422']],
      ['patch', `${adminDocs}/folders/{id}`, ['200', '400', '401', '403', '404', '409', '422']],
      ['delete', `${adminDocs}/folders/{id}`, ['204', '400', '401', '403', '404', '409']],
      ['get', docs, ['200', '400', '401']],
      ['get', `${docs}/{id}`, ['200', '400', '401', '404']],
      ['get', `${docs}/{id}/download`, ['200', '400', '401', '404']],
      ['post', adminDocs, ['201', '400', '401', '403', '413', '415', '422']],
      ['patch', `${adminDocs}/{id}`, ['200', '400', '401', '403', '404', '422']],
      ['post', `${adminDocs}/{id}/versions`, ['201', '400', '401', '403', '404', '413', '415']],
      ['delete', `${adminDocs}/{id}`, ['204', '400', '401', '403', '404']],
      ['get', '/api/v1/dashboard', ['200', '401']],
      ['get', '/api/v1/admin/dashboard', ['200', '401', '403']],
      ['get', '/api/v1/search', ['200', '400', '401']],
    ];
    for (const [method, path, statuses] of expected) {
      const operation = paths[path]?.[method];
      expect([method, path, Object.keys(operation?.responses ?? {}).sort()]).toEqual([
        method,
        path,
        statuses,
      ]);
      expect(operation?.security).toEqual([{ bearerAuth: [] }]);
    }
    const prefixes = [hd, adminHd, docs, adminDocs, '/api/v1/dashboard', '/api/v1/admin/dashboard'];
    const documented = Object.entries(paths).flatMap(([path, ops]) =>
      prefixes.some((p) => path === p || path.startsWith(`${p}/`)) || path === '/api/v1/search'
        ? Object.keys(ops).map((m) => `${m} ${path}`)
        : [],
    );
    expect(documented.sort()).toEqual(expected.map(([m, p]) => `${m} ${p}`).sort());
  });
});
