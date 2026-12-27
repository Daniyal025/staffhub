import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { api, unwrap } from '@/api/client';
import { useSession } from '@/app/session';
import { BotCheck } from '@/components/bot-check';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { useBotCheck } from '@/lib/use-bot-check';
import { productName } from '@/lib/product';

export function TryDemoPage() {
  const navigate = useNavigate();
  const session = useSession();
  const bot = useBotCheck();
  const open = useMutation({
    mutationFn: async (turnstileToken: string) =>
      session.signIn(unwrap(await api.POST('/api/v1/sandboxes', { body: { turnstileToken } }))),
    onSuccess: (organization) => {
      void navigate(`/w/${organization.slug}/home`);
    },
    onSettled: bot.spend,
  });

  return (
    <PublicLayout>
      <PageTitle
        title={`Try ${productName}`}
        intro="Open a private demo workspace with eight departments and about sixty people. Try it as an admin, then switch to see what staff see."
      />
      <div className={`flex flex-col gap-4 ${panelClasses}`}>
        <p className="text-ink-muted">
          It closes on its own and everything in it is deleted. Nothing you do there reaches a real
          person.
        </p>
        <FormError error={open.error} />
        <BotCheck key={bot.key} onToken={bot.onToken} />
        {bot.error ? <p className="text-sm text-danger">{bot.error}</p> : null}
        <Button
          disabled={open.isPending}
          onClick={() => {
            const token = bot.take();
            if (token) open.mutate(token);
          }}
        >
          Open a demo workspace
        </Button>
        {open.isPending ? (
          <p role="status" className="text-sm text-ink-muted">
            Setting up your workspace. This takes a few seconds.
          </p>
        ) : null}
      </div>
      <p className="text-sm text-ink-muted">
        Ready for the real thing?{' '}
        <Link to="/signup" className="font-semibold text-primary underline">
          Create a workspace
        </Link>
      </p>
    </PublicLayout>
  );
}
