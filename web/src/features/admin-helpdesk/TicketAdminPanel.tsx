import { useUser } from '@/app/session';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { Ticket, TicketPriority, TicketStatusValue } from '@/features/helpdesk/api';
import { PRIORITY_LABELS } from '@/features/helpdesk/TicketStatus';
import { useAdminCategories, useAssignees, useUpdateTicket, type TicketChange } from './api';

const STATUS_LABELS: Record<TicketStatusValue, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

/**
 * An admin's controls on a ticket. Each select saves on change and shows the saved value, so a
 * refused change (an invalid status move, say) snaps back to what the ticket really is.
 */
export function TicketAdminPanel({ ticket }: { ticket: Ticket }) {
  const me = useUser();
  const update = useUpdateTicket(ticket.id);
  const categories = useAdminCategories();
  const assignees = useAssignees();
  const save = (change: TicketChange) => {
    if (!update.isPending) update.mutate(change);
  };
  // An inactive category takes no new tickets, but the ticket's own stays listed.
  const categoryChoices = (categories.data ?? []).filter(
    (c) => c.isActive || c.id === ticket.category.id,
  );
  const assigneeChoices = assignees.data ?? [];
  const showAssignee =
    ticket.assignee && !assigneeChoices.some((p) => p.id === ticket.assignee?.id);

  return (
    <section
      aria-labelledby="ticket-admin"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="ticket-admin" className="text-lg">
        Manage this ticket
      </h2>
      <FormError error={update.error} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ticket-admin-status">Status</Label>
        <Select
          id="ticket-admin-status"
          value={ticket.status}
          disabled={update.isPending}
          onChange={(event) => {
            save({ status: event.target.value as TicketStatusValue });
          }}
        >
          {Object.entries(STATUS_LABELS).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ticket-admin-priority">Priority</Label>
        <Select
          id="ticket-admin-priority"
          value={ticket.priority}
          disabled={update.isPending}
          onChange={(event) => {
            save({ priority: event.target.value as TicketPriority });
          }}
        >
          {(['urgent', 'high', 'medium', 'low'] as const).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </Select>
        <p className="text-sm text-ink-muted">Changing it moves the due time.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ticket-admin-category">Category</Label>
        <Select
          id="ticket-admin-category"
          value={ticket.category.id}
          disabled={update.isPending || !categories.data}
          onChange={(event) => {
            save({ categoryId: event.target.value });
          }}
        >
          {categories.data ? null : (
            <option value={ticket.category.id}>{ticket.category.name}</option>
          )}
          {categoryChoices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ticket-admin-assignee">Assignee</Label>
        <Select
          id="ticket-admin-assignee"
          value={ticket.assignee?.id ?? ''}
          disabled={update.isPending}
          onChange={(event) => {
            save({ assigneeId: event.target.value || null });
          }}
        >
          <option value="">Unassigned</option>
          {showAssignee && ticket.assignee ? (
            <option value={ticket.assignee.id}>{ticket.assignee.fullName}</option>
          ) : null}
          {assigneeChoices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
        </Select>
        {ticket.assignee?.id === me.id ? null : (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={update.isPending}
            onClick={() => {
              save({ assigneeId: me.id });
            }}
          >
            Assign to me
          </Button>
        )}
      </div>
    </section>
  );
}
