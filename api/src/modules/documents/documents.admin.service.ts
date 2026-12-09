import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../../db/db';
import type { Actor } from '../../lib/actor';
import { diffFields, recordAudit } from '../../lib/audit';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { detectFileType, FILE_TYPES, safeFileName } from '../../lib/file-type';
import type { Logger } from '../../lib/logger';
import type { FileStorage } from '../../lib/storage';
import { checkUploadSize, reserveStorage } from '../files/storage-quota';
import { pgErrorOf } from '../leave/leave.admin.service';
import {
  presentDocument,
  presentFolder,
  type DocumentView,
  type FolderView,
} from './documents.presenter';
import * as repo from './documents.repository';
import type {
  CreateDocumentFields,
  CreateFolderBody,
  UpdateDocumentBody,
  UpdateFolderBody,
} from './documents.schemas';
import { documentNotFound } from './documents.service';

export interface UploadedFile {
  buffer: Buffer;
  originalname?: string;
}

const missingFile = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'The request is invalid', [
    { path: 'file', message: 'Send one file in the "file" form field' },
  ]);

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
export function createDocumentsAdminService({ db, clock, storage, logger }: Deps) {
  const deps = { storage, clock };

  async function deleteQuietly(key: string): Promise<void> {
    try {
      await storage.delete(key);
    } catch (error) {
      logger.warn({ err: error, key }, 'Could not delete a stored document file');
    }
  }

  async function reloadDocument(tx: Queryable, id: string): Promise<DocumentView> {
    const row = await repo.findDocument(tx, id);
    if (!row) throw documentNotFound();
    return presentDocument(deps, row, await repo.listVersions(tx, id));
  }

  /** Checks a file's size and type and stores it; the caller records it or deletes it. */
  async function storeFile(
    orgId: string,
    documentId: string,
    file: UploadedFile,
  ): Promise<{ key: string; fileName: string; mime: string; sizeBytes: number }> {
    await checkUploadSize(db.forOrg(orgId), orgId, file.buffer.length);
    const type = detectFileType(file.buffer);
    if (!type) {
      throw new AppError(
        415,
        'UNSUPPORTED_FILE_TYPE',
        'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file',
      );
    }
    const { extension, contentType } = FILE_TYPES[type];
    const key = `orgs/${orgId}/documents/${documentId}/${randomUUID()}.${extension}`;
    await storage.put(key, file.buffer, contentType);
    return {
      key,
      fileName: safeFileName(file.originalname, type),
      mime: contentType,
      sizeBytes: file.buffer.length,
    };
  }

  /** The department a document in this folder gets; 422 for a folder that is not there. */
  async function folderDepartment(tx: Queryable, folderId: string | null): Promise<string | null> {
    if (!folderId) return null;
    const folder = await repo.shareLockFolder(tx, folderId);
    if (!folder) throw invalid('folderId', 'Must be a folder in this workspace');
    return folder.departmentId;
  }

  return {
    async createDocument(
      actor: Actor,
      fields: CreateDocumentFields,
      file: UploadedFile | null,
    ): Promise<DocumentView> {
      const scoped = db.forOrg(actor.orgId);
      if (fields.folderId && !(await repo.findFolder(scoped, fields.folderId))) {
        throw invalid('folderId', 'Must be a folder in this workspace');
      }
      if (!file) throw missingFile();
      const documentId = randomUUID();
      const stored = await storeFile(actor.orgId, documentId, file);
      const now = clock.now();
      try {
        return await scoped.withTransaction(async (tx) => {
          const departmentId = await folderDepartment(tx, fields.folderId ?? null);
          await reserveStorage(tx, actor.orgId, stored.sizeBytes);
          await repo.insertDocument(tx, {
            id: documentId,
            folderId: fields.folderId ?? null,
            departmentId,
            title: fields.title,
            description: fields.description ?? '',
            createdBy: actor.id,
            at: now,
          });
          await repo.insertVersion(tx, {
            documentId,
            versionNo: 1,
            storageKey: stored.key,
            fileName: stored.fileName,
            mime: stored.mime,
            sizeBytes: stored.sizeBytes,
            uploadedBy: actor.id,
            at: now,
          });
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'document.created',
            entityType: 'document',
            entityId: documentId,
            changes: {
              title: fields.title,
              folderId: fields.folderId ?? null,
              fileName: stored.fileName,
            },
            ip: actor.ip,
            at: now,
          });
          return reloadDocument(tx, documentId);
        });
      } catch (error) {
        await deleteQuietly(stored.key);
        throw error;
      }
    },

    async addVersion(actor: Actor, id: string, file: UploadedFile | null): Promise<DocumentView> {
      const scoped = db.forOrg(actor.orgId);
      // An unknown document answers 404 whatever was sent.
      if (!(await repo.findDocument(scoped, id))) throw documentNotFound();
      if (!file) throw missingFile();
      const stored = await storeFile(actor.orgId, id, file);
      const now = clock.now();
      try {
        return await scoped.withTransaction(async (tx) => {
          if (!(await repo.lockDocument(tx, id))) throw documentNotFound();
          await reserveStorage(tx, actor.orgId, stored.sizeBytes);
          const versionNo = await repo.nextVersionNo(tx, id);
          await repo.insertVersion(tx, {
            documentId: id,
            versionNo,
            storageKey: stored.key,
            fileName: stored.fileName,
            mime: stored.mime,
            sizeBytes: stored.sizeBytes,
            uploadedBy: actor.id,
            at: now,
          });
          await repo.touchDocument(tx, id);
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'document.version_added',
            entityType: 'document',
            entityId: id,
            changes: { versionNo, fileName: stored.fileName },
            ip: actor.ip,
            at: now,
          });
          return reloadDocument(tx, id);
        });
      } catch (error) {
        await deleteQuietly(stored.key);
        throw error;
      }
    },

    async updateDocument(
      actor: Actor,
      id: string,
      input: UpdateDocumentBody,
    ): Promise<DocumentView> {
      return db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const before = await repo.lockDocument(tx, id);
        if (!before) throw documentNotFound();
        const after: repo.LockedDocument = {
          id,
          title: input.title ?? before.title,
          description: input.description ?? before.description,
          folderId: input.folderId === undefined ? before.folderId : input.folderId,
        };
        const changes = diffFields(before, after, ['title', 'description', 'folderId']);
        if (!changes) return reloadDocument(tx, id);
        const departmentId = await folderDepartment(tx, after.folderId);
        await repo.updateDocument(tx, id, { ...after, departmentId });
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'document.updated',
          entityType: 'document',
          entityId: id,
          changes,
          ip: actor.ip,
          at: clock.now(),
        });
        return reloadDocument(tx, id);
      });
    },

    async removeDocument(actor: Actor, id: string): Promise<void> {
      const keys = await db.forOrg(actor.orgId).withTransaction(async (tx) => {
        const row = await repo.lockDocument(tx, id);
        if (!row) throw documentNotFound();
        const removed = await repo.deleteDocument(tx, id);
        await recordAudit(tx, {
          actorId: actor.id,
          action: 'document.deleted',
          entityType: 'document',
          entityId: id,
          changes: { title: row.title },
          ip: actor.ip,
          at: clock.now(),
        });
        return removed;
      });
      // The rows are gone; a file that cannot be deleted now only wastes space.
      for (const key of keys) await deleteQuietly(key);
    },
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
