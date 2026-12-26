import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { productName } from '@/lib/product';

/** The frame for pages outside a workspace: the wordmark and one narrow column. */
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="px-gutter-narrow py-6 sm:px-gutter">
        <Link to="/" className="text-lg font-semibold text-ink">
          {productName}
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-gutter-narrow pb-16">
        {children}
      </main>
    </div>
  );
}

/** A page heading with an optional line under it. */
export function PageTitle({ title, intro }: { title: string; intro?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-3xl">{title}</h1>
      {intro ? <p className="text-ink-muted">{intro}</p> : null}
    </div>
  );
}

export const panelClasses = 'rounded-panel border border-line bg-surface p-panel';
