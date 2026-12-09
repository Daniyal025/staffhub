import type { Queryable } from '../../db/db';
import { ticketReference } from '../../lib/sla';
import { notify } from '../notifications/notify';
import type { TicketRow } from './helpdesk.repository';

const TITLE_MAX = 200;

const cut = (text: string, max = TITLE_MAX): string =>
  text.length > max ? text.slice(0, max) : text;
const linkTo = (ticket: { id: string }): string => `/helpdesk/tickets/${ticket.id}`;
const statusLabel = (status: string): string => status.replace(/_/g, ' ');

/**
 * Tells the requester their ticket changed status, unless they changed it themselves; then the
 * assignee hears instead (when there is one and it is someone else).
 */
export async function notifyStatusChanged(
  q: Queryable,
  ticket: TicketRow,
  actorId: string,
  now: Date,
): Promise<number> {
  const recipient = ticket.requesterId !== actorId ? ticket.requesterId : ticket.assigneeId;
  if (!recipient || recipient === actorId) return 0;
  return notify(
    q,
    {
      userIds: [recipient],
      type: 'ticket.status_changed',
      title: cut(`${ticketReference(ticket.number)} is now ${statusLabel(ticket.status)}`),
      body: ticket.subject,
      link: linkTo(ticket),
    },
    now,
  );
}

/** Tells the new assignee, unless they assigned themselves. */
export async function notifyAssigned(
  q: Queryable,
  ticket: TicketRow,
  actorId: string,
  now: Date,
): Promise<number> {
  if (!ticket.assigneeId || ticket.assigneeId === actorId) return 0;
  return notify(
    q,
    {
      userIds: [ticket.assigneeId],
      type: 'ticket.assigned',
      title: cut(`${ticketReference(ticket.number)} was assigned to you`),
      body: ticket.subject,
      link: linkTo(ticket),
    },
    now,
  );
}

const BODY_MAX = 200;

/**
 * Tells the requester about something another person added in public, and the assignee about
 * anything someone else added. Comments and attachments share this; only the titles differ.
 */
export async function notifyActivity(
  q: Queryable,
  ticket: TicketRow,
  activity: {
    actorId: string;
    isInternal: boolean;
    body: string;
    requesterTitle: string;
    assigneeTitle: string;
  },
  now: Date,
): Promise<number> {
  const body = cut(activity.body, BODY_MAX);
  let sent = 0;
  const toRequester = !activity.isInternal && ticket.requesterId !== activity.actorId;
  if (toRequester) {
    sent += await notify(
      q,
      {
        userIds: [ticket.requesterId],
        type: 'ticket.commented',
        title: cut(activity.requesterTitle),
        body,
        link: linkTo(ticket),
      },
      now,
    );
  }
  const assignee = ticket.assigneeId;
  if (
    assignee &&
    assignee !== activity.actorId &&
    !(toRequester && assignee === ticket.requesterId)
  ) {
    sent += await notify(
      q,
      {
        userIds: [assignee],
        type: 'ticket.commented',
        title: cut(activity.assigneeTitle),
        body,
        link: linkTo(ticket),
      },
      now,
    );
  }
  return sent;
}

export function notifyCommented(
  q: Queryable,
  ticket: TicketRow,
  comment: { authorId: string; body: string; isInternal: boolean },
  now: Date,
): Promise<number> {
  const reference = ticketReference(ticket.number);
  return notifyActivity(
    q,
    ticket,
    {
      actorId: comment.authorId,
      isInternal: comment.isInternal,
      body: comment.body,
      requesterTitle: `New reply on ${reference}`,
      assigneeTitle: `New comment on ${reference}`,
    },
    now,
  );
}

export function notifyAttachment(
  q: Queryable,
  ticket: TicketRow,
  upload: { uploaderId: string; fileName: string },
  now: Date,
): Promise<number> {
  const title = `New attachment on ${ticketReference(ticket.number)}`;
  return notifyActivity(
    q,
    ticket,
    {
      actorId: upload.uploaderId,
      isInternal: false,
      body: upload.fileName,
      requesterTitle: title,
      assigneeTitle: title,
    },
    now,
  );
}
