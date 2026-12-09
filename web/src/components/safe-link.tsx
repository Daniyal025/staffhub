import type { ReactNode } from 'react';
import { isExternal, safeUrl } from '@/lib/safe-url';
import { cn } from '@/lib/cn';

/**
 * A link to a URL someone typed (a post body, a department's quick links).
 * Unsafe schemes render as plain text; external links open in a new tab.
 */
export function SafeLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const safe = safeUrl(href);
  if (!safe) return <span className={className}>{children}</span>;
  const external = isExternal(safe);
  return (
    <a
      href={safe}
      className={cn('font-semibold text-primary underline', className)}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
      {external ? <span className="sr-only"> (opens in a new tab)</span> : null}
    </a>
  );
}
