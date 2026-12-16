import { HttpResponse } from 'msw';
import type { Organization, PublicUser, Session } from '@/api/types';

export const employee: PublicUser = {
  id: '2672652e-205e-4d37-8a21-5f370c74195d',
  email: 'sam@acme.test',
  fullName: 'Sam Rivera',
  role: 'employee',
  departmentId: '4ae1dd8b-4370-44eb-8d36-b2dd5bcc6f5c',
  jobTitle: 'Service Desk Analyst',
  avatarUrl: null,
};

export const admin: PublicUser = {
  ...employee,
  id: '9a1b2c3d-0000-4000-8000-000000000001',
  email: 'morgan@acme.test',
  fullName: 'Morgan Lee',
  role: 'admin',
  jobTitle: 'Operations Lead',
};

export const owner: PublicUser = { ...admin, role: 'owner' };

export const acme: Organization = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'acme',
  name: 'Acme Health',
  template: 'healthcare',
  status: 'active',
  isSandbox: false,
  expiresAt: null,
  logoUrl: null,
  deletionRequestedAt: null,
  deletionScheduledFor: null,
};

export const sessionFor = (user: PublicUser, accessToken = 'fresh'): Session => ({
  user,
  accessToken,
  accessTokenExpiresAt: '2026-12-09T10:00:00.000Z',
  refreshTokenExpiresAt: '2026-12-23T09:00:00.000Z',
});

/** An RFC 9457 problem response as the API sends it. */
export const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: 'about:blank', title: code, status, code, requestId: 'req-test', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
