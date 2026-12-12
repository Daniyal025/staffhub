import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';
import { browser } from '@/lib/browser';
import { safeUrl } from '@/lib/safe-url';

type UserSummary = components['schemas']['UserSummary'];
export type DocumentFolder = components['schemas']['DocumentFolder'];
/** The generator types a nullable person as `UserSummary & (Record<string, never> | null)`. */
export type DocumentVersion = Omit<components['schemas']['DocumentVersion'], 'uploadedBy'> & {
  uploadedBy: UserSummary | null;
};
export type DocumentListItem = Omit<components['schemas']['DocumentListItem'], 'current'> & {
  current: DocumentVersion;
};
export type LibraryDocument = Omit<components['schemas']['Document'], 'current' | 'versions'> & {
  current: DocumentVersion;
  versions: DocumentVersion[];
};

export function useFolders() {
  return useQuery({
    queryKey: ['folders'],
    queryFn: async (): Promise<DocumentFolder[]> =>
      unwrap(await api.GET('/api/v1/documents/folders')).items,
  });
}

export interface DocumentListParams {
  page?: number;
  pageSize?: number;
  folderId?: string;
  q?: string;
}

export function useDocuments(params: DocumentListParams, enabled = true) {
  return useQuery({
    queryKey: ['documents', params],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.GET('/api/v1/documents', { params: { query: params } })),
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: ['document', id],
    queryFn: async (): Promise<LibraryDocument> =>
      unwrap(await api.GET('/api/v1/documents/{id}', { params: { path: { id } } })),
  });
}

/** Thrown when the API hands back a link that is not safe to follow. */
export class UnsafeLinkError extends Error {}

/** Asks for a short-lived download link (an older version with versionId) and goes to it. */
export function useDownload(id: string) {
  return useMutation({
    mutationFn: async (versionId?: string) => {
      const link = unwrap(
        await api.GET('/api/v1/documents/{id}/download', {
          params: { path: { id }, query: versionId ? { versionId } : {} },
        }),
      );
      const url = safeUrl(link.url);
      if (!url) throw new UnsafeLinkError('The download link was not safe to open.');
      browser.open(url);
      return link;
    },
  });
}
