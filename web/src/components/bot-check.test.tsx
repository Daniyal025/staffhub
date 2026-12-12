import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BotCheck, LOCAL_TOKEN } from './bot-check';

let failNext = false;
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({
    siteKey,
    onSuccess,
    onError,
  }: {
    siteKey: string;
    onSuccess: (token: string) => void;
    onError: () => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        if (failNext) onError();
        else onSuccess('cf-token');
      }}
    >
      Cloudflare widget {siteKey}
    </button>
  ),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  failNext = false;
});

describe('BotCheck', () => {
  it('in local development with no site key, passes straight through without Cloudflare', () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    const onToken = vi.fn();
    render(<BotCheck onToken={onToken} />);
    expect(onToken).toHaveBeenCalledWith(LOCAL_TOKEN);
    expect(screen.queryByRole('button', { name: /Cloudflare widget/ })).toBeNull();
  });

  it('with a site key, shows the Cloudflare widget and passes on its token', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'real-key');
    const onToken = vi.fn();
    render(<BotCheck onToken={onToken} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cloudflare widget real-key' }));
    expect(onToken).toHaveBeenLastCalledWith('cf-token');
  });

  it('when the widget fails, says why and offers to try again', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'real-key');
    failNext = true;
    const onToken = vi.fn();
    render(<BotCheck onToken={onToken} />);
    await userEvent.click(screen.getByRole('button', { name: /Cloudflare widget/ }));
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('alert')).toHaveTextContent("The bot check couldn't load.");
    failNext = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try the bot check again' }));
    await userEvent.click(screen.getByRole('button', { name: /Cloudflare widget/ }));
    expect(onToken).toHaveBeenLastCalledWith('cf-token');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('outside development with no site key it never falls back to the test key and says the check is not set up', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    render(<BotCheck onToken={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Cloudflare widget/ })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "The bot check isn't set up on this site, so this form can't be sent.",
    );
  });
});
