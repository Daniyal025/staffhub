import { Turnstile } from '@marsidev/react-turnstile';

/** Cloudflare's always-passing test key, used when no real key is configured (local development). */
const TEST_SITE_KEY = '1x00000000000000000000AA';

const siteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? TEST_SITE_KEY;

/**
 * The Cloudflare Turnstile bot check. Each token works once: remount it (change its key) after a
 * submit so the next attempt gets a fresh token.
 */
export function BotCheck({ onToken }: { onToken: (token: string | null) => void }) {
  return (
    <Turnstile
      siteKey={siteKey}
      options={{ theme: 'auto', size: 'flexible' }}
      onSuccess={(token) => {
        onToken(token);
      }}
      onExpire={() => {
        onToken(null);
      }}
      onError={() => {
        onToken(null);
      }}
    />
  );
}
