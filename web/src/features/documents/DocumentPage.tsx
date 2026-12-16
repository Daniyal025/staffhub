import { format } from 'date-fns';
import { Check, Download } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import { useUser, useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { fileSize } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/skeleton';
import { DocumentAdminPanel } from '@/features/admin-documents/DocumentAdminPanel';
import { useDocument, useDownload } from './api';

export function DocumentPage() {
  const { documentId = '' } = useParams();
  const { slug } = useWorkspace();
  const user = useUser();
  const doc = useDocument(documentId);
  const download = useDownload(documentId);
  const back = `/w/${slug}/documents`;

  if (doc.isError) {
    return isApiError(doc.error) && doc.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that document."
        back={back}
        backLabel="Back to Documents"
      />
    ) : (
      <ErrorState error={doc.error} onRetry={() => doc.refetch()} />
    );
  }
  if (!doc.data) return <LoadingRows label="Loading the document" />;
  const d = doc.data;
  const folderLink = d.folder ? `${back}?folder=${d.folder.id}` : back;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link to={folderLink} className="self-start text-sm font-semibold text-primary underline">
        Back to {d.folder?.name ?? 'Documents'}
      </Link>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl break-words">{d.title}</h1>
        {d.description ? <p className="whitespace-pre-wrap">{d.description}</p> : null}
        <p className="text-sm text-ink-muted">
          {d.department ? `For ${d.department.name}` : 'For everyone'}, updated{' '}
          {format(new Date(d.updatedAt), 'd MMMM yyyy')}
        </p>
      </div>
      <FormError error={download.error} />
      <Button
        className="self-start"
        disabled={download.isPending}
        onClick={() => {
          download.mutate(undefined);
        }}
      >
        <Download aria-hidden="true" />
        Download
      </Button>
      <section aria-labelledby="document-versions" className="flex flex-col gap-3">
        <h2 id="document-versions" className="text-lg">
          Versions
        </h2>
        <ul
          aria-label="Versions"
          className="divide-y divide-line rounded-panel border border-line bg-surface"
        >
          {d.versions.map((v) => {
            const current = v.id === d.current.id;
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Version {v.versionNo}</span>
                    {current ? <StatusChip tone="success" icon={Check} label="Current" /> : null}
                  </div>
                  <span className="text-sm break-all">{v.fileName}</span>
                  <span className="text-xs text-ink-muted">
                    <span className="tabular">{fileSize(v.sizeBytes)}</span>,{' '}
                    {v.uploadedBy ? `${v.uploadedBy.fullName}, ` : ''}
                    {format(new Date(v.createdAt), 'd MMM yyyy')}
                  </span>
                </div>
                {current ? null : (
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Download version ${v.versionNo}`}
                    disabled={download.isPending}
                    onClick={() => {
                      download.mutate(v.id);
                    }}
                  >
                    <Download aria-hidden="true" />
                    Download
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {user.role === 'employee' ? null : <DocumentAdminPanel doc={d} />}
    </div>
  );
}
