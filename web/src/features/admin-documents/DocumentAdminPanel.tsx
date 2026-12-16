import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FileUpload } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFolders, type LibraryDocument } from '@/features/documents/api';
import { folderOptions, useDocumentMutations } from './api';
import { DOCUMENT_TYPES } from './UploadDialog';

const schema = z.object({
  title: z.string().trim().min(1, 'Add a title.').max(200, 'Use at most 200 characters.'),
  description: z.string().max(2000, 'Use at most 2,000 characters.'),
  folderId: z.string(),
});
type Values = z.infer<typeof schema>;

const valuesOf = (doc: LibraryDocument): Values => ({
  title: doc.title,
  description: doc.description,
  folderId: doc.folder?.id ?? '',
});

/** An admin's controls on a document: details, a new version, delete. */
export function DocumentAdminPanel({ doc }: { doc: LibraryDocument }) {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const folders = useFolders();
  const { update, addVersion, remove } = useDocumentMutations(doc.id);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    values: valuesOf(doc),
  });
  const errors = form.formState.errors;

  const submit = form.handleSubmit((values) => {
    if (update.isPending) return;
    const before = valuesOf(doc);
    const body: { title?: string; description?: string; folderId?: string | null } = {};
    if (values.title !== before.title) body.title = values.title;
    if (values.description !== before.description) body.description = values.description;
    if (values.folderId !== before.folderId) body.folderId = values.folderId || null;
    if (Object.keys(body).length === 0) {
      toast('No changes to save.');
      return;
    }
    update.mutate(body, {
      onSuccess: () => {
        toast('Changes saved.');
      },
    });
  });

  return (
    <section
      aria-labelledby="document-admin"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="document-admin" className="text-lg">
        Manage this document
      </h2>
      <form noValidate className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <FormError error={update.error} />
        <Field id="document-title" label="Title" error={errors.title?.message}>
          <Input
            id="document-title"
            {...invalidProps('document-title', errors.title)}
            {...form.register('title')}
          />
        </Field>
        <Field id="document-description" label="Description" error={errors.description?.message}>
          <Textarea
            id="document-description"
            rows={3}
            {...invalidProps('document-description', errors.description)}
            {...form.register('description')}
          />
        </Field>
        <Field
          id="document-folder"
          label="Folder"
          hint="Moving it gives it the new folder's audience."
        >
          <Select id="document-folder" {...form.register('folderId')}>
            <option value="">Top level</option>
            {folderOptions(folders.data ?? []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
            {doc.folder && !folders.data ? (
              <option value={doc.folder.id}>{doc.folder.name}</option>
            ) : null}
          </Select>
        </Field>
        <Button type="submit" className="self-start" disabled={update.isPending}>
          Save changes
        </Button>
      </form>
      <div className="flex flex-col gap-2">
        <FormError error={addVersion.error} />
        <FileUpload
          accept={DOCUMENT_TYPES}
          label="Upload a new version"
          hint="It becomes the current version; earlier ones stay downloadable."
          disabled={addVersion.isPending}
          onFile={(file) => {
            addVersion.mutate(file, {
              onSuccess: () => {
                toast('New version uploaded.');
              },
            });
          }}
        />
      </div>
      <ConfirmDialog
        trigger={
          <Button variant="secondary" className="self-start">
            Delete document
          </Button>
        }
        title={`Delete "${doc.title}"?`}
        description="Every version is deleted. This cannot be undone."
        confirmLabel="Delete document"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync();
          toast(`${doc.title} deleted.`);
          void navigate(
            doc.folder ? `/w/${slug}/documents?folder=${doc.folder.id}` : `/w/${slug}/documents`,
            { replace: true },
          );
        }}
      />
    </section>
  );
}
