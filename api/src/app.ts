import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env';
import type { Db } from './db/db';
import type { Clock } from './lib/clock';
import { serializeRequest, type Logger } from './lib/logger';
import type { FileStorage } from './lib/storage';
import { createEdgeGuard } from './middleware/edge-guard';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { genRequestId } from './middleware/request-id';
import { onWriteMiddleware } from './middleware/on-write';
import { createAuditLogRouter } from './modules/audit/audit.routes';
import { createAuditLogService } from './modules/audit/audit.service';
import { createAuthRouter } from './modules/auth/auth.routes';
import { createDepartmentsAdminRouter } from './modules/departments/departments.admin.routes';
import { createDepartmentsRouter } from './modules/departments/departments.routes';
import { createDepartmentService } from './modules/departments/departments.service';
import { createDirectoryRouter } from './modules/directory/directory.routes';
import { createDirectoryService } from './modules/directory/directory.service';
import { createFilesRouter } from './modules/files/files.routes';
import {
  createOrganizationAdminRouter,
  createOrganizationRouter,
} from './modules/organization/organization.routes';
import { createNotificationsRouter } from './modules/notifications/notifications.routes';
import { createNotificationService } from './modules/notifications/notifications.service';
import { createPostsAdminRouter } from './modules/posts/posts.admin.routes';
import { createAdminPostService } from './modules/posts/posts.admin.service';
import { createPostFeedService } from './modules/posts/posts.feed.service';
import { createPostsRouter } from './modules/posts/posts.routes';
import {
  createAdminDashboardRouter,
  createDashboardRouter,
} from './modules/dashboard/dashboard.routes';
import { createDashboardService } from './modules/dashboard/dashboard.service';
import { createSearchRouter } from './modules/search/search.routes';
import { createSearchService } from './modules/search/search.service';
import { createDocumentsAdminRouter } from './modules/documents/documents.admin.routes';
import { createDocumentsAdminService } from './modules/documents/documents.admin.service';
import { createDocumentsRouter } from './modules/documents/documents.routes';
import { createDocumentsService } from './modules/documents/documents.service';
import { createHelpdeskAdminRouter } from './modules/helpdesk/helpdesk.admin.routes';
import { createHelpdeskAdminService } from './modules/helpdesk/helpdesk.admin.service';
import { createHelpdeskRouter } from './modules/helpdesk/helpdesk.routes';
import { createHelpdeskService } from './modules/helpdesk/helpdesk.service';
import { createLeaveAdminRouter } from './modules/leave/leave.admin.routes';
import { createLeaveAdminService } from './modules/leave/leave.admin.service';
import { createLeaveRouter } from './modules/leave/leave.routes';
import { createLeaveService } from './modules/leave/leave.service';
import { createOrganizationService } from './modules/organization/organization.service';
import { createPasswordTokensRouter } from './modules/password-tokens/password-tokens.routes';
import { createPasswordTokenService } from './modules/password-tokens/password-tokens.service';
import { createSandboxRouter } from './modules/sandbox/sandbox.routes';
import { createAdminUsersRouter } from './modules/users/admin-users.routes';
import { createAdminUserService } from './modules/users/admin-users.service';
import { createMeRouter } from './modules/users/me.routes';
import { createMeService } from './modules/users/me.service';
import { createWorkspacesRouter } from './modules/workspaces/workspaces.routes';
import { buildOpenApiDocument } from './openapi/document';

export interface AppDeps {
  env: Env;
  db: Db;
  clock: Clock;
  logger: Logger;
  storage: FileStorage;
  /** Called after every write that did not fail on our side. Wakes the background loops. */
  onWrite?: () => void;
  /** Extra routes mounted under /api/v1 (used by tests to exercise middleware). */
  extraRouter?: Router;
  /** Public cross-organisation routes (sign-up, sandboxes); built outside request code. */
  platformRouter: Router;
}

