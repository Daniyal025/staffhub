import { useMutation } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { api, unwrap } from '@/api/client';
import { BotCheck } from '@/components/bot-check';
import { FormError } from '@/components/form-error';
import { PageTitle, PublicLayout, panelClasses } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { useBotCheck } from '@/lib/use-bot-check';
import type { CheckEmailState } from './SignupPage';

export function CheckEmailPage() {
  const state = useLocation().state as Partial<CheckEmailState> | null;
  const bot = useBotCheck();
  const resend = useMutation({
    mutationFn: async (body: CheckEmailState & { turnstileToken: string }) => {
      unwrap(await api.POST('/api/v1/signup/resend', { body }));
    },
    onSettled: bot.spend,
  });

  if (!state?.workspace || !state.email) {
    return (
      <PublicLayout>
        <PageTitle title="Check your email" />
        <div className={`flex flex-col gap-3 ${panelClasses}`}>
          <p>Check your inbox for the link we sent.</p>
          <p className="text-sm text-ink-muted">
            No email after a few minutes?{' '}
            <Link to="/signup" className="font-semibold text-primary underline">
              Sign up again
            </Link>
          </p>
        </div>
      </PublicLayout>
    );
  }
  const { workspace, email } = state;

  return (
    <PublicLayout>
      <PageTitle
        title="Check your email"
        intro={`We sent a link to ${email}. Open it to confirm your email and start ${workspace}.`}
      />
      <div className={`flex flex-col gap-4 ${panelClasses}`}>
        <p className="text-ink-muted">
          The link works for 24 hours. Check your spam folder if it hasn't arrived.
        </p>
        <FormError error={resend.error} />
        {resend.isSuccess ? (
          <p role="status">We sent a new link. It may take a minute to arrive.</p>
        ) : null}
        <BotCheck key={bot.key} onToken={bot.onToken} />
        {bot.error ? <p className="text-sm text-danger">{bot.error}</p> : null}
        <Button
          variant="secondary"
          className="self-start"
          disabled={resend.isPending}
          onClick={() => {
            const turnstileToken = bot.take();
            if (turnstileToken) resend.mutate({ workspace, email, turnstileToken });
          }}
        >
          Send the link again
        </Button>
      </div>
    </PublicLayout>
  );
}
