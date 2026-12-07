import type { Db } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { OrgTemplate } from '../../lib/organization-types';
import { hashPassword } from '../../lib/password';
import { isReservedWorkspaceName } from '../../lib/reserved-workspace-names';
import { departmentSlug, TEMPLATES } from '../../lib/templates';
import { parseOrgToken, sha256Hex } from '../../lib/tokens';
import type { AuthResult, AuthService } from '../../modules/auth/auth.service';
import { insertDepartment } from '../../modules/departments/departments.repository';
import { touchLastActive } from '../../modules/organization/organization.repository';
import {
  findPasswordToken,
  findPasswordTokenForUpdate,
  hasTokenCreatedSince,
  markPasswordTokenUsed,
  type PasswordTokenRow,
} from '../../modules/password-tokens/password-tokens.repository';
import type { PasswordTokenService } from '../../modules/password-tokens/password-tokens.service';
import {
  findActor,
  findUserByEmail,
  findUserById,
  insertUser,
  lockUser,
} from '../../modules/users/users.repository';
import {
  activateOrganization,
  deleteOrganization,
  findOrganizationBySlug,
  hasPendingWorkspaceOwnedBy,
  insertPendingOrganization,
  type OrganizationRow,
} from '../organizations.repository';
import type { PlatformDb } from '../platform-db';

/** A resend issues at most one new verification link per owner in this window. */
export const VERIFICATION_RESEND_COOLDOWN_MS = 5 * 60_000;

export interface SignupInput {
  organizationName: string;
  workspace: string;
  template: OrgTemplate;
  fullName: string;
  email: string;
  password: string;
}

export interface SignupService {
  /** Creates a pending workspace with its owner and departments, and mails a verification link. */
  signup(input: SignupInput, context?: { ip?: string | null }): Promise<{ workspace: string }>;
  /** Spends a verification token: activates the workspace and signs its owner in. */
  verify(token: string, userAgent?: string): Promise<AuthResult>;
  /** Mails a fresh link to a pending workspace's owner. Silent for everyone else. */
  resend(workspace: string, email: string): Promise<void>;
}

export interface SignupDeps {
  db: Db;
  platform: PlatformDb;
  clock: Clock;
  logger: Logger;
  auth: Pick<AuthService, 'startSession'>;
  passwordTokens: Pick<PasswordTokenService, 'issue'>;
}

const invalidToken = (): AppError =>
  new AppError(
    400,
    'VERIFICATION_TOKEN_INVALID',
    'This verification link is invalid or has expired',
  );

function usable(row: PasswordTokenRow | null, now: Date): row is PasswordTokenRow {
  return (
    row !== null &&
    row.purpose === 'verify_email' &&
    row.usedAt === null &&
    row.expiresAt.getTime() > now.getTime()
  );
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

export function createSignupService(deps: SignupDeps): SignupService {
  const { db, platform, clock, logger, auth, passwordTokens } = deps;

  async function claimWorkspace(input: SignupInput): Promise<OrganizationRow> {
    try {
      return await insertPendingOrganization(platform, {
        slug: input.workspace,
        name: input.organizationName,
        template: input.template,
      });
    } catch (error) {
      // The unique slug index settles a race between two sign-ups for one name.
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'WORKSPACE_TAKEN', 'This workspace name is already taken');
      }
      throw error;
    }
  }

  return {
    async signup(input, context = {}) {
      if (isReservedWorkspaceName(input.workspace)) {
        throw new AppError(422, 'WORKSPACE_RESERVED', 'This workspace name is reserved');
      }
      if (await hasPendingWorkspaceOwnedBy(platform, input.email)) {
        throw new AppError(
          409,
          'SIGNUP_PENDING',
          'A workspace for this email is waiting for verification; check your inbox',
        );
      }
      // Hash before claiming the name, so the half-built window stays short.
      const passwordHash = await hashPassword(input.password);
      const org = await claimWorkspace(input);

      try {
        await db.forOrg(org.id).withTransaction(async (tx) => {
          const owner = await insertUser(tx, {
            email: input.email,
            passwordHash,
            fullName: input.fullName,
            role: 'owner',
          });
          for (const name of TEMPLATES[input.template].departments) {
            await insertDepartment(tx, {
              name,
              slug: departmentSlug(name),
              description: '',
              headUserId: null,
            });
          }
          await passwordTokens.issue(tx, org.id, owner, 'verify_email');
          await recordAudit(tx, {
            actorId: owner.id,
            action: 'organization.created',
            entityType: 'organization',
            entityId: org.id,
            changes: { slug: org.slug, name: org.name, template: org.template },
            ip: context.ip ?? null,
            at: clock.now(),
          });
        });
      } catch (error) {
        // The rows above rolled back; remove the organisation so the name is free again.
        try {
          await deleteOrganization(platform, org.id);
        } catch (cleanupError) {
          logger.error(
            { err: cleanupError, orgId: org.id },
            'Could not remove a half-created workspace',
          );
        }
        throw error;
      }
      return { workspace: org.slug };
    },

    async verify(token, userAgent) {
      const parsed = parseOrgToken(token);
      if (!parsed) throw invalidToken();
      const scoped = db.forOrg(parsed.orgId);
      const tokenHash = sha256Hex(token);

      // 1. Check read-only, so a bad link changes nothing.
      const found = await findPasswordToken(scoped, tokenHash);
      if (!usable(found, clock.now())) throw invalidToken();
      const owner = await findUserById(scoped, found.userId);
      if (!owner?.isActive) throw invalidToken();

      // 2. Activate. Already active is fine: a crash after this step must not strand the owner.
      await activateOrganization(platform, parsed.orgId);

      // 3. Spend the token and sign in, together. A second click finds the token used.
      return scoped.withTransaction(async (tx) => {
        // Lock order: user row, then token rows.
        await lockUser(tx, found.userId, 'update');
        const row = await findPasswordTokenForUpdate(tx, tokenHash);
        const now = clock.now();
        if (!usable(row, now)) throw invalidToken();
        const user = await findActor(tx, row.userId);
        // A workspace suspended or being deleted is not opened by an old link.
        if (!user?.isActive || user.orgStatus !== 'active') throw invalidToken();
        await markPasswordTokenUsed(tx, row.id, now);
        const result = await auth.startSession(tx, parsed.orgId, user, userAgent);
        await touchLastActive(tx, now);
        await recordAudit(tx, {
          actorId: user.id,
          action: 'organization.verified',
          entityType: 'organization',
          entityId: parsed.orgId,
          at: now,
        });
        return result;
      });
    },

    async resend(workspace, email) {
      const org = await findOrganizationBySlug(platform, workspace);
      if (org?.status !== 'pending_verification') return;
      const scoped = db.forOrg(org.id);
      const owner = await findUserByEmail(scoped, email);
      if (owner?.role !== 'owner' || !owner.isActive) return;
      await scoped.withTransaction(async (tx) => {
        // The user lock serialises two resends, so both cannot pass the cooldown check.
        await lockUser(tx, owner.id, 'update');
        const since = new Date(clock.now().getTime() - VERIFICATION_RESEND_COOLDOWN_MS);
        if (await hasTokenCreatedSince(tx, owner.id, 'verify_email', since)) return;
        // issue() marks the open verify_email tokens used first, so only the newest link works.
        await passwordTokens.issue(tx, org.id, owner, 'verify_email');
      });
    },
  };
}
