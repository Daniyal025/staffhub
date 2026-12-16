import { FileUpload } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { initials } from '@/components/ui/avatar';
import { useWorkspace } from '@/app/session';
import { useLogoMutations } from './api';

export function LogoSection() {
  const organization = useWorkspace();
  const { upload, remove } = useLogoMutations();
  const busy = upload.isPending || remove.isPending;
  return (
    <section
      aria-labelledby="settings-logo"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <div className="flex flex-col gap-1">
        <h2 id="settings-logo" className="text-lg">
          Logo
        </h2>
        <p className="text-sm text-ink-muted">
          Shown beside the workspace name for everyone. Without one, the initials are shown.
        </p>
      </div>
      <FormError error={upload.error ?? remove.error} />
      <div className="flex flex-wrap items-center gap-4">
        {organization.logoUrl ? (
          <img
            src={organization.logoUrl}
            alt="Current logo"
            className="size-16 rounded-control border border-line object-contain"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-16 items-center justify-center rounded-control bg-primary-soft text-xl font-semibold text-primary"
          >
            {initials(organization.name)}
          </span>
        )}
        {organization.logoUrl ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              remove.mutate();
            }}
          >
            Remove logo
          </Button>
        ) : null}
      </div>
      <FileUpload
        accept="image/png,image/jpeg,image/webp"
        label="Upload a logo"
        hint="PNG, JPEG or WebP, up to 2 MB. A square image looks best."
        disabled={busy}
        onFile={(file) => {
          upload.mutate(file);
        }}
      />
    </section>
  );
}
