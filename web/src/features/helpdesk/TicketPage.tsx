import { Star } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { Button } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TicketAdminPanel } from '@/features/admin-helpdesk/TicketAdminPanel';
import { clock } from '@/lib/clock';
import { useRateTicket, useTicket, useTicketAction, type Ticket } from './api';
import { Attachments } from './Attachments';
import { Conversation } from './Conversation';
import { dueLabel } from './TicketsPage';
import { OverdueChip, PRIORITY_LABELS, TicketStatus } from './TicketStatus';
import { Timeline } from './Timeline';

function Rating({ ticket }: { ticket: Ticket }) {
  const rate = useRateTicket(ticket.id);
  if (ticket.satisfaction !== null) {
    return <p className="text-ink-muted">You rated this {ticket.satisfaction} out of 5.</p>;
  }
  if (!ticket.canRate) return null;
  return (
    <div className="flex flex-col gap-2">
      <FormError error={rate.error} />
      <div role="group" aria-labelledby="ticket-rate" className="flex flex-wrap items-center gap-2">
        <span id="ticket-rate" className="font-semibold">
          How did we do?
        </span>
        {[1, 2, 3, 4, 5].map((n) => (
          <Button
            key={n}
            variant="secondary"
            size="sm"
            aria-label={`${n} out of 5`}
            disabled={rate.isPending}
            onClick={() => {
              rate.mutate(n);
            }}
          >
            <Star aria-hidden="true" />
            {n}
          </Button>
        ))}
      </div>
    </div>
  );
}

function ResolvedActions({ ticket }: { ticket: Ticket }) {
  const action = useTicketAction(ticket.id);
  if (!ticket.canReopen && !ticket.canClose && !ticket.canRate && ticket.satisfaction === null) {
    return null;
  }
  return (
    <section className="flex flex-col gap-3 rounded-panel border border-success/30 bg-success/5 p-panel">
      {ticket.canReopen || ticket.canClose ? (
        <>
          <p>Is everything sorted? Close the ticket, or reopen it if you still need help.</p>
          <FormError error={action.error} />
          <div className="flex flex-wrap gap-2">
            {ticket.canClose ? (
              <Button
                disabled={action.isPending}
                onClick={() => {
                  action.mutate('close');
                }}
              >
                Close ticket
              </Button>
            ) : null}
            {ticket.canReopen ? (
              <Button
                variant="secondary"
                disabled={action.isPending}
                onClick={() => {
                  action.mutate('reopen');
                }}
              >
                Reopen
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      <Rating ticket={ticket} />
    </section>
  );
}

export function TicketPage() {
  const { ticketId = '' } = useParams();
  const { slug } = useWorkspace();
  const ticket = useTicket(ticketId);
  const back = `/w/${slug}/helpdesk`;

  if (ticket.isError) {
    return isApiError(ticket.error) && ticket.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that ticket."
        back={back}
        backLabel="Back to Helpdesk"
      />
    ) : (
      <ErrorState error={ticket.error} onRetry={() => ticket.refetch()} />
    );
  }
  if (!ticket.data) return <LoadingRows label="Loading the ticket" />;
  const t = ticket.data;
  const due = dueLabel(t, clock.now());

  return (
    <div className="flex flex-col gap-6">
      <Link to={back} className="self-start text-sm font-semibold text-primary underline">
        Back to Helpdesk
      </Link>
      <div className="flex flex-col gap-3">
        <span className="tabular text-sm text-ink-muted">{t.reference}</span>
        <h1 className="text-3xl">{t.subject}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <TicketStatus status={t.status} />
          {t.isOverdue ? <OverdueChip /> : null}
          <span>{PRIORITY_LABELS[t.priority]} priority</span>
          <span>{t.category.name}</span>
          {due ? <span>{due}</span> : null}
          <span className="text-ink-muted">
            {t.assignee ? `Assigned to ${t.assignee.fullName}` : 'Not assigned yet'}
          </span>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <p className="rounded-panel border border-line bg-surface p-panel break-words whitespace-pre-wrap">
            {t.description}
          </p>
          <ResolvedActions ticket={t} />
          <Tabs defaultValue="conversation" className="flex flex-col gap-4">
            <TabsList>
              <TabsTrigger value="conversation">Conversation</TabsTrigger>
              <TabsTrigger value="timeline">Timeline</TabsTrigger>
            </TabsList>
            <TabsContent value="conversation">
              <Conversation ticket={t} />
            </TabsContent>
            <TabsContent value="timeline">
              <Timeline ticketId={t.id} />
            </TabsContent>
          </Tabs>
        </div>
        <aside className="flex flex-col gap-4">
          {t.canManage ? <TicketAdminPanel ticket={t} /> : null}
          <Attachments ticketId={t.id} canUpload={t.canComment} />
        </aside>
      </div>
    </div>
  );
}
