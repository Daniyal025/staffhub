import { format } from 'date-fns';
import { Paperclip } from 'lucide-react';
import { ErrorState } from '@/components/error-state';
import { FileUpload, fileSize } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { LoadingRows } from '@/components/ui/skeleton';
import { browser } from '@/lib/browser';
import { safeUrl } from '@/lib/safe-url';
import { useTicketAttachments, useUploadAttachment } from './api';

export const ATTACHMENT_TYPES =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

/** A ticket's files: each downloads by a short-lived link; an open ticket takes more. */
export function Attachments({ ticketId, canUpload }: { ticketId: string; canUpload: boolean }) {
  const attachments = useTicketAttachments(ticketId);
  const upload = useUploadAttachment(ticketId);

  return (
    <section
      aria-labelledby="ticket-attachments"
      className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="ticket-attachments" className="text-lg">
        Attachments
      </h2>
      {attachments.isError ? (
        <ErrorState error={attachments.error} onRetry={() => void attachments.refetch()} />
      ) : !attachments.data ? (
        <LoadingRows rows={1} label="Loading attachments" />
      ) : attachments.data.length === 0 ? (
        <p className="text-sm text-ink-muted">No files yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {attachments.data.map((a) => (
            <li key={a.id} className="flex items-start gap-2">
              <Paperclip aria-hidden="true" className="mt-1 size-4 shrink-0 text-ink-muted" />
              <div className="flex min-w-0 flex-col">
                <a
                  href={a.downloadUrl}
                  className="truncate font-semibold text-primary underline"
                  download={a.fileName}
                  onClick={(event) => {
                    // Each link is signed for 5 minutes: a plain click asks for a fresh one.
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
                      return;
                    }
                    event.preventDefault();
                    void attachments.refetch().then((fresh) => {
                      const link = fresh.data?.find((x) => x.id === a.id)?.downloadUrl;
                      const url = link ? safeUrl(link) : '';
                      if (url) browser.open(url);
                    });
                  }}
                >
                  {a.fileName}
                </a>
                <span className="text-xs text-ink-muted">
                  <span className="tabular">{fileSize(a.sizeBytes)}</span>
                  {a.uploadedBy ? `, ${a.uploadedBy.fullName}` : ''},{' '}
                  {format(new Date(a.createdAt), 'd MMM')}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canUpload ? (
        <>
          <FormError error={upload.error} />
          {upload.isPending ? (
            <p role="status" className="text-sm text-ink-muted">
              Uploading {upload.variables.name}…
            </p>
          ) : null}
          <FileUpload
            accept={ATTACHMENT_TYPES}
            disabled={upload.isPending}
            hint="PDF, Office documents or images, one at a time."
            onFile={(file) => {
              upload.mutate(file);
            }}
          />
        </>
      ) : null}
    </section>
  );
}
