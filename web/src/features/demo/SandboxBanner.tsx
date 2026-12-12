import { useMutation } from '@tanstack/react-query';
import { formatDistanceStrict } from 'date-fns';
import { Clock } from 'lucide-react';
import { useNavigate } from 'react-router';
import { api, unwrap } from '@/api/client';
import { messageFor } from '@/api/messages';
import { useSession } from '@/app/session';
import { toast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/clock';

/** The strip at the top of a demo workspace: when it closes, and a switch between the two views. */
export function SandboxBanner() {
  const session = useSession();
  const navigate = useNavigate();
  const now = useNow();
  const switchView = useMutation({
    mutationFn: async (persona: 'admin' | 'employee') =>
      session.signIn(unwrap(await api.POST('/api/v1/sandbox/persona', { body: { persona } }))),
    onSuccess: (organization) => {
      void navigate(`/w/${organization.slug}/home`);
    },
    onError: (error) => {
      toast(messageFor(error), 'danger');
    },
  });

  const organization = session.organization;
  if (!organization?.isSandbox || !session.user) return null;
  const asEmployee = session.user.role === 'employee';
  const expiresAt = organization.expiresAt ? new Date(organization.expiresAt) : null;
  const closed = expiresAt !== null && expiresAt <= now;
  const closesIn =
    expiresAt && !closed ? formatDistanceStrict(expiresAt, now, { roundingMethod: 'floor' }) : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-primary/20 bg-primary-soft px-gutter-narrow py-2 sm:px-gutter">
      <p className="flex items-center gap-2 text-sm">
        <Clock aria-hidden="true" className="size-4 shrink-0 text-primary" />
        {closed
          ? 'This demo workspace has closed.'
          : closesIn
            ? `This demo workspace closes in ${closesIn}.`
            : 'This is a demo workspace.'}{' '}
        <span className="text-ink-muted">
          {asEmployee ? 'You are seeing what staff see.' : 'You are seeing the admin view.'}
        </span>
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={switchView.isPending}
        onClick={() => {
          switchView.mutate(asEmployee ? 'admin' : 'employee');
        }}
      >
        {asEmployee ? 'Switch to admin view' : 'Switch to employee view'}
      </Button>
    </div>
  );
}
