import { zodResolver } from '@hookform/resolvers/zod';
import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorState } from '@/components/error-state';
import { FileUpload } from '@/components/file-upload';
import { FormError } from '@/components/form-error';
import { NotFoundHere } from '@/components/not-found-here';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field, Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useDepartments } from '@/features/departments/api';
import { Markdown } from '@/features/posts/Markdown';
import { PostStatus, isScheduled } from './PostStatus';
import {
  useAdminPost,
  useCreatePost,
  usePostMutations,
  type AdminPost,
  type UpdatePostRequest,
} from './api';

const schema = z.object({
  kind: z.enum(['news', 'announcement']),
  title: z.string().trim().min(1, 'Add a title.').max(200, 'Use at most 200 characters.'),
  summary: z.string().trim().max(500, 'Use at most 500 characters.'),
  bodyMd: z.string().max(50_000, 'Use at most 50,000 characters.'),
  departmentId: z.string(),
  isPinned: z.boolean(),
  requiresAck: z.boolean(),
});
type Values = z.infer<typeof schema>;

const NEW_POST: Values = {
  kind: 'news',
  title: '',
  summary: '',
  bodyMd: '',
  departmentId: '',
  isPinned: false,
  requiresAck: false,
};

const valuesOf = (post: AdminPost): Values => ({
  kind: post.kind,
  title: post.title,
  summary: post.summary,
  bodyMd: post.bodyMd,
  departmentId: post.department?.id ?? '',
  isPinned: post.isPinned,
  requiresAck: post.requiresAck,
});

/** Pinning and acknowledgements belong to announcements; news never carries them. */
const forKind = (values: Values): Values =>
  values.kind === 'news' ? { ...values, isPinned: false, requiresAck: false } : values;

function changes(before: Values, after: Values): UpdatePostRequest {
  const body: UpdatePostRequest = {};
  if (after.title !== before.title) body.title = after.title;
  if (after.summary !== before.summary) body.summary = after.summary;
  if (after.bodyMd !== before.bodyMd) body.bodyMd = after.bodyMd;
  if (after.departmentId !== before.departmentId) body.departmentId = after.departmentId || null;
  if (after.isPinned !== before.isPinned) body.isPinned = after.isPinned;
  if (after.requiresAck !== before.requiresAck) body.requiresAck = after.requiresAck;
  return body;
}

export function PostEditorPage() {
  const { postId } = useParams();
  return postId ? <EditExisting id={postId} /> : <PostEditor post={null} />;
}

function EditExisting({ id }: { id: string }) {
  const { slug } = useWorkspace();
  const post = useAdminPost(id);
  if (post.isError) {
    return isApiError(post.error) && post.error.status === 404 ? (
      <NotFoundHere
        message="We couldn't find that post."
        back={`/w/${slug}/admin/posts`}
        backLabel="Back to Posts"
      />
    ) : (
      <ErrorState error={post.error} onRetry={() => post.refetch()} />
    );
  }
  if (!post.data) return <LoadingRows label="Loading the post" />;
  return <PostEditor post={post.data} />;
}

