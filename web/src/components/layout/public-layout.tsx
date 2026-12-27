import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { productName } from '@/lib/product';

/**
 * The frame for pages outside a workspace: the wordmark, one narrow column and a link to the
 * privacy page. `wide` suits pages of running text.
 */
export function PublicLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="px-gutter-narrow py-6 sm:px-gutter">
        <Link to="/" className="text-lg font-semibold text-ink">
          {productName}
        </Link>
      </header>
      <main
        className={cn(
          'mx-auto flex w-full flex-1 flex-col gap-6 px-gutter-narrow pb-16',
          wide ? 'max-w-2xl gap-10' : 'max-w-md',
        )}
      >
        {children}
      </main>
      <footer className="px-gutter-narrow py-6 text-center text-sm">
        <Link to="/privacy" className="text-ink-muted underline hover:text-ink">
          Privacy
        </Link>
      </footer>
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
