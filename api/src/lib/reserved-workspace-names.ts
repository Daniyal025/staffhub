/** Workspace names nobody may sign up with: product, route and role names. */
export const RESERVED_WORKSPACE_NAMES: ReadonlySet<string> = new Set([
  'www',
  'app',
  'api',
  'admin',
  'demo',
  'try',
  'help',
  'support',
  'status',
  'docs',
  'blog',
  'mail',
  'static',
  'assets',
  'staffhub',
  'signup',
  'login',
]);

/** The prefix sandboxes use for their workspace names. */
export const SANDBOX_PREFIX = 'demo-';

/** True for a reserved name and for anything in the sandbox namespace. */
export function isReservedWorkspaceName(slug: string): boolean {
  return RESERVED_WORKSPACE_NAMES.has(slug) || slug.startsWith(SANDBOX_PREFIX);
}
