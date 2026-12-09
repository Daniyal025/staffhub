import { randomInt } from 'node:crypto';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { FileStorage } from '../../lib/storage';
import { SANDBOX_PREFIX } from '../../lib/reserved-workspace-names';
import { DEMO_ADMIN_EMAIL } from '../../lib/sandbox';
import type { AuthResult, AuthService } from '../../modules/auth/auth.service';
import { touchLastActive } from '../../modules/organization/organization.repository';
import { findUserByEmail } from '../../modules/users/users.repository';
import {
  UNUSABLE_PASSWORD_HASH,
  writeSeedFiles,
  type SeedFile,
  type seedWorkspace,
} from '../demo-data/seed-workspace';
import {
  countLiveSandboxes,
  deleteOrganization,
  insertSandboxOrganization,
  lockSandboxCapacity,
  type OrganizationRow,
} from '../organizations.repository';
import type { PlatformDb } from '../platform-db';

export const SANDBOX_NAME = 'Demo Workspace';
/** A sandbox holds about sixty seeded people, so it gets room for 100 active users. */
export const SANDBOX_MAX_USERS = 100;
/** A slug that is already taken is retried this many times with a fresh one, then the error is rethrown. */
export const SANDBOX_SLUG_RETRIES = 3;

const HOUR_MS = 3_600_000;
const SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SLUG_SUFFIX_LENGTH = 8;

/** demo- and 8 characters from [a-z0-9], from a cryptographic source. */
export function randomSandboxSlug(): string {
  let suffix = '';
  for (let i = 0; i < SLUG_SUFFIX_LENGTH; i += 1) {
    suffix += SLUG_ALPHABET.charAt(randomInt(SLUG_ALPHABET.length));
  }
  return `${SANDBOX_PREFIX}${suffix}`;
}

export interface SandboxWorkspace {
  slug: string;
  name: string;
  expiresAt: string;
}

/** The owner's new session, and the sandbox it is in. */
export type SandboxCreated = AuthResult & { workspace: SandboxWorkspace };

export interface SandboxService {
  /** Creates a seeded sandbox and signs the visitor in as its owner. */
  create(context: { ip: string | null; userAgent?: string }): Promise<SandboxCreated>;
}

export interface SandboxDeps {
  env: Pick<Env, 'SANDBOX_MAX_LIVE' | 'SANDBOX_TTL_HOURS'>;
  db: Db;
  platform: PlatformDb;
  clock: Clock;
  logger: Logger;
  auth: Pick<AuthService, 'startSession'>;
  seed: typeof seedWorkspace;
  randomSlug: () => string;
  /** Where the seeded document files go once the workspace is committed. */
  storage: FileStorage;
}

const isSlugCollision = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === '23505' &&
  (error as { constraint?: unknown }).constraint === 'organizations_slug_key';

export function createSandboxService(deps: SandboxDeps): SandboxService {
  const { env, db, platform, clock, logger, auth, seed, randomSlug, storage } = deps;

  /**
   * Takes a slot and inserts the organisation. The lock makes the live count and the insert one
   * step, so two requests for the last slot cannot both pass the check.
   */
  async function claim(now: Date, expiresAt: Date): Promise<OrganizationRow> {
    for (let retry = 0; ; retry += 1) {
      try {
        return await platform.withTransaction(async (tx) => {
          await lockSandboxCapacity(tx);
          if ((await countLiveSandboxes(tx, now)) >= env.SANDBOX_MAX_LIVE) {
            throw new AppError(
              503,
              'SANDBOX_CAPACITY',
              'All demo workspaces are in use; try again later',
            );
          }
          return insertSandboxOrganization(tx, {
            slug: randomSlug(),
            name: SANDBOX_NAME,
            expiresAt,
            maxUsers: SANDBOX_MAX_USERS,
          });
        });
      } catch (error) {
        if (!isSlugCollision(error) || retry >= SANDBOX_SLUG_RETRIES) throw error;
      }
    }
  }

  return {
    async create(context) {
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + env.SANDBOX_TTL_HOURS * HOUR_MS);
      const org = await claim(now, expiresAt);

      try {
        let files: SeedFile[] = [];
        const session = await db.forOrg(org.id).withTransaction(async (tx) => {
          // A random seed, so each sandbox gets its own people. Nobody can sign in with a password.
          ({ files } = await seed(tx, {
            seed: randomInt(2 ** 32),
            demoPasswordHash: UNUSABLE_PASSWORD_HASH,
            now,
          }));
          const owner = await findUserByEmail(tx, DEMO_ADMIN_EMAIL);
          if (owner?.role !== 'owner') throw new Error('The seeded sandbox has no owner');
          await recordAudit(tx, {
            actorId: owner.id,
            action: 'organization.created',
            entityType: 'organization',
            entityId: org.id,
            changes: {
              slug: org.slug,
              name: org.name,
              template: org.template,
              isSandbox: true,
              expiresAt: expiresAt.toISOString(),
            },
            ip: context.ip,
            at: now,
          });
          const result = await auth.startSession(tx, org.id, owner, context.userAgent);
          await touchLastActive(tx, now);
          return result;
        });
        // A file that cannot be written only breaks that document's download, not the sandbox.
        await writeSeedFiles(storage, files, (key, error) => {
          logger.warn({ err: error, key, orgId: org.id }, 'Could not write a demo file');
        });
        return {
          ...session,
          workspace: { slug: org.slug, name: org.name, expiresAt: expiresAt.toISOString() },
        };
      } catch (error) {
        // The workspace content rolled back; remove the organisation so it holds no slot.
        try {
          await deleteOrganization(platform, org.id);
        } catch (cleanupError) {
          logger.error(
            { err: cleanupError, orgId: org.id },
            'Could not remove a half-created sandbox',
          );
        }
        throw error;
      }
    },
  };
}
