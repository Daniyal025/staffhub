import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { OrgTemplate } from '../../lib/organization-types';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../lib/password';
import { isReservedWorkspaceName } from '../../lib/reserved-workspace-names';
import { departmentSlug, TEMPLATES } from '../../lib/templates';
import { parseOrgToken, sha256Hex } from '../../lib/tokens';
import type { AuthResult, AuthService } from '../../modules/auth/auth.service';
import { insertDepartment } from '../../modules/departments/departments.repository';
import { insertTicketCategory } from '../../modules/helpdesk/helpdesk.repository';
import { insertLeaveType } from '../../modules/leave/leave.repository';
import { touchLastActive } from '../../modules/organization/organization.repository';
import {
  countTokens,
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
import type { UserRow } from '../../modules/users/users.types';
import {
  activateOrganization,
  deleteOrganization,
  findOrganizationBySlug,
  findStalePendingConflicts,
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
  /** Creates a pending workspace with its owner, departments and leave types, and mails a verification link. */
  signup(input: SignupInput, context?: { ip?: string | null }): Promise<{ workspace: string }>;
  /**
   * Spends a verification token: activates the workspace and signs its owner in. The password
   * chosen at sign-up is required too, so whoever reads the mail cannot open a workspace that a
   * stranger signed up with their address.
   */
  verify(token: string, password: string, userAgent?: string): Promise<AuthResult>;
  /**
   * Mails a fresh link to a pending workspace's owner, at most SIGNUP_VERIFY_MAILS_MAX links in
   * all. Silent for everyone else.
   */
  resend(workspace: string, email: string): Promise<void>;
}

export interface SignupDeps {
  env: Pick<Env, 'SIGNUP_VERIFY_MAILS_MAX'>;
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
    'This verification link is invalid or has expired, or the password does not match',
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
  const { env, db, platform, clock, logger, auth, passwordTokens } = deps;

  /** The active user a usable verification token belongs to, or null. Reads only. */
  async function verifiableOwner(orgId: string, tokenHash: string): Promise<UserRow | null> {
    const scoped = db.forOrg(orgId);
    const found = await findPasswordToken(scoped, tokenHash);
    if (!usable(found, clock.now())) return null;
    const owner = await findUserById(scoped, found.userId);
    return owner?.isActive ? owner : null;
  }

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
      // A pending workspace whose links have all expired can never be verified; it no longer holds
      // its name or its owner's address. The clean-up job would remove it within a week anyway.
      await platform.withTransaction(async (tx) => {
        const stale = await findStalePendingConflicts(
          tx,
          input.email,
          input.workspace,
          clock.now(),
        );
        if (stale.length > 0) {
          await tx.query(
            `delete from organizations where id = any($1::uuid[]) and status = 'pending_verification'`,
            [stale],
          );
          logger.info({ orgIds: stale }, 'Removed stale pending workspaces for a new sign-up');
        }
      });
      if (await hasPendingWorkspaceOwnedBy(platform, input.email)) {
        // Someone else may have used this address, so the copy never points at the mailed link.
        throw new AppError(
          409,
          'SIGNUP_PENDING',
          "A sign-up with this email is already waiting to be verified. If that wasn't you, use a different email or try again later.",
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
          for (const { name, ...leaveType } of TEMPLATES[input.template].leaveTypes) {
            await insertLeaveType(tx, { name, ...leaveType });
          }
          for (const [position, name] of TEMPLATES[input.template].helpdeskCategories.entries()) {
            await insertTicketCategory(tx, { name, position, at: clock.now() });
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

    async verify(token, password, userAgent) {
      const parsed = parseOrgToken(token);
      const tokenHash = sha256Hex(token);

      // 1. Check read-only, so a bad link or a wrong password changes nothing and spends nothing.
      // Like login, every path costs one password verification, and a dead link and a wrong
      // password give the same answer, so neither the timing nor the reply tells them apart.
      const owner = parsed ? await verifiableOwner(parsed.orgId, tokenHash) : null;
      const passwordMatches = owner
        ? await verifyPassword(owner.passwordHash, password)
        : await verifyAgainstDummy(password);
      if (!parsed || !owner || !passwordMatches) throw invalidToken();
      const scoped = db.forOrg(parsed.orgId);

      // 2. Activate. Already active is fine: a crash after this step must not strand the owner.
      await activateOrganization(platform, parsed.orgId);

      // 3. Spend the token and sign in, together. A second click finds the token used.
      return scoped.withTransaction(async (tx) => {
        // Lock order: user row, then token rows.
        await lockUser(tx, owner.id, 'update');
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
        // A lifetime cap per workspace, the sign-up mail included, so resends cannot drain the
        // global mail budget. Past it the answer is still 202.
        const issued = await countTokens(tx, owner.id, 'verify_email');
        if (issued >= env.SIGNUP_VERIFY_MAILS_MAX) return;
        // issue() marks the open verify_email tokens used first, so only the newest link works.
        await passwordTokens.issue(tx, org.id, owner, 'verify_email');
      });
    },
  };
}
