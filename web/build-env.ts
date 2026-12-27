/** What a production build must be given, and why it cannot be guessed. */
const REQUIRED = {
  VITE_TURNSTILE_SITE_KEY: 'use 1x00000000000000000000AA only for CI',
  VITE_PRODUCT_NAME: 'the public product name',
  VITE_CONTACT_EMAIL: 'the public contact address on the privacy page',
};

/** Refuses a production build that would ship without its public settings. */
export function checkBuildEnv(mode: string, env: Record<string, string | undefined>): void {
  if (mode !== 'production') return;
  for (const [name, hint] of Object.entries(REQUIRED)) {
    if (!env[name]?.trim()) throw new Error(`${name} must be set for a production build (${hint})`);
  }
}
