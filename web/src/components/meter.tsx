import { cn } from '@/lib/cn';

/**
 * A quantity against its limit, e.g. storage or seats. The text says it; the bar shows it and
 * turns to the danger colour at 90% or more, so colour never carries the meaning alone.
 */
export function Meter({
  label,
  value,
  max,
  text,
  className,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
  className?: string;
}) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-sm">{text}</span>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-valuetext={text}
        className="h-2 overflow-hidden rounded-full bg-ink/10"
      >
        <div
          className={cn('h-full rounded-full', share >= 0.9 ? 'bg-danger' : 'bg-primary')}
          style={{ width: `${String(Math.round(share * 100))}%` }}
        />
      </div>
    </div>
  );
}
