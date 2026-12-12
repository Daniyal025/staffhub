import { CircleAlert } from 'lucide-react';
import { messageFor } from '@/api/messages';

/** A failed submit, said above the form and announced to screen readers. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-ink"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" />
      {messageFor(error)}
    </p>
  );
}
