import type { ReactNode } from 'react';

/** What an empty list says, with the next thing to do. */
export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-panel border border-dashed border-line p-panel">
      <p className="text-ink-muted">{title}</p>
      {action}
    </div>
  );
}
