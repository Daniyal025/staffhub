import { Link, useParams } from 'react-router';
import { buttonVariants } from '@/components/ui/button';

/** A signed-in person on a page their role can't use: what it is for and the way back. */
export function NoAccessPage({
  title = 'This page is for admins.',
  intro = 'Ask an admin of your workspace if you need something changed here.',
}: {
  title?: string;
  intro?: string;
}) {
  const { slug = '' } = useParams();
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-3xl">{title}</h1>
      <p className="text-ink-muted">{intro}</p>
      <Link to={`/w/${slug}/home`} className={buttonVariants({ variant: 'secondary' })}>
        Back to home
      </Link>
    </div>
  );
}
