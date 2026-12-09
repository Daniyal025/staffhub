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
