import { zodResolver } from '@hookform/resolvers/zod';
import { FileText, Upload } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FileUpload, fileSize } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { DocumentFolder } from '@/features/documents/api';
import { folderOptions, useUploadDocument } from './api';

export const DOCUMENT_TYPES =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

const schema = z.object({
  title: z.string().trim().min(1, 'Add a title.').max(200, 'Use at most 200 characters.'),
  description: z.string().max(2000, 'Use at most 2,000 characters.'),
  folderId: z.string(),
});
type Values = z.infer<typeof schema>;

/** "Night rota.final.pdf" → "Night rota.final". */
const titleFrom = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

/** Uploads one document into a folder; a refused upload keeps everything filled in. */
export function UploadDialog({
  folders,
  folderId,
}: {
  folders: DocumentFolder[];
  folderId: string;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [missingFile, setMissingFile] = useState(false);
  const upload = useUploadDocument();
  const initial: Values = { title: '', description: '', folderId };
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: initial });
  const errors = form.formState.errors;

  const submit = form.handleSubmit((values) => {
    if (upload.isPending) return;
    if (!file) {
      setMissingFile(true);
      return;
    }
    upload.mutate(
      { file, ...values },
      {
        onSuccess: () => {
          setOpen(false);
        },
      },
    );
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        form.reset(initial);
        setFile(null);
        setMissingFile(false);
        upload.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Upload aria-hidden="true" />
          Upload a document
        </Button>
      </DialogTrigger>
      <DialogContent title="Upload a document">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            if (!file) setMissingFile(true);
            void submit(event);
          }}
        >
          <FormError error={upload.error} />
          <FileUpload
            accept={DOCUMENT_TYPES}
            label="Choose a file"
            hint="PDF, Word, Excel, PowerPoint or an image, up to 20 MB."
            disabled={upload.isPending}
            onFile={(chosen) => {
              setFile(chosen);
              setMissingFile(false);
              upload.reset();
              if (!form.getValues('title').trim()) {
                form.setValue('title', titleFrom(chosen.name), { shouldValidate: true });
              }
            }}
          />
          {file ? (
            <p className="flex items-center gap-2 text-sm">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
              <span className="break-all">
                {file.name}, <span className="tabular">{fileSize(file.size)}</span>
              </span>
            </p>
          ) : missingFile ? (
            <p role="alert" className="text-sm text-danger">
              Choose a file to upload.
            </p>
          ) : null}
          <Field id="upload-title" label="Title" error={errors.title?.message}>
            <Input
              id="upload-title"
              {...invalidProps('upload-title', errors.title)}
              {...form.register('title')}
            />
          </Field>
          <Field id="upload-description" label="Description" error={errors.description?.message}>
            <Textarea
              id="upload-description"
              rows={3}
              {...invalidProps('upload-description', errors.description)}
              {...form.register('description')}
            />
          </Field>
          <Field id="upload-folder" label="Folder">
            <Select id="upload-folder" {...form.register('folderId')}>
              <option value="">Top level</option>
              {folderOptions(folders).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" className="self-start" disabled={upload.isPending}>
            {upload.isPending ? 'Uploading…' : 'Upload document'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
