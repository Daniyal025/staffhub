import { format } from 'date-fns';
import { Lock } from 'lucide-react';
import { useRef, useState } from 'react';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { StatusChip } from '@/components/status-chip';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { useAddComment, useTicketComments, type Ticket } from './api';

function ReplyForm({ ticket }: { ticket: Ticket }) {
  const add = useAddComment(ticket.id);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [empty, setEmpty] = useState(false);
  const sending = useRef(false);

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (sending.current) return;
        if (!body.trim()) {
          setEmpty(true);
          return;
        }
        sending.current = true;
        add.mutate(
          { body: body.trim(), ...(internal ? { isInternal: true } : {}) },
          {
            onSuccess: () => {
              setBody('');
              setInternal(false);
            },
            onSettled: () => {
              sending.current = false;
            },
          },
        );
      }}
    >
      <FormError error={add.error} />
      <Field id="ticket-reply" label="Reply" error={empty ? 'Write a reply first.' : undefined}>
        <Textarea
          id="ticket-reply"
          rows={4}
          maxLength={5000}
          value={body}
          aria-invalid={empty || undefined}
          aria-describedby={empty ? 'ticket-reply-error' : undefined}
          onChange={(event) => {
            setBody(event.target.value);
            if (event.target.value.trim()) setEmpty(false);
          }}
        />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {ticket.canManage ? (
          <label className="flex items-center gap-2">
            <Checkbox
              checked={internal}
              onChange={(event) => {
                setInternal(event.target.checked);
              }}
            />
            Internal note (only admins see it)
          </label>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={add.isPending}>
          {internal ? 'Add internal note' : 'Send reply'}
        </Button>
      </div>
    </form>
  );
}

/** The ticket's replies, oldest first, shown as plain text. */
export function Conversation({ ticket }: { ticket: Ticket }) {
  const comments = useTicketComments(ticket.id);
  return (
    <div className="flex flex-col gap-5">
      {comments.isError ? (
        <ErrorState error={comments.error} onRetry={() => void comments.refetch()} />
      ) : !comments.data ? (
        <LoadingRows rows={2} label="Loading the conversation" />
      ) : comments.data.length === 0 ? (
        <p className="text-ink-muted">No replies yet.</p>
      ) : (
        <ul aria-label="Conversation" className="flex flex-col gap-3">
          {comments.data.map((c) => (
            <li
              key={c.id}
              className={cn(
                'flex gap-3 rounded-panel border border-line bg-surface p-4',
                c.isInternal && 'border-warning/40 bg-warning/5',
              )}
            >
              <Avatar
                name={c.author?.fullName ?? 'Deleted user'}
                src={c.author?.avatarUrl}
                size="sm"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{c.author?.fullName ?? 'Deleted user'}</span>
                  <time dateTime={c.createdAt} className="text-sm text-ink-muted">
                    {format(new Date(c.createdAt), 'd MMM yyyy, HH:mm')}
                  </time>
                  {c.isInternal ? <StatusChip tone="warning" icon={Lock} label="Internal" /> : null}
                </div>
                <p className="break-words whitespace-pre-wrap">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {ticket.canComment ? (
        <ReplyForm ticket={ticket} />
      ) : (
        <p className="text-ink-muted">This ticket is closed.</p>
      )}
    </div>
  );
}