/** Builds the Express application without listening, so tests can drive it directly. */
export function createApp(deps: AppDeps): Express {
  const { env, db, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY_HOPS > 0) app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(pinoHttp({ logger, genReqId: genRequestId, serializers: { req: serializeRequest } }));
  app.use(helmet());

  app.get('/health', async (_req, res) => {
    try {
      await db.ping();
      res.status(200).json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  // Before anything is parsed or counted: a caller who came around the proxy costs nothing.
  if (env.EDGE_PROXY_SECRET) app.use(createEdgeGuard(env.EDGE_PROXY_SECRET));

  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  if (deps.onWrite) app.use(onWriteMiddleware(deps.onWrite));

  const openApi = buildOpenApiDocument();
  app.get('/openapi.json', (_req, res) => {
    res.json(openApi);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApi, { customSiteTitle: 'StaffHub API' }));

  app.use(
    '/files',
    createFilesRouter({
      clock: deps.clock,
      secret: env.FILES_SIGNING_SECRET,
      storage: deps.storage,
    }),
  );

  app.use('/api/v1/workspaces', createWorkspacesRouter({ env, db, clock: deps.clock }));

  app.use('/api/v1/auth', createAuthRouter({ env, db, clock: deps.clock, storage: deps.storage }));

  app.use('/api/v1/auth', createPasswordTokensRouter({ env, db, clock: deps.clock }));

  const organization = createOrganizationService({
    db,
    clock: deps.clock,
    storage: deps.storage,
    logger,
  });
  app.use(
    '/api/v1/organization',
    createOrganizationRouter({ env, db, clock: deps.clock, service: organization }),
  );
  app.use(
    '/api/v1/admin/organization',
    createOrganizationAdminRouter({ env, db, clock: deps.clock, service: organization }),
  );

  const departments = createDepartmentService({ db, clock: deps.clock, storage: deps.storage });
  app.use(
    '/api/v1/departments',
    createDepartmentsRouter({ env, db, clock: deps.clock, service: departments }),
  );
  app.use(
    '/api/v1/admin/departments',
    createDepartmentsAdminRouter({ env, db, clock: deps.clock, service: departments }),
  );

  const adminUsers = createAdminUserService({
    db,
    clock: deps.clock,
    storage: deps.storage,
    passwordTokens: createPasswordTokenService({ db, clock: deps.clock, env }),
    invitesPerDay: env.INVITES_PER_WORKSPACE_PER_DAY,
  });
  app.use(
    '/api/v1/admin/users',
    createAdminUsersRouter({ env, db, clock: deps.clock, service: adminUsers }),
  );

  const directory = createDirectoryService({ db, clock: deps.clock, storage: deps.storage });
  app.use(
    '/api/v1/directory',
    createDirectoryRouter({ env, db, clock: deps.clock, service: directory }),
  );

  const me = createMeService({ db, clock: deps.clock, storage: deps.storage, logger, directory });
  app.use('/api/v1/me', createMeRouter({ env, db, clock: deps.clock, service: me }));

  const adminPosts = createAdminPostService({
    db,
    clock: deps.clock,
    storage: deps.storage,
    logger,
  });
  app.use(
    '/api/v1/admin/posts',
    createPostsAdminRouter({ env, db, clock: deps.clock, service: adminPosts }),
  );

  const feed = createPostFeedService({ db, clock: deps.clock, storage: deps.storage });
  app.use('/api/v1/posts', createPostsRouter({ env, db, clock: deps.clock, service: feed }));

  const notifications = createNotificationService({ db, clock: deps.clock });
  app.use(
    '/api/v1/notifications',
    createNotificationsRouter({ env, db, clock: deps.clock, service: notifications }),
  );

  const leave = createLeaveService({ db, clock: deps.clock, storage: deps.storage });
  app.use('/api/v1/leave', createLeaveRouter({ env, db, clock: deps.clock, service: leave }));

  const leaveAdmin = createLeaveAdminService({ db, clock: deps.clock, storage: deps.storage });
  app.use(
    '/api/v1/admin/leave',
    createLeaveAdminRouter({ env, db, clock: deps.clock, service: leaveAdmin }),
  );

  const helpdesk = createHelpdeskService({ db, clock: deps.clock, storage: deps.storage, logger });
  app.use(
    '/api/v1/helpdesk',
    createHelpdeskRouter({ env, db, clock: deps.clock, service: helpdesk }),
  );

  const helpdeskAdmin = createHelpdeskAdminService({
    db,
    clock: deps.clock,
    storage: deps.storage,
    logger,
  });
  app.use(
    '/api/v1/admin/helpdesk',
    createHelpdeskAdminRouter({ env, db, clock: deps.clock, service: helpdeskAdmin }),
  );

  const auditLog = createAuditLogService({ db, clock: deps.clock, storage: deps.storage });
  app.use(
    '/api/v1/admin/audit-log',
    createAuditLogRouter({ env, db, clock: deps.clock, service: auditLog }),
  );

  const dashboardService = createDashboardService({ db, clock: deps.clock });
  app.use(
    '/api/v1/dashboard',
    createDashboardRouter({ env, db, clock: deps.clock, service: dashboardService }),
  );
  app.use(
    '/api/v1/admin/dashboard',
    createAdminDashboardRouter({ env, db, clock: deps.clock, service: dashboardService }),
  );

  app.use(
    '/api/v1/search',
    createSearchRouter({
      env,
      db,
      clock: deps.clock,
      service: createSearchService({ db, clock: deps.clock, storage: deps.storage }),
    }),
  );
  const fileDeps = { db, clock: deps.clock, storage: deps.storage, logger };
  app.use(
    '/api/v1/documents',
    createDocumentsRouter({
      env,
      db,
      clock: deps.clock,
      service: createDocumentsService(fileDeps),
    }),
  );
  app.use(
    '/api/v1/admin/documents',
    createDocumentsAdminRouter({
      env,
      db,
      clock: deps.clock,
      service: createDocumentsAdminService(fileDeps),
    }),
  );

  app.use(
    '/api/v1/sandbox',
    createSandboxRouter({ env, db, clock: deps.clock, storage: deps.storage }),
  );

  app.use('/api/v1', deps.platformRouter);

  if (deps.extraRouter) app.use('/api/v1', deps.extraRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
