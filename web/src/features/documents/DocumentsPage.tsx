import { format } from 'date-fns';
import { FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { fileSize } from '@/components/file-upload';
import { Pagination } from '@/components/pagination';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDocuments, useFolders, type DocumentListItem } from './api';
import { FolderTree } from './FolderTree';

const PAGE_SIZE = 20;

function DocumentRow({
  doc,
  slug,
  showFolder,
}: {
  doc: DocumentListItem;
  slug: string;
  showFolder: boolean;
}) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <FileText aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to={`/w/${slug}/documents/${doc.id}`}
          className="font-semibold text-primary underline"
        >
          {doc.title}
        </Link>
        {doc.description ? <span className="text-sm">{doc.description}</span> : null}
        <span className="text-xs text-ink-muted">
          {showFolder ? `${doc.folder?.name ?? 'Top level'}, ` : ''}
          <span className="break-all">{doc.current.fileName}</span>,{' '}
          <span className="tabular">{fileSize(doc.current.sizeBytes)}</span>, updated{' '}
          {format(new Date(doc.updatedAt), 'd MMM yyyy')}
        </span>
      </div>
    </li>
  );
}

export function DocumentsPage() {
  const { slug } = useWorkspace();
  const base = `/w/${slug}/documents`;
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const folderParam = params.get('folder');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const settled = useDebouncedValue(draft.trim(), 250);
  const folders = useFolders();

  useEffect(() => {
    if (settled === q) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (settled) next.set('q', settled);
        else next.delete('q');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
    // Only the settled search text should write to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  // A folder in the URL that you cannot see (or that is gone) falls back to the top level.
  const folder = folderParam ? (folders.data?.find((f) => f.id === folderParam) ?? null) : null;
  const waitingForFolders = folderParam !== null && !folders.data;
  const documents = useDocuments(
    {
      page,
      pageSize: PAGE_SIZE,
      ...(folder ? { folderId: folder.id } : {}),
      ...(q ? { q } : {}),
    },
    !waitingForFolders,
  );

  const empty = q
    ? `No documents match “${q}”.`
    : folder
      ? 'This folder is empty.'
      : folders.data?.length
        ? 'Nothing at the top level. Choose a folder to see its documents.'
        : 'No documents yet. Admins add them from the admin panel.';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">Documents</h1>
        <p className="text-ink-muted">Policies, forms and guides you can download.</p>
      </div>
      <div className="flex flex-col gap-1.5 sm:max-w-md">
        <Label htmlFor="documents-q">Search documents</Label>
        <Input
          id="documents-q"
          type="search"
          placeholder="Title or description"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      </div>
      <div className="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <aside>
          {folders.isError ? (
            <ErrorState error={folders.error} onRetry={() => void folders.refetch()} />
          ) : !folders.data ? (
            <LoadingRows rows={3} label="Loading folders" />
          ) : (
            <FolderTree folders={folders.data} current={folder?.id ?? null} base={base} />
          )}
        </aside>
        <section aria-labelledby="documents-heading" className="flex min-w-0 flex-col gap-4">
          <h2 id="documents-heading" className="text-lg">
            {q ? `Results for “${q}”` : (folder?.name ?? 'Top level')}
          </h2>
          {documents.isError ? (
            <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
          ) : !documents.data ? (
            <LoadingRows label="Loading documents" />
          ) : documents.data.items.length === 0 ? (
            <EmptyState title={empty} />
          ) : (
            <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
              {documents.data.items.map((doc) => (
                <DocumentRow key={doc.id} doc={doc} slug={slug} showFolder={Boolean(q)} />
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
    </div>
  );
}
