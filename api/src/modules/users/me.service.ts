import { deleteForUser as deleteNotificationsForUser } from '../notifications/notifications.repository';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '../../db/db';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { detectImageType, type ImageType } from '../../lib/image-type';
import type { Logger } from '../../lib/logger';
import { hashPassword, verifyPassword } from '../../lib/password';
import { SANDBOX_MAX_UPLOAD_BYTES } from '../../lib/sandbox';
import type { FileStorage } from '../../lib/storage';
import type { DirectoryProfile, DirectoryService } from '../directory/directory.service';
import { revokeAllForUser } from '../auth/refresh-tokens.repository';
import { findOrganization } from '../organization/organization.repository';
import { invalidateAllOpenTokens } from '../password-tokens/password-tokens.repository';
import type { UpdateProfileBody } from './me.schemas';
import {
  anonymiseUser,
  findAvatarKey,
  findUserById,
  lockUser,
  setAvatarKey,
  updateContactFields,
  scrubUserAuditChanges,
} from './users.repository';

/** Who is acting on their own account, for the audit row. */
export interface Self {
  id: string;
  orgId: string;
  ip: string | null;
}

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
  directory: DirectoryService;
}

const AVATAR_URL_TTL_SECONDS = 86_400;
const CONTACT_FIELDS = ['phone', 'extension', 'location'] as const;
const IMAGE_TYPES: Record<ImageType, { extension: string; contentType: string }> = {
  png: { extension: 'png', contentType: 'image/png' },
  jpeg: { extension: 'jpg', contentType: 'image/jpeg' },
  webp: { extension: 'webp', contentType: 'image/webp' },
};

export function createMeService({ db, clock, storage, logger, directory }: Deps) {
  /** File cleanup must never fail a request that already committed; log and move on. */
  async function deleteQuietly(key: string): Promise<void> {
    try {
      await storage.delete(key);
    } catch (error) {
      logger.warn({ err: error, key }, 'Could not delete a stored avatar file');
    }
  }

  return {
    async updateProfile(self: Self, input: UpdateProfileBody): Promise<DirectoryProfile> {
      await db.forOrg(self.orgId).withTransaction(async (tx) => {
        await lockUser(tx, self.id, 'update');
        const before = await findUserById(tx, self.id);
        if (!before) throw new AppError(404, 'NOT_FOUND', 'Person not found');
        const after = {
          ...before,
          phone: input.phone === undefined ? before.phone : input.phone,
          extension: input.extension === undefined ? before.extension : input.extension,
          location: input.location === undefined ? before.location : input.location,
        };
        const changes = diffFields(before, after, [...CONTACT_FIELDS]);
        if (!changes) return;
        await updateContactFields(tx, self.id, after);
        await recordAudit(tx, {
          actorId: self.id,
          action: 'user.profile_updated',
          entityType: 'user',
          entityId: self.id,
          changes,
          ip: self.ip,
          at: clock.now(),
        });
      });
      return directory.getProfile(self.orgId, self.id);
    },

    /** Stores the new file first, swaps the key in one transaction, then drops the old file. */
    async setAvatar(self: Self, file: Buffer): Promise<{ avatarUrl: string }> {
      // Demo workspaces take smaller files; only a file over that limit needs the lookup.
      if (file.length > SANDBOX_MAX_UPLOAD_BYTES) {
        const org = await findOrganization(db.forOrg(self.orgId), self.orgId);
        if (org?.isSandbox) {
          throw new AppError(
            413,
            'FILE_TOO_LARGE',
            'In a demo workspace the image must be 1 MB or smaller',
          );
        }
      }
      const type = detectImageType(file);
      if (!type) {
        throw new AppError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'The avatar must be a PNG, JPEG or WebP image',
        );
      }
      const { extension, contentType } = IMAGE_TYPES[type];
      const key = `orgs/${self.orgId}/avatars/${self.id}/${randomUUID()}.${extension}`;
      await storage.put(key, file, contentType);

      let oldKey: string | null;
      try {
        oldKey = await db.forOrg(self.orgId).withTransaction(async (tx) => {
          await lockUser(tx, self.id, 'update');
          const previous = await findAvatarKey(tx, self.id);
          await setAvatarKey(tx, self.id, key);
          await recordAudit(tx, {
            actorId: self.id,
            action: 'user.avatar_updated',
            entityType: 'user',
            entityId: self.id,
            changes: { before: { avatarKey: previous }, after: { avatarKey: key } },
            ip: self.ip,
            at: clock.now(),
          });
          return previous;
        });
      } catch (error) {
        await deleteQuietly(key);
        throw error;
      }

      if (oldKey) await deleteQuietly(oldKey);
      return {
        avatarUrl: storage.signedUrl(key, {
          ttlSeconds: AVATAR_URL_TTL_SECONDS,
          now: clock.now(),
        }),
      };
    },

    /**
     * Deletes the caller's own account (spec §6.5): the row is anonymised to "Deleted user" and
     * deactivated, every session and open link is revoked, and the organisation's records keep
     * pointing at it. The owner must transfer ownership first. The avatar file goes after commit.
     */
    async deleteAccount(self: Self, password: string): Promise<void> {
      const scoped = db.forOrg(self.orgId);
      const ownerMustTransfer = (): AppError =>
        new AppError(
          409,
          'OWNER_MUST_TRANSFER',
          'Transfer ownership to another admin before deleting your account',
        );
      const user = await findUserById(scoped, self.id);
      if (!user) throw new AppError(404, 'NOT_FOUND', 'Person not found');
      if (user.role === 'owner') throw ownerMustTransfer();
      if (!(await verifyPassword(user.passwordHash, password))) {
        throw new AppError(400, 'PASSWORD_INCORRECT', 'Current password is incorrect');
      }
      const unusableHash = await hashPassword(randomBytes(32).toString('base64url'));
      const { avatarKey } = await scoped.withTransaction(async (tx) => {
        await lockUser(tx, self.id, 'update');
        // An ownership transfer may have landed since the check above.
        const current = await findUserById(tx, self.id);
        if (!current) throw new AppError(404, 'NOT_FOUND', 'Person not found');
        if (current.role === 'owner') throw ownerMustTransfer();
        const now = clock.now();
        const result = await anonymiseUser(tx, self.id, unusableHash, now);
        await scrubUserAuditChanges(tx, self.id);
        await deleteNotificationsForUser(tx, self.id);
        await revokeAllForUser(tx, self.id, 'account_deleted', now);
        await invalidateAllOpenTokens(tx, self.id, now);
        // No changes recorded: the audit row must not keep the personal data just removed.
        await recordAudit(tx, {
          actorId: self.id,
          action: 'user.deleted',
          entityType: 'user',
          entityId: self.id,
          ip: self.ip,
          at: now,
        });
        return result;
      });
      if (avatarKey) await deleteQuietly(avatarKey);
    },

    /** Clears the avatar. Having none already is fine. */
    async removeAvatar(self: Self): Promise<void> {
      const oldKey = await db.forOrg(self.orgId).withTransaction(async (tx) => {
        await lockUser(tx, self.id, 'update');
        const previous = await findAvatarKey(tx, self.id);
        if (!previous) return null;
        await setAvatarKey(tx, self.id, null);
        await recordAudit(tx, {
          actorId: self.id,
          action: 'user.avatar_removed',
          entityType: 'user',
          entityId: self.id,
          changes: { before: { avatarKey: previous }, after: { avatarKey: null } },
          ip: self.ip,
          at: clock.now(),
        });
        return previous;
      });
      if (oldKey) await deleteQuietly(oldKey);
    },
  };
}

export type MeService = ReturnType<typeof createMeService>;
