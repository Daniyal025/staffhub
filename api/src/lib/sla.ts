export type Priority = 'low' | 'medium' | 'high' | 'urgent';

/** Hours from creation until a ticket is due, by priority (base spec §7.5). Calendar hours. */
export const SLA_HOURS: Record<Priority, number> = { urgent: 4, high: 24, medium: 72, low: 120 };

const HOUR_MS = 3_600_000;

export function dueAtFor(createdAt: Date, priority: Priority): Date {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * HOUR_MS);
}

/** Open or in progress and past its due time. */
export function isOverdue(ticket: { status: string; dueAt: Date }, now: Date): boolean {
  return (
    (ticket.status === 'open' || ticket.status === 'in_progress') &&
    ticket.dueAt.getTime() < now.getTime()
  );
}

/** HD-1042: the ticket number with at least four digits. */
export function ticketReference(n: number): string {
  return `HD-${String(n).padStart(4, '0')}`;
}
