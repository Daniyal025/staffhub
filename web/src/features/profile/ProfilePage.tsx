import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { messageFor } from '@/api/messages';
import { useSession, useUser, useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { FileUpload } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useProfile } from '@/features/directory/api';
import { useAvatar, useUpdateContact } from './api';
import { ChangePasswordForm } from './ChangePasswordForm';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { productName } from '@/lib/product';

const schema = z.object({
  phone: z
    .string()
    .trim()
    .max(30, 'Use at most 30 characters.')
    .regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, +, - and brackets only.'),
  extension: z.string().trim().max(10, 'Use at most 10 digits.').regex(/^\d*$/, 'Use digits only.'),
  location: z.string().trim().max(80, 'Use at most 80 characters.'),
});
type Values = z.infer<typeof schema>;
const orNull = (value: string) => (value ? value : null);

const PHOTO_TYPES = 'image/png,image/jpeg,image/webp';

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function Photo() {
  const user = useUser();
  const { upload, remove } = useAvatar();
  const busy = upload.isPending || remove.isPending;
  return (
    <section
      aria-labelledby="profile-photo"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="profile-photo" className="text-lg">
        Photo
      </h2>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={user.fullName} src={user.avatarUrl} size="lg" />
        {user.avatarUrl ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              remove.mutate();
            }}
          >
            Remove photo
          </Button>
        ) : null}
      </div>
      <FormError error={upload.error ?? remove.error} />
      {upload.isPending ? (
        <p role="status" className="text-sm text-ink-muted">
          Uploading your photo…
        </p>
      ) : null}
      <FileUpload
        accept={PHOTO_TYPES}
        label="Choose a photo"
        hint="A PNG, JPEG or WebP image of at most 2 MB."
        disabled={busy}
        onFile={(file) => {
          upload.mutate(file);
        }}
      />
    </section>
  );
}

function ContactForm({
  userId,
  initial,
}: {
  userId: string;
  initial: { phone: string | null; extension: string | null; location: string | null };
}) {
  const update = useUpdateContact(userId);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      phone: initial.phone ?? '',
      extension: initial.extension ?? '',
      location: initial.location ?? '',
    },
  });
  const errors = form.formState.errors;
  const { isDirty } = form.formState;
  useEffect(() => {
    if (isDirty) update.reset();
    // Typing again clears the "saved" note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty]);

  return (
    <form
      aria-labelledby="profile-contact"
      noValidate
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          update.mutate(
            {
              phone: orNull(values.phone),
              extension: orNull(values.extension),
              location: orNull(values.location),
            },
            {
              onSuccess: (saved) => {
                form.reset({
                  phone: saved.phone ?? '',
                  extension: saved.extension ?? '',
                  location: saved.location ?? '',
                });
              },
            },
          );
        })(event)
      }
    >
      <h2 id="profile-contact" className="text-lg">
        Contact details
      </h2>
      <p className="text-sm text-ink-muted">Everyone in your workspace can see these.</p>
      <FormError error={update.error} />
      {update.isSuccess ? (
        <p role="status" className="text-success">
          Contact details saved.
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="profile-phone" label="Phone" error={errors.phone?.message}>
          <Input
            id="profile-phone"
            type="tel"
            autoComplete="tel"
            {...invalidProps('profile-phone', errors.phone)}
            {...form.register('phone')}
          />
        </Field>
        <Field id="profile-extension" label="Extension" error={errors.extension?.message}>
          <Input
            id="profile-extension"
            inputMode="numeric"
            {...invalidProps('profile-extension', errors.extension)}
            {...form.register('extension')}
          />
        </Field>
      </div>
      <Field id="profile-location" label="Location" error={errors.location?.message}>
        <Input
          id="profile-location"
          placeholder="Building, floor or desk"
          {...invalidProps('profile-location', errors.location)}
          {...form.register('location')}
        />
      </Field>
      <Button type="submit" className="self-start" disabled={update.isPending}>
        Save contact details
      </Button>
    </form>
  );
}

/** The signed-in person's own profile and account settings. */
export function MyProfilePage() {
  const user = useUser();
  const { slug } = useWorkspace();
  const session = useSession();
  const profile = useProfile(user.id);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">Your profile</h1>
        <p className="text-ink-muted">
          Your name, job title and department are set by your admins.{' '}
          <Link to={`/w/${slug}/directory/${user.id}`} className="text-primary underline">
            See how others see you
          </Link>
          .
        </p>
      </div>
      {profile.isError ? (
        <ErrorState error={profile.error} onRetry={() => profile.refetch()} />
      ) : !profile.data ? (
        <LoadingRows label="Loading your profile" />
      ) : (
        <>
          <section
            aria-labelledby="profile-about"
            className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
          >
            <h2 id="profile-about" className="text-lg">
              About you
            </h2>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Name">{profile.data.fullName}</Detail>
              <Detail label="Job title">{profile.data.jobTitle}</Detail>
              <Detail label="Department">{profile.data.departmentName ?? 'None'}</Detail>
              <Detail label="Email">{profile.data.email}</Detail>
            </dl>
          </section>
          <ContactForm key={profile.data.id} userId={user.id} initial={profile.data} />
        </>
      )}
      <Photo />
      <ChangePasswordForm />
      <section
        aria-labelledby="profile-sessions"
        className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
      >
        <h2 id="profile-sessions" className="text-lg">
          Signed-in devices
        </h2>
        <p className="text-sm text-ink-muted">
          Lost a phone or used a shared computer? Sign out of {productName} on every device, this
          one included.
        </p>
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => {
            session.signOutEverywhere().catch((error: unknown) => {
              toast(messageFor(error), 'danger');
            });
          }}
        >
          Sign out everywhere
        </Button>
      </section>
      <section
        aria-labelledby="profile-delete"
        className="flex flex-col gap-3 rounded-panel border border-danger/30 bg-surface p-panel"
      >
        <h2 id="profile-delete" className="text-lg">
          Delete your account
        </h2>
        <p className="text-sm text-ink-muted">
          Removes your personal details for good. A workspace owner transfers ownership first.
        </p>
        <DeleteAccountDialog />
      </section>
    </div>
  );
}
