import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { resolveActiveWorkspace } from './resolve-workspace';

export interface Workspace {
  slug: string;
  name: string;
}

export interface WorkspaceService {
  /** A workspace people may sign in to. 404 if missing or closed, 403 if suspended. */
  lookup(slug: string): Promise<Workspace>;
  /**
   * Queues an email to the address with a link to each of its workspaces, at most once per address
   * per 5 minutes. Silent when it has none: nothing here tells the caller whether it has any.
   */
  find(email: string): Promise<void>;
}

export function createWorkspaceService(deps: { db: Db; env: Env; clock: Clock }): WorkspaceService {
  const { db, env, clock } = deps;

  return {
    async lookup(slug) {
      const ref = await resolveActiveWorkspace(db, slug, clock.now());
      return { slug: ref.slug, name: ref.name };
    },

    async find(email) {
      const workspaces = await db.workspacesForEmail(email);
      if (workspaces.length === 0) return;
      const base = env.APP_WEB_URL.replace(/\/+$/, '');
      const lines = workspaces.map(({ slug, name }) => `${name}: ${base}/w/${slug}`).join('\n');
      // A list still inside its cooldown is not queued again; the caller sees no difference.
      await db.enqueueWorkspaceListEmail(
        email,
        `Your ${env.PRODUCT_NAME} workspaces`,
        `Hello,\n\nThis email address has a ${env.PRODUCT_NAME} account in these workspaces:\n\n${lines}\n\nIf you did not ask for this, you can ignore this email.\n`,
        clock.now(),
      );
    },
  };
}
