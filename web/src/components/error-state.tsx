import { CircleAlert } from 'lucide-react';
import { messageFor } from '@/api/messages';
import { Button } from './ui/button';

/** A failed load: what happened, and a way to try again. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-4 rounded-panel border border-danger/30 bg-surface p-panel"
    >
      <p className="flex items-center gap-2 text-ink">
        <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />
        {messageFor(error)}
      </p>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
