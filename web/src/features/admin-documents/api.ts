import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { folderChildren } from '@/features/documents/FolderTree';
import type { DocumentFolder, LibraryDocument } from '@/features/documents/api';

/** What a library change moves: folders and their counts, lists, the document, storage. */
function invalidateLibrary(queryClient: QueryClient, documentId?: string): Promise<unknown> {
  const keys = [
    ['folders'],
    ['documents'],
    ...(documentId ? [['document', documentId]] : []),
    ['admin', 'dashboard'],
  ];
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** Every folder as a select option, in tree order, labelled with its path: "Policies / HR". */
export function folderOptions(folders: DocumentFolder[]): { id: string; label: string }[] {
  const byParent = folderChildren(folders);
  const out: { id: string; label: string }[] = [];
  const walk = (parent: string | null, prefix: string) => {
    for (const f of byParent.get(parent) ?? []) {
      const label = `${prefix}${f.name}`;
      out.push({ id: f.id, label });
      walk(f.id, `${label} / `);
    }
  };
  walk(null, '');
  return out;
}

export interface NewFolder {
  name: string;
  parentId?: string;
  departmentId?: string;
}

export function useFolderMutations() {
  const queryClient = useQueryClient();
  const after = () => invalidateLibrary(queryClient);
  const create = useMutation({
    mutationFn: async (body: NewFolder) =>
      unwrap(await api.POST('/api/v1/admin/documents/folders', { body })),
    onSuccess: after,
  });
  const update = useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id: string;
      body: { name?: string; departmentId?: string | null };
    }) =>
      unwrap(
        await api.PATCH('/api/v1/admin/documents/folders/{id}', {
          params: { path: { id } },
          body,
        }),
      ),
    onSuccess: after,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(
        await api.DELETE('/api/v1/admin/documents/folders/{id}', { params: { path: { id } } }),
      );
    },
    onSuccess: after,
  });
  return { create, update, remove };
}

export interface NewDocument {
  file: File;
  title: string;
  description: string;
  folderId: string;
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, title, description, folderId }: NewDocument) => {
      const form = new FormData();
      form.append('file', file, file.name);
      form.append('title', title);
      if (description) form.append('description', description);
      if (folderId) form.append('folderId', folderId);
      return unwrap(
        await api.POST('/api/v1/admin/documents', {
          body: form as unknown as { file: string; title: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      ) as LibraryDocument;
    },
    onSuccess: () => invalidateLibrary(queryClient),
  });
}

export function useDocumentMutations(id: string) {
  const queryClient = useQueryClient();
  const path = { params: { path: { id } } };
  const settle = (doc?: LibraryDocument) => {
    if (doc) queryClient.setQueryData(['document', id], doc);
    return invalidateLibrary(queryClient, id);
  };
  const update = useMutation({
    mutationFn: async (body: { title?: string; description?: string; folderId?: string | null }) =>
      unwrap(await api.PATCH('/api/v1/admin/documents/{id}', { ...path, body })) as LibraryDocument,
    onSuccess: settle,
  });
  const addVersion = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return unwrap(
        await api.POST('/api/v1/admin/documents/{id}/versions', {
          ...path,
          body: form as unknown as { file: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      ) as LibraryDocument;
    },
    onSuccess: settle,
  });
  const remove = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/documents/{id}', path));
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['document', id] });
      return invalidateLibrary(queryClient);
    },
  });
  return { update, addVersion, remove };
}
