import { format } from 'date-fns';
import { FileText, FolderPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { fileSize } from '@/components/file-upload';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { useAdminDashboard } from '@/features/admin-dashboard/api';
import { useDocuments, useFolders } from '@/features/documents/api';
import { FolderTree } from '@/features/documents/FolderTree';
import { useFolderMutations } from './api';
import { FolderDialog } from './FolderDialog';
import { UploadDialog } from './UploadDialog';

const PAGE_SIZE = 20;

function StorageUse() {
  const dashboard = useAdminDashboard();
  const storage = dashboard.data?.storage;
  if (!storage) return null;
  const share = storage.quotaBytes > 0 ? Math.min(1, storage.usedBytes / storage.quotaBytes) : 0;
  return (
    <div className="flex min-w-48 flex-col gap-1.5">
      <span className="text-sm">{`${fileSize(storage.usedBytes)} of ${fileSize(storage.quotaBytes)} used`}</span>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-ink/10">
        <div
          className={share >= 0.9 ? 'h-full bg-danger' : 'h-full bg-primary'}
          style={{ width: `${String(Math.round(share * 100))}%` }}
        />
      </div>
    </div>
  );
}

/** The library as admins run it: folders, uploads and storage. */
export function DocumentsAdminPage() {
  const { slug } = useWorkspace();
  const base = `/w/${slug}/admin/documents`;
  const [params, setParams] = useSearchParams();
  const folderParam = params.get('folder');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const folders = useFolders();
  const { remove } = useFolderMutations();
  const [removed, setRemoved] = useState<string | null>(null);

  const folder =
    folderParam && folderParam !== removed
      ? (folders.data?.find((f) => f.id === folderParam) ?? null)
      : null;
  const documents = useDocuments(
    { page, pageSize: PAGE_SIZE, ...(folder ? { folderId: folder.id } : {}) },
    folderParam === null || Boolean(folders.data),
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">Documents</h1>
        <StorageUse />
      </div>
      <div className="flex flex-wrap gap-2">
        {folders.data ? <UploadDialog folders={folders.data} folderId={folder?.id ?? ''} /> : null}
        <FolderDialog
          key={folder?.id ?? 'top'}
          parent={folder}
          trigger={
            <Button variant="secondary">
              <FolderPlus aria-hidden="true" />
              New folder
            </Button>
          }
        />
      </div>
      <div className="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <aside>
          {folders.isError ? (
            <ErrorState error={folders.error} onRetry={() => folders.refetch()} />
          ) : !folders.data ? (
            <LoadingRows rows={3} label="Loading folders" />
          ) : (
            <FolderTree folders={folders.data} current={folder?.id ?? null} base={base} />
          )}
        </aside>
        <section aria-labelledby="library-heading" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 id="library-heading" className="text-lg">
                {folder?.name ?? 'Top level'}
              </h2>
              {folder ? (
                <span className="text-sm text-ink-muted">
                  {folder.department ? `Only ${folder.department.name} and admins` : 'Everyone'}
                </span>
              ) : null}
            </div>
            {folder ? (
              <div className="flex flex-wrap gap-2">
                <FolderDialog
                  key={`${folder.id}-${folder.name}-${folder.department?.id ?? ''}`}
                  folder={folder}
                  trigger={
                    <Button variant="secondary" size="sm">
                      Edit folder
                    </Button>
                  }
                />
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="sm">
                      Delete folder
                    </Button>
                  }
                  title={`Delete the folder "${folder.name}"?`}
                  description="Only an empty folder can be deleted. Move or delete what is inside first."
                  confirmLabel="Delete folder"
                  tone="danger"
                  onConfirm={async () => {
                    await remove.mutateAsync(folder.id);
                    setRemoved(folder.id);
                    setParams({}, { replace: true });
                  }}
                />
              </div>
            ) : null}
          </div>
          {documents.isError ? (
            <ErrorState error={documents.error} onRetry={() => documents.refetch()} />
          ) : !documents.data ? (
            <LoadingRows label="Loading documents" />
          ) : documents.data.items.length === 0 ? (
            <EmptyState
              title={folder ? 'This folder is empty.' : 'Nothing at the top level yet.'}
            />
          ) : (
            <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
              {documents.data.items.map((doc) => (
                <li key={doc.id} className="flex items-start gap-3 px-4 py-3">
                  <FileText aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link
                      to={`/w/${slug}/documents/${doc.id}`}
                      className="font-semibold text-primary underline"
                    >
                      {doc.title}
                    </Link>
                    <span className="text-xs text-ink-muted">
                      <span className="break-all">{doc.current.fileName}</span>,{' '}
                      <span className="tabular">{fileSize(doc.current.sizeBytes)}</span>, updated{' '}
                      {format(new Date(doc.updatedAt), 'd MMM yyyy')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {documents.data ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={documents.data.total}
              onPage={(next) => {
                setParams((current) => {
                  const s = new URLSearchParams(current);
                  if (next > 1) s.set('page', String(next));
                  else s.delete('page');
                  return s;
                });
              }}
            />
          ) : null}
        </section>
      </div>
    </>
  );
}
