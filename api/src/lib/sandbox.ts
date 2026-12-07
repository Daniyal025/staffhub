/** The two demo accounts every seeded workspace has. The demo admin is the workspace owner. */
export const DEMO_ADMIN_EMAIL = 'admin@staffhub.test';
export const DEMO_EMPLOYEE_EMAIL = 'employee@staffhub.test';

/** The largest avatar a sandbox accepts. Real workspaces keep the upload middleware's limit. */
export const SANDBOX_MAX_UPLOAD_BYTES = 1_048_576;

export interface SandboxFlags {
  isSandbox: boolean;
  expiresAt: Date | null;
}

/** A sandbox whose expires_at has been reached. A real workspace never expires, whatever expires_at says. */
export function isExpiredSandbox(org: SandboxFlags, now: Date): boolean {
  return org.isSandbox && org.expiresAt !== null && org.expiresAt.getTime() <= now.getTime();
}