function PostEditor({ post }: { post: AdminPost | null }) {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const departments = useDepartments();
  const create = useCreatePost();
  const mutations = usePostMutations(post?.id ?? '');
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: post ? valuesOf(post) : NEW_POST,
  });
  const errors = form.formState.errors;
  const kind = useWatch({ control: form.control, name: 'kind' });
  const body = useWatch({ control: form.control, name: 'bodyMd' });
  const dirty = form.formState.isDirty;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  // Leaving after a save or a delete waits for the reset form to render, so the blocker has
  // already seen it clean and does not ask.
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  useEffect(() => {
    if (leaveTo && !dirty) void navigate(leaveTo);
  }, [leaveTo, dirty, navigate]);

  useEffect(() => {
    if (kind === 'news') {
      form.setValue('isPinned', false, { shouldDirty: true });
      form.setValue('requiresAck', false, { shouldDirty: true });
    }
  }, [kind, form]);

  const leave = (to: string) => {
    form.reset(form.getValues());
    setLeaveTo(to);
  };

  const save = form.handleSubmit((raw) => {
    const values = forKind(raw);
    if (!post) {
      if (create.isPending) return;
      create.mutate(
        {
          kind: values.kind,
          title: values.title,
          summary: values.summary,
          bodyMd: values.bodyMd,
          departmentId: values.departmentId || null,
          isPinned: values.isPinned,
          requiresAck: values.requiresAck,
        },
        {
          onSuccess: (created) => {
            form.reset(valuesOf(created));
            toast('Draft saved.');
            leave(`/w/${slug}/admin/posts/${created.id}`);
          },
        },
      );
      return;
    }
    if (mutations.update.isPending) return;
    const patch = changes(valuesOf(post), values);
    if (Object.keys(patch).length === 0) {
      form.reset(valuesOf(post));
      toast('No changes to save.');
      return;
    }
    mutations.update.mutate(patch, {
      onSuccess: (saved) => {
        form.reset(valuesOf(saved));
        toast('Changes saved.');
      },
    });
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          to={`/w/${slug}/admin/posts`}
          className="self-start text-sm font-semibold text-primary underline"
        >
          Back to Posts
        </Link>
        <h1 className="text-3xl">{post ? 'Edit post' : 'New post'}</h1>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <form
          aria-label="Post"
          noValidate
          className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-panel"
          onSubmit={(event) => void save(event)}
        >
          <FormError error={create.error ?? mutations.update.error} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="post-kind"
              label="Kind"
              hint={
                post
                  ? 'The kind is set when the post is created.'
                  : 'Announcements can be pinned and ask people to acknowledge them.'
              }
            >
              <Select id="post-kind" disabled={post !== null} {...form.register('kind')}>
                <option value="news">News</option>
                <option value="announcement">Announcement</option>
              </Select>
            </Field>
            <Field id="post-audience" label="Audience">
              <Select id="post-audience" {...form.register('departmentId')}>
                <option value="">Everyone</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="post-title" label="Title" error={errors.title?.message}>
            <Input
              id="post-title"
              {...invalidProps('post-title', errors.title)}
              {...form.register('title')}
            />
          </Field>
          <Field
            id="post-summary"
            label="Summary"
            hint="One or two sentences for the feed."
            error={errors.summary?.message}
          >
            <Textarea
              id="post-summary"
              rows={2}
              {...invalidProps('post-summary', errors.summary)}
              {...form.register('summary')}
            />
          </Field>
          <Tabs defaultValue="write" className="flex flex-col gap-3">
            <TabsList aria-label="Body view">
              <TabsTrigger value="write">Write</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="write">
              <Field
                id="post-body"
                label="Body"
                hint="Markdown: **bold**, _italic_, - lists and [links](https://example.org)."
                error={errors.bodyMd?.message}
              >
                <Textarea
                  id="post-body"
                  rows={14}
                  className="font-mono text-sm"
                  {...invalidProps('post-body', errors.bodyMd)}
                  {...form.register('bodyMd')}
                />
              </Field>
            </TabsContent>
            <TabsContent
              value="preview"
              className="min-h-40 rounded-control border border-line p-4"
            >
              {body.trim() ? (
                <Markdown source={body} />
              ) : (
                <p className="text-ink-muted">Nothing to preview yet.</p>
              )}
            </TabsContent>
          </Tabs>
          {kind === 'announcement' ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 font-semibold">Announcement options</legend>
              <div className="flex items-center gap-2">
                <Checkbox id="post-pinned" {...form.register('isPinned')} />
                <Label htmlFor="post-pinned">Pin to the top of the feed</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="post-ack" {...form.register('requiresAck')} />
                <Label htmlFor="post-ack">Requires acknowledgement</Label>
              </div>
            </fieldset>
          ) : null}
          <Button
            type="submit"
            className="self-start"
            disabled={create.isPending || mutations.update.isPending}
          >
            {post ? 'Save changes' : 'Save draft'}
          </Button>
        </form>
        {post ? (
          <div className="flex flex-col gap-6">
            <Publishing post={post} dirty={dirty} mutations={mutations} onLeave={leave} />
            <Cover post={post} mutations={mutations} />
          </div>
        ) : null}
      </div>
      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
      >
        <DialogContent
          title="Discard your changes?"
          description="Your edits to this post haven't been saved."
        >
          <div className="flex flex-wrap gap-3">
            <Button
              variant="danger"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.proceed();
              }}
            >
              Discard changes
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.reset();
              }}
            >
              Keep editing
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Mutations = ReturnType<typeof usePostMutations>;

