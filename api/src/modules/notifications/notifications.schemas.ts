import { z } from 'zod';
import { pageQuery, pageSchema } from '../../lib/pagination';

export const notificationsQuery = pageQuery.extend({
  unread: z
    .enum(['true', 'false'])
    .optional()
    .meta({ description: 'true lists only unread notifications' }),
});

export const notificationIdParams = z.object({ id: z.uuid() });

export const notificationSchema = z
  .object({
    id: z.uuid(),
    type: z.string().meta({ description: 'For example announcement.published' }),
    title: z.string(),
    body: z.string(),
    link: z.string().nullable().meta({ description: 'A path in the client app' }),
    readAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Notification' });

export const notificationPageSchema = pageSchema(notificationSchema).meta({
  id: 'NotificationPage',
});

export const unreadCountSchema = z.object({ count: z.number().int() }).meta({ id: 'UnreadCount' });

export const readAllSchema = z.object({ updated: z.number().int() }).meta({ id: 'ReadAllResult' });

export type NotificationsQuery = z.infer<typeof notificationsQuery>;
