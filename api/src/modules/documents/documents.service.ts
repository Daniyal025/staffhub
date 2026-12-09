import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import type { Page } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import type { FileStorage } from '../../lib/storage';
import { DOWNLOAD_URL_TTL_SECONDS } from '../files/storage-quota';
import {
  documentVisible,
  presentDocument,
  presentDocumentListItem,
  presentFolder,
  scopeOf,
  type DocumentListItem,
  type DocumentView,
  type DocumentViewer,
  type FolderView,
} from './documents.presenter';
import * as repo from './documents.repository';
import type { DocumentsQuery, DownloadQuery } from './documents.schemas';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

export const documentNotFound = (): AppError =>
  new AppError(404, 'NOT_FOUND', 'Document not found');

/** The document library for every signed-in person. */
export function createDocumentsService({ db, clock, storage }: Deps) {
  const deps = { storage, clock };

  return {
    async listFolders(viewer: DocumentViewer): Promise<{ items: FolderView[] }> {
      const rows = await repo.listFolders(db.forOrg(viewer.orgId), scopeOf(viewer));
      return { items: rows.map(presentFolder) };
    },

    async list(viewer: DocumentViewer, query: DocumentsQuery): Promise<Page<DocumentListItem>> {
      const { rows, total } = await repo.listDocuments(db.forOrg(viewer.orgId), scopeOf(viewer), {
        folderId: query.folderId,
        searching: query.q !== undefined,
        tsQuery: query.q ? toPrefixTsQuery(query.q) : null,
        page: query.page,
        pageSize: query.pageSize,
      });
      return {
        items: rows.map((row) => presentDocumentListItem(deps, row)),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    async get(viewer: DocumentViewer, id: string): Promise<DocumentView> {
      const q = db.forOrg(viewer.orgId);
      const row = await repo.findDocument(q, id);
      if (!row || !documentVisible(viewer, row)) throw documentNotFound();
      return presentDocument(deps, row, await repo.listVersions(q, id));
    },

    async download(
      viewer: DocumentViewer,
      id: string,
      query: DownloadQuery,
    ): Promise<{ url: string; fileName: string; expiresAt: string }> {
      const q = db.forOrg(viewer.orgId);
      const row = await repo.findDocument(q, id);
      if (!row || !documentVisible(viewer, row)) throw documentNotFound();
      const version = query.versionId
        ? await repo.findVersion(q, id, query.versionId)
        : row.current;
      if (!version) throw new AppError(404, 'NOT_FOUND', 'Version not found');
      const now = clock.now();
      return {
        url: storage.signedUrl(version.storageKey, {
          ttlSeconds: DOWNLOAD_URL_TTL_SECONDS,
          now,
          downloadName: version.fileName,
        }),
        fileName: version.fileName,
        expiresAt: new Date(now.getTime() + DOWNLOAD_URL_TTL_SECONDS * 1000).toISOString(),
      };
    },
  };
}

export type DocumentsService = ReturnType<typeof createDocumentsService>;
