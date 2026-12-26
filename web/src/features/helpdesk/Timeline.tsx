import { format } from 'date-fns';
import { ErrorState } from '@/components/error-state';
import { LoadingRows } from '@/components/ui/skeleton';
import { useTicketEvents, type TicketEvent } from './api';
import { PRIORITY_LABELS } from './TicketStatus';
import { productName } from '@/lib/product';

const STATUS_WORDS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};
const word = (value: string | null, words: Record<string, string>) =>
  value ? (words[value] ?? value) : 'none';

/** One event in plain words: "Alex Morgan changed the status from Open to In progress". */
export function describeEvent(e: TicketEvent): string {
  const who = e.actor?.fullName ?? productName;
  switch (e.type) {
    case 'created':
      return `${who} raised the ticket with ${word(e.to, PRIORITY_LABELS)} priority`;
    case 'status_changed':
      return `${who} changed the status from ${word(e.from, STATUS_WORDS)} to ${word(e.to, STATUS_WORDS)}`;
    case 'priority_changed':
      return `${who} changed the priority from ${word(e.from, PRIORITY_LABELS)} to ${word(e.to, PRIORITY_LABELS)}`;
    case 'category_changed':
      return `${who} moved it from ${e.from ?? 'no category'} to ${e.to ?? 'no category'}`;
    case 'assigned':
      return e.to ? `${who} assigned it to ${e.to}` : `${who} unassigned it`;
    case 'attachment_added':
      return `${who} attached ${e.to ?? 'a file'}`;
    case 'rated':
      return `${who} rated it ${e.to ?? ''} out of 5`;
  }
}

export function Timeline({ ticketId }: { ticketId: string }) {
  const events = useTicketEvents(ticketId, true);
  if (events.isError) {
    return <ErrorState error={events.error} onRetry={() => events.refetch()} />;
  }
  if (!events.data) return <LoadingRows rows={3} label="Loading the timeline" />;
  return (
    <ol aria-label="Timeline" className="flex flex-col gap-3 border-l-2 border-line pl-4">
      {events.data.map((e) => (
        <li key={e.id} className="flex flex-col">
          <span>{describeEvent(e)}</span>
          <time dateTime={e.createdAt} className="text-sm text-ink-muted">
            {format(new Date(e.createdAt), 'd MMM yyyy, HH:mm')}
          </time>
        </li>
      ))}
    </ol>
  );
}
