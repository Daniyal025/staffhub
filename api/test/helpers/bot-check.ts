import type { BotCheck } from '../../src/lib/bot-check';

/** The token fakeBotCheck accepts. */
export const PASSING_TURNSTILE_TOKEN = 'pass';

/** Passes for the token 'pass' and fails for anything else. */
export const fakeBotCheck: BotCheck = {
  verify: (token) => Promise.resolve(token === PASSING_TURNSTILE_TOKEN),
};
