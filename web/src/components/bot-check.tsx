import { Turnstile } from '@marsidev/react-turnstile';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/** Cloudflare's always-passing test key, used by builds that have no real key. */
const TEST_SITE_KEY = '1x00000000000000000000AA';

/**
 * Sent in local development when no site key is configured. The API checks nothing without its
 * own secret, so loading Cloudflare there only adds a way to get stuck.
 */
export const LOCAL_TOKEN = 'local-development';

function LocalPass({ onToken }: { onToken: (token: string) => void }) {
  useEffect(() => {
    onToken(LOCAL_TOKEN);
  }, [onToken]);
  return null;
}

/**
 * The Cloudflare Turnstile bot check. Each token works once: remount it (change its key) after a
 * submit so the next attempt gets a fresh token.
 */
export function BotCheck({ onToken }: { onToken: (token: string | null) => void }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // An empty VITE_TURNSTILE_SITE_KEY= in a .env file counts as no key.
  const raw = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
  const configured = raw?.trim() ? raw.trim() : undefined;

  if (!configured && import.meta.env.DEV) return <LocalPass onToken={onToken} />;

  if (failed) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p>
          The bot check couldn't load. Check your connection, or allow challenges.cloudflare.com if
          an ad or tracker blocker is on, then try again.
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
        >
          Try the bot check again
        </Button>
      </div>
    );
  }

  return (
    <Turnstile
      key={attempt}
      siteKey={configured ?? TEST_SITE_KEY}
      options={{ theme: 'auto', size: 'flexible' }}
      onSuccess={(token) => {
        onToken(token);
      }}
      onExpire={() => {
        onToken(null);
      }}
      onError={() => {
        onToken(null);
        setFailed(true);
      }}
    />
  );
}
