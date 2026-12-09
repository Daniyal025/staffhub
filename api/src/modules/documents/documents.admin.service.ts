import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { FileStorage } from '../../lib/storage';
import { pgErrorOf } from '../leave/leave.admin.service';
import { presentFolder, type FolderView } from './documents.presenter';
import * as repo from './documents.repository';
import type { CreateFolderBody, UpdateFolderBody } from './documents.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

export const folderNotFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Folder not found');

export const invalid = (path: string, message: string): AppError =>
  new AppError(422, 'VALIDATION_FAILED', 'The request is invalid', [{ path, message }]);

/** Runs a write, turning the folder name unique violation into its 409 code. */
async function guardUnique<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const { code, constraint } = pgErrorOf(error);
    if (code === '23505' && constraint === 'document_folders_name_key') {
      throw new AppError(409, 'FOLDER_EXISTS', 'A folder with this name is already here');
    }
    throw error;
  }
}

async function reloadFolder(tx: Queryable, id: string): Promise<FolderView> {
  const row = await repo.findFolder(tx, id);
  if (!row) throw folderNotFound();
  return presentFolder(row);
}

/** The document library for admins: folders, documents and versions. */
export function createDocumentsAdminService({ db, clock }: Deps) {
  return {
    async createFolder(actor: Actor, input: CreateFolderBody): Promise<FolderView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          let departmentId = input.departmentId ?? null;
          if (input.parentId) {
            if (input.departmentId) {
              throw invalid('departmentId', 'A subfolder takes its department from its parent');
            }
            // Locked so a department change of the parent cannot miss the new subfolder.
            const parent = await repo.lockFolder(tx, input.parentId);
            if (!parent) throw invalid('parentId', 'Must be a folder in this workspace');
            departmentId = parent.departmentId;
          } else if (departmentId && !(await repo.departmentExists(tx, departmentId))) {
            throw invalid('departmentId', 'Must be a department in this workspace');
          }
          const id = await repo.insertFolder(tx, {
            name: input.name,
            parentId: input.parentId ?? null,
            departmentId,
            at: clock.now(),
          });
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'document_folder.created',
            entityType: 'document_folder',
            entityId: id,
            changes: { name: input.name, parentId: input.parentId ?? null, departmentId },
            ip: actor.ip,
            at: clock.now(),
          });
          return reloadFolder(tx, id);
        }),
      );
    },

    async updateFolder(actor: Actor, id: string, input: UpdateFolderBody): Promise<FolderView> {
      return guardUnique(() =>
        db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const before = await repo.lockFolder(tx, id);
          if (!before) throw folderNotFound();
          const name = input.name ?? before.name;
          const departmentId =
            input.departmentId === undefined ? before.departmentId : input.departmentId;
          if (departmentId !== before.departmentId) {
            if (before.parentId) {
              throw invalid('departmentId', 'A subfolder takes its department from its parent');
            }
            if (departmentId && !(await repo.departmentExists(tx, departmentId))) {
              throw invalid('departmentId', 'Must be a department in this workspace');
            }
          }
          const changes: Record<string, { before: unknown; after: unknown }> = {};
          if (name !== before.name) {
            await repo.renameFolder(tx, id, name);
            changes.name = { before: before.name, after: name };
          }
          if (departmentId !== before.departmentId) {
            await repo.setSubtreeDepartment(tx, id, departmentId);
            changes.departmentId = { before: before.departmentId, after: departmentId };
          }
          if (Object.keys(changes).length > 0) {
            await recordAudit(tx, {
              actorId: actor.id,
              action: 'document_folder.updated',
              entityType: 'document_folder',
              entityId: id,
              changes: {
                before: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.before])),
                after: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.after])),
              },
              ip: actor.ip,
              at: clock.now(),
            });
          }
          return reloadFolder(tx, id);
        }),
      );
    },

    async removeFolder(actor: Actor, id: string): Promise<void> {
      const notEmpty = (): AppError =>
        new AppError(
          409,
          'FOLDER_NOT_EMPTY',
          'Move or delete the folders and documents inside it first',
        );
      try {
        await db.forOrg(actor.orgId).withTransaction(async (tx) => {
          const row = await repo.lockFolder(tx, id);
          if (!row) throw folderNotFound();
          if (!(await repo.folderIsEmpty(tx, id))) throw notEmpty();
          await repo.deleteFolder(tx, id);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'document_folder.deleted',
            entityType: 'document_folder',
            entityId: id,
            changes: { name: row.name },
            ip: actor.ip,
            at: clock.now(),
          });
        });
      } catch (error) {
        // Something added inside it after the check still refers to it.
        if (pgErrorOf(error).code === '23503') throw notEmpty();
        throw error;
      }
    },
  };
}

export type DocumentsAdminService = ReturnType<typeof createDocumentsAdminService>;
