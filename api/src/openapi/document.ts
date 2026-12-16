import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registry } from './registry';

// Each module's path registrations. Import order fixes the order in the document.
import '../modules/workspaces/workspaces.openapi';
import '../modules/auth/auth.openapi';
import '../modules/password-tokens/password-tokens.openapi';
import '../modules/organization/organization.openapi';
import '../modules/departments/departments.openapi';
import '../modules/users/admin-users.openapi';
import '../modules/directory/directory.openapi';
import '../modules/users/me.openapi';
import '../modules/sandbox/sandbox.openapi';
import '../modules/notifications/notifications.openapi';
import '../modules/posts/posts.openapi';
import '../modules/leave/leave.openapi';
import '../modules/helpdesk/helpdesk.openapi';
import '../modules/documents/documents.openapi';
import '../modules/dashboard/dashboard.openapi';
import '../modules/audit/audit.openapi';
import '../modules/search/search.openapi';
import '../platform/platform.openapi';
import '../platform/operator/operator.openapi';
import '../platform/abuse/abuse.openapi';

type OpenApiDocument = ReturnType<OpenApiGeneratorV31['generateDocument']>;

function apiVersion(): string {
  // Works from src/openapi (tsx, tests) and dist/openapi (built): both are two levels below api/.
  const file = path.join(__dirname, '..', '..', 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as { version: string };
  return pkg.version;
}

let cached: OpenApiDocument | undefined;

export function buildOpenApiDocument(): OpenApiDocument {
  cached ??= new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'StaffHub API',
      version: apiVersion(),
      description:
        'REST API shared by the StaffHub web portal and mobile app. Errors use application/problem+json with a stable `code`.',
    },
    servers: [{ url: '/' }],
  });
  return cached;
}