function Publishing({
  post,
  dirty,
  mutations,
  onLeave,
}: {
  post: AdminPost;
  dirty: boolean;
  mutations: Mutations;
  onLeave: (to: string) => void;
}) {
  const { slug } = useWorkspace();
  const { publish, unpublish, archive, remove } = mutations;
  const [when, setWhen] = useState('');
  const [whenError, setWhenError] = useState<string | null>(null);
  const [lastError, setLastError] = useState<unknown>(null);
  const busy = publish.isPending || unpublish.isPending || archive.isPending;
  const scheduled = isScheduled(post);
  const run = (action: () => Promise<unknown>) => {
    if (busy) return;
    setLastError(null);
    action().catch(setLastError);
  };

  return (
    <section
      aria-labelledby="publishing-heading"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="publishing-heading" className="text-xl">
        Publishing
      </h2>
      <div className="flex flex-col items-start gap-2">
        <PostStatus post={post} />
        {scheduled && post.publishedAt ? (
          <p>Scheduled for {format(new Date(post.publishedAt), 'EEE d MMM, HH:mm')}</p>
        ) : post.status === 'published' && post.publishedAt ? (
          <p className="text-ink-muted">
            Live since {format(new Date(post.publishedAt), 'd MMM yyyy, HH:mm')}
          </p>
        ) : null}
      </div>
      <FormError error={lastError} />
      {dirty ? (
        <p className="text-sm text-ink-muted">Save your changes before publishing.</p>
      ) : null}
      {post.status === 'draft' ? (
        <>
          <Button
            className="self-start"
            disabled={dirty || busy}
            onClick={() => {
              run(() => publish.mutateAsync(undefined));
            }}
          >
            Publish now
          </Button>
          <form
            aria-label="Schedule"
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const at = when ? new Date(when) : null;
              if (!at || Number.isNaN(at.getTime())) {
                setWhenError('Choose a date and time.');
                return;
              }
              if (at.getTime() <= Date.now()) {
                setWhenError('Choose a time in the future.');
                return;
              }
              setWhenError(null);
              run(() => publish.mutateAsync(at.toISOString()));
            }}
          >
            <Field id="post-when" label="Publish at" error={whenError ?? undefined}>
              <Input
                id="post-when"
                type="datetime-local"
                value={when}
                {...invalidProps('post-when', whenError ?? undefined)}
                onChange={(event) => {
                  setWhen(event.target.value);
                }}
              />
            </Field>
            <Button
              type="submit"
              variant="secondary"
              className="self-start"
              disabled={dirty || busy}
            >
              Schedule
            </Button>
          </form>
        </>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              run(() => unpublish.mutateAsync());
            }}
          >
            Unpublish
          </Button>
          {post.status === 'published' ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                run(() => archive.mutateAsync());
              }}
            >
              Archive
            </Button>
          ) : null}
        </div>
      )}
      {post.requiresAck && post.status !== 'draft' ? (
        <Link
          to={`/w/${slug}/admin/posts/${post.id}/reads`}
          className="text-sm font-semibold text-primary underline"
        >
          See who has read it
        </Link>
      ) : null}
      <ConfirmDialog
        trigger={
          <Button variant="ghost" className="self-start text-danger">
            Delete post
          </Button>
        }
        title={`Delete "${post.title}"?`}
        description="It disappears from the feed and can't be restored."
        confirmLabel="Delete post"
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync();
          toast('Post deleted.');
          onLeave(`/w/${slug}/admin/posts`);
        }}
      />
    </section>
  );
}

function Cover({ post, mutations }: { post: AdminPost; mutations: Mutations }) {
  const { uploadCover, removeCover } = mutations;
  const error = uploadCover.error ?? removeCover.error;
  return (
    <section
      aria-labelledby="cover-heading"
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
    >
      <h2 id="cover-heading" className="text-xl">
        Cover image
      </h2>
      <FormError
        error={error}
        {...(isApiError(error) && error.detail ? { message: error.detail } : {})}
      />
      {post.coverUrl ? (
        <>
          <img
            src={post.coverUrl}
            alt="Cover image"
            className="aspect-video w-full rounded-control object-cover"
          />
          <Button
            variant="secondary"
            className="self-start"
            disabled={removeCover.isPending}
            onClick={() => {
              uploadCover.reset();
              removeCover.mutate();
            }}
          >
            Remove cover
          </Button>
        </>
      ) : null}
      <FileUpload
        accept="image/png,image/jpeg,image/webp"
        label={post.coverUrl ? 'Replace the cover image' : 'Upload a cover image'}
        hint="PNG, JPEG or WebP, at most 2 MB."
        disabled={uploadCover.isPending}
        onFile={(file) => {
          removeCover.reset();
          uploadCover.mutate(file);
        }}
      />
    </section>
  );
}
