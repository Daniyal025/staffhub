import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router';
import { Button, buttonVariants } from '@/components/ui/button';
import { FullPageLoading } from '@/components/layout/full-page-loading';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import type { Organization } from '@/api/types';
import type { LoginState } from '@/features/auth/LoginPage';
import { useSession } from './session';
import { toast } from '@/components/ui/toast';
import { SIGN_OUT_FAILED } from './session';
import { PendingDeletionPage } from './PendingDeletionPage';
import { UnreachablePage } from './UnreachablePage';
import { WorkspaceClosedPage } from './WorkspaceClosedPage';

/** /w/:slug itself: the home page when signed in to it, otherwise its sign-in page. */
export function WorkspaceIndex() {
  const { slug = '' } = useParams();
  const session = useSession();
  if (session.status === 'loading') return <FullPageLoading />;
  const here = session.status === 'signedIn' && session.organization?.slug === slug;
  return <Navigate to={`/w/${slug}/${here ? 'home' : 'login'}`} replace />;
}

/** Workspace names are lowercase; /w/Acme opens /w/acme. */
export function WorkspaceRoot() {
  const { slug = '' } = useParams();
  const location = useLocation();
  if (slug !== slug.toLowerCase()) {
    const path = location.pathname.replace(`/w/${slug}`, `/w/${slug.toLowerCase()}`);
    return <Navigate to={path + location.search} replace />;
  }
  return <Outlet />;
}

/** Pages that need a session for this workspace. */
export function RequireSession() {
  const { slug = '' } = useParams();
  const location = useLocation();
  const session = useSession();

  if (session.status === 'loading') return <FullPageLoading />;
  if (session.status === 'unreachable') return <UnreachablePage onRetry={session.retry} />;
  if (session.status === 'signedOut') {
    if (session.closed) return <WorkspaceClosedPage reason={session.closed} slug={slug} />;
    const next = session.signedOutByChoice
      ? ''
      : `?next=${encodeURIComponent(location.pathname + location.search)}`;
    const state: LoginState | undefined = session.notice ? { notice: session.notice } : undefined;
    return <Navigate to={`/w/${slug}/login${next}`} replace state={state} />;
  }
  const organization = session.organization;
  if (organization && organization.slug !== slug) {
    return (
      <WorkspaceMismatch
        current={organization}
        wanted={slug}
        onSwitch={() => {
          session.signOut().catch(() => {
            toast(SIGN_OUT_FAILED, 'danger');
          });
        }}
      />
    );
  }
  // Only the owner can sign in to a workspace being deleted, and only to cancel it: nothing else
  // renders, so no other request is sent.
  if (organization?.status === 'pending_deletion') return <PendingDeletionPage />;
  return <Outlet />;
}

/** One workspace per browser: opening another one asks before signing out of this one. */
export function WorkspaceMismatch({
  current,
  wanted,
  onSwitch,
}: {
  current: Organization;
  wanted: string;
  onSwitch: () => void;
}) {
  return (
    <PublicLayout>
      <PageTitle
        title={`You're signed in to ${current.name}`}
        intro={`This browser can be signed in to one workspace at a time. To open ${wanted}, sign out of ${current.name} first.`}
      />
      <div className="flex flex-wrap gap-3">
        <Link to={`/w/${current.slug}/home`} className={buttonVariants()}>
          Go to {current.name}
        </Link>
        <Button variant="secondary" onClick={onSwitch}>
          Sign out and open {wanted}
        </Button>
      </div>
    </PublicLayout>
  );
}
