import { Link, useParams, useRouteError } from 'react-router';
import { Button, buttonVariants } from '@/components/ui/button';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';

export function NotFoundPage() {
  return (
    <PublicLayout>
      <PageTitle
        title="We couldn't find that page."
        intro="The link may be out of date, or the page may have moved."
      />
      <Link to="/" className={buttonVariants({ variant: 'secondary', className: 'self-start' })}>
        Go to the start page
      </Link>
    </PublicLayout>
  );
}

/** Shown when a page fails to render; the error is logged for whoever is debugging. */
export function RouteErrorPage() {
  const error = useRouteError();
  console.error(error);
  return (
    <PublicLayout>
      <PageTitle
        title="Something went wrong on this page."
        intro="Reload the page to try again. If it keeps happening, tell your workspace admin."
      />
      <Button
        className="self-start"
        onClick={() => {
          window.location.reload();
        }}
      >
        Reload the page
      </Button>
    </PublicLayout>
  );
}

/** A missing page inside a workspace, shown within the app's frame. */
export function WorkspaceNotFound() {
  const { slug = '' } = useParams();
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-3xl">We couldn't find that page.</h1>
      <p className="text-ink-muted">The link may be out of date, or the page may have moved.</p>
      <Link to={`/w/${slug}/home`} className={buttonVariants({ variant: 'secondary' })}>
        Go to Home
      </Link>
    </div>
  );
}
