import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import type { ClosedReason } from './session';
import { productName } from '@/lib/product';

/** Shown when the session's workspace refused it: a closed demo, a suspension, a deletion. */
export function WorkspaceClosedPage({ reason, slug }: { reason: ClosedReason; slug: string }) {
  return (
    <PublicLayout>
      {reason === 'expired' ? (
        <>
          <PageTitle
            title="This demo has closed."
            intro="Demo workspaces are removed when they close. Start a new one to keep exploring."
          />
          <Link to="/try" className={buttonVariants({ className: 'self-start' })}>
            Start a new demo
          </Link>
        </>
      ) : reason === 'suspended' ? (
        <>
          <PageTitle
            title="This workspace has been suspended."
            intro={`Your workspace owner can contact ${productName} to have it restored.`}
          />
          <Link
            to="/"
            className={buttonVariants({ variant: 'secondary', className: 'self-start' })}
          >
            Go to the start page
          </Link>
        </>
      ) : (
        <>
          <PageTitle
            title="This workspace is scheduled for deletion."
            intro="Only the owner can sign in, to cancel the deletion."
          />
          <Link
            to={`/w/${slug}/login`}
            className={buttonVariants({ variant: 'secondary', className: 'self-start' })}
          >
            Sign in as the owner
          </Link>
        </>
      )}
    </PublicLayout>
  );
}
