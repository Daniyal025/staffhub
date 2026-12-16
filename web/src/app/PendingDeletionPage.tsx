import { useMutation } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useNavigate } from 'react-router';
import { api, unwrap } from '@/api/client';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { SIGN_OUT_FAILED, useSession, useWorkspace } from './session';

/** What the owner of a workspace being deleted sees on every workspace page. */
export function PendingDeletionPage() {
  const organization = useWorkspace();
  const session = useSession();
  const navigate = useNavigate();
  const cancel = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/organization/deletion'));
      await session.refreshOrganization();
    },
    onSuccess: () => {
      toast('Deletion cancelled. Your workspace is back.');
      void navigate(`/w/${organization.slug}/home`, { replace: true });
    },
  });
  const when = organization.deletionScheduledFor
    ? format(new Date(organization.deletionScheduledFor), 'd MMMM yyyy')
    : null;

  return (
    <PublicLayout>
      <PageTitle
        title={
          when
            ? `This workspace will be deleted on ${when}.`
            : 'This workspace is scheduled for deletion.'
        }
        intro={`Everything in ${organization.name} is deleted then: people, posts, leave, tickets and documents. Until that day you can cancel and carry on as before.`}
      />
      <FormError error={cancel.error} />
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={cancel.isPending}
          onClick={() => {
            cancel.mutate();
          }}
        >
          Cancel deletion
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            session.signOut().catch(() => {
              toast(SIGN_OUT_FAILED, 'danger');
            });
          }}
        >
          Sign out
        </Button>
      </div>
    </PublicLayout>
  );
}
