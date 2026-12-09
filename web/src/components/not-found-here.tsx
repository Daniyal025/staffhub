import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';

/** A missing record inside a section: what happened and the way back. */
export function NotFoundHere({
  message,
  back,
  backLabel,
}: {
  message: string;
  back: string;
  backLabel: string;
}) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-lg">{message}</p>
      <Link
        to={back}
        className="inline-flex items-center gap-1 font-semibold text-primary underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {backLabel}
      </Link>
    </div>
  );
}
