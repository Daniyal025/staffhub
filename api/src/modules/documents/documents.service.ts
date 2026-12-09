import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { Logger } from '../../lib/logger';
import type { FileStorage } from '../../lib/storage';
import {
  presentFolder,
  scopeOf,
  type DocumentViewer,
  type FolderView,
} from './documents.presenter';
import * as repo from './documents.repository';

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
  logger: Logger;
}

/** The document library for every signed-in person. */
export function createDocumentsService({ db }: Deps) {
  return {
    async listFolders(viewer: DocumentViewer): Promise<{ items: FolderView[] }> {
      const rows = await repo.listFolders(db.forOrg(viewer.orgId), scopeOf(viewer));
      return { items: rows.map(presentFolder) };
    },
  };
}

export type DocumentsService = ReturnType<typeof createDocumentsService>;
