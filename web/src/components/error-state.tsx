import { CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { messageFor } from '@/api/messages';
import { Button } from './ui/button';

/**
 * A failed load: what happened, and a way to try again. When onRetry returns a promise (a
 * refetch), the button says so until it settles.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => unknown }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-4 rounded-panel border border-danger/30 bg-surface p-panel"
    >
      <p className="flex items-center gap-2 text-ink">
        <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />
        {messageFor(error)}
      </p>
      <Button
        variant="secondary"
        disabled={retrying}
        onClick={() => {
          const result = onRetry();
          if (result instanceof Promise) {
            setRetrying(true);
            void result.finally(() => {
              setRetrying(false);
            });
          }
        }}
      >
        {retrying ? 'Trying again…' : 'Try again'}
      </Button>
    </div>
  );
}
