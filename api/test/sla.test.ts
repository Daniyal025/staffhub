import { dueAtFor, isOverdue, SLA_HOURS, ticketReference } from '../src/lib/sla';

const created = new Date('2026-12-09T09:00:00.000Z');

describe('ticket SLA', () => {
  it('gives each priority its due time from creation', () => {
    expect(SLA_HOURS).toEqual({ urgent: 4, high: 24, medium: 72, low: 120 });
    expect(dueAtFor(created, 'urgent').toISOString()).toBe('2026-12-09T13:00:00.000Z');
    expect(dueAtFor(created, 'high').toISOString()).toBe('2026-12-10T09:00:00.000Z');
    expect(dueAtFor(created, 'medium').toISOString()).toBe('2026-12-12T09:00:00.000Z');
    expect(dueAtFor(created, 'low').toISOString()).toBe('2026-12-14T09:00:00.000Z');
  });

  it('is overdue only while open or in progress and past due', () => {
    const dueAt = new Date('2026-12-09T13:00:00.000Z');
    const after = new Date(dueAt.getTime() + 1);
    expect(isOverdue({ status: 'open', dueAt }, after)).toBe(true);
    expect(isOverdue({ status: 'in_progress', dueAt }, after)).toBe(true);
    expect(isOverdue({ status: 'open', dueAt }, dueAt)).toBe(false);
    expect(isOverdue({ status: 'resolved', dueAt }, after)).toBe(false);
    expect(isOverdue({ status: 'closed', dueAt }, after)).toBe(false);
  });

  it('formats the reference with at least four digits', () => {
    expect(ticketReference(1001)).toBe('HD-1001');
    expect(ticketReference(7)).toBe('HD-0007');
    expect(ticketReference(10000)).toBe('HD-10000');
  });
});
