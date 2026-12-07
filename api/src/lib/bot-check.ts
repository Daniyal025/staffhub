import type { Logger } from './logger';

/** Decides whether a request comes from a person. */
export interface BotCheck {
  verify(token: string, remoteIp: string | undefined): Promise<boolean>;
}

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Verifies a Turnstile token with Cloudflare. Fails closed: a network error, a timeout, a non-2xx
 * answer or an unreadable body all count as a failed check. Neither the secret nor the token is logged.
 */
export function createTurnstileBotCheck(options: {
  secret: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  logger: Logger;
}): BotCheck {
  const { secret, fetchImpl = fetch, timeoutMs = 5000, logger } = options;
  return {
    async verify(token, remoteIp) {
      const form = new URLSearchParams({ secret, response: token });
      if (remoteIp) form.set('remoteip', remoteIp);
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, timeoutMs);
      try {
        const res = await fetchImpl(SITEVERIFY_URL, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        if (!res.ok) {
          logger.warn({ status: res.status }, 'Turnstile verification answered with an error');
          return false;
        }
        const json = (await res.json()) as { success?: unknown } | null;
        return json?.success === true;
      } catch (err) {
        logger.warn({ err }, 'Turnstile verification failed; treating the check as failed');
        return false;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Passes everything. Only for development without a Turnstile secret; warns once on first use. */
export function createAllowAllBotCheck(logger: Logger): BotCheck {
  let warned = false;
  return {
    verify() {
      if (!warned) {
        warned = true;
        logger.warn('TURNSTILE_SECRET_KEY is not set: the bot check lets every request through');
      }
      return Promise.resolve(true);
    },
  };
}
