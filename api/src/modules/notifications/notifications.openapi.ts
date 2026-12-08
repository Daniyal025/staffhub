import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  notificationIdParams,
  notificationPageSchema,
  notificationsQuery,
  readAllSchema,
  unreadCountSchema,
} from './notifications.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const tags = ['Notifications'];

registry.registerPath({
  method: 'get',
  path: '/api/v1/notifications',
  tags,
  summary: "The caller's notifications, newest first",
  security: bearerSecurity,
  request: { query: notificationsQuery },
  responses: {
    200: { description: 'A page of notifications', ...json(notificationPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/notifications/unread-count',
  tags,
  summary: "How many of the caller's notifications are unread",
  description: 'Clients poll this for the bell badge.',
  security: bearerSecurity,
  responses: {
    200: { description: 'The unread count', ...json(unreadCountSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/notifications/{id}/read',
  tags,
  summary: 'Mark one notification read',
  description: "Marking an already read notification changes nothing. Someone else's answers 404.",
  security: bearerSecurity,
  request: { params: notificationIdParams },
  responses: {
    204: { description: 'Marked read' },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/notifications/read-all',
  tags,
  summary: "Mark all of the caller's notifications read",
  security: bearerSecurity,
  responses: {
    200: { description: 'How many were marked read', ...json(readAllSchema) },
    ...problemResponses(401),
  },
});
