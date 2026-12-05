import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Mailer } from '../../lib/mailer';
import { resolveActiveWorkspace } from './resolve-workspace';

export interface Workspace {
  slug: string;
  name: string;
}

export interface WorkspaceService {
  /** A workspace people may sign in to. 404 if missing or closed, 403 if suspended. */
  lookup(slug: string): Promise<Workspace>;
  /** Emails the address a link to each of its workspaces. Silent when it has none. */
  find(email: string): Promise<void>;
}

export function createWorkspaceService(deps: {
  db: Db;
  env: Env;
  mailer: Mailer;
}): WorkspaceService {
  const { db, env, mailer } = deps;

  return {
    async lookup(slug) {
      const ref = await resolveActiveWorkspace(db, slug);
      return { slug: ref.slug, name: ref.name };
    },

    async find(email) {
      const workspaces = await db.workspacesForEmail(email);
      if (workspaces.length === 0) return;
      const base = env.APP_WEB_URL.replace(/\/+$/, '');
      const lines = workspaces.map(({ slug, name }) => `${name}: ${base}/w/${slug}`).join('\n');
      // Awaited for now; Plan 04 moves mail off the request path.
      await mailer.send({
        to: email,
        subject: 'Your StaffHub workspaces',
        text: `Hello,\n\nThis email address has a StaffHub account in these workspaces:\n\n${lines}\n\nIf you did not ask for this, you can ignore this email.\n`,
      });
    },
  };
}
