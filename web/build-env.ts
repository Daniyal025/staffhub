/** Refuses a production build that would ship without a Turnstile site key. */
export function checkBuildEnv(mode: string, env: Record<string, string | undefined>): void {
  if (mode !== 'production') return;
  if (!env.VITE_TURNSTILE_SITE_KEY?.trim()) {
    throw new Error(
      'VITE_TURNSTILE_SITE_KEY must be set for a production build (use 1x00000000000000000000AA only for CI)',
    );
  }
}
