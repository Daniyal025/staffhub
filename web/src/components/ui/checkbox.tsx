import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

/** A native checkbox in the primary colour. */
export function Checkbox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return <input type="checkbox" className={cn('size-4 accent-primary', className)} {...props} />;
}
