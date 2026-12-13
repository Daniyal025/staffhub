import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowDown, ArrowUp, CircleCheck, CircleMinus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { FormError } from '@/components/form-error';
import { StatusChip } from '@/components/status-chip';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { invalidProps } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { LoadingRows } from '@/components/ui/skeleton';
import { HelpdeskAdminNav } from './HelpdeskAdminNav';
import { useAdminCategories, useCategoryMutations, type TicketCategory } from './api';

const schema = z.object({
  name: z.string().trim().min(1, 'Add a name.').max(60, 'Use at most 60 characters.'),
});
type Values = z.infer<typeof schema>;

/** The categories people choose from when they raise a ticket, in the order they see them. */
export function CategoriesPage() {
  const categories = useAdminCategories();
  const { create, update, remove, swap } = useCategoryMutations();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: '' } });
  const errors = form.formState.errors;
  const busy = swap.isPending || update.isPending;

  const list = categories.data ?? [];
  return (
    <>
      <HelpdeskAdminNav />
      <h1 className="text-3xl">Categories</h1>
      <p className="max-w-prose text-ink-muted">
        People pick one of these when they raise a ticket. A deactivated category keeps its tickets
        but takes no new ones.
      </p>
      <form
        aria-label="Add a category"
        noValidate
        className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            if (create.isPending) return;
            create.mutate(values, {
              onSuccess: () => {
                form.reset();
              },
            });
          })(event)
        }
      >
        <FormError error={create.error} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <Field id="category-name" label="Name" error={errors.name?.message}>
            <Input
              id="category-name"
              {...invalidProps('category-name', errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={create.isPending}>
            Add category
          </Button>
        </div>
      </form>
      <FormError error={update.error ?? swap.error} />
      {categories.isError ? (
        <ErrorState error={categories.error} onRetry={() => categories.refetch()} />
      ) : !categories.data ? (
        <LoadingRows label="Loading categories" />
      ) : list.length === 0 ? (
        <EmptyState title="No categories yet. Add the first one above." />
      ) : (
        <ul
          aria-label="Categories in order"
          className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface"
        >
          {list.map((category, index) => {
            const above = list[index - 1];
            const below = list[index + 1];
            return (
              <li key={category.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <strong className="min-w-0 flex-1 font-semibold">{category.name}</strong>
                {category.isActive ? (
                  <StatusChip tone="success" icon={CircleCheck} label="Active" />
                ) : (
                  <StatusChip tone="neutral" icon={CircleMinus} label="Inactive" />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${category.name} up`}
                    disabled={!above || busy}
                    onClick={() => {
                      if (above) swap.mutate({ moved: category, neighbour: above, up: true });
                    }}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${category.name} down`}
                    disabled={!below || busy}
                    onClick={() => {
                      if (below) swap.mutate({ moved: category, neighbour: below, up: false });
                    }}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                  <RenameDialog category={category} />
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${category.isActive ? 'Deactivate' : 'Reactivate'} ${category.name}`}
                    disabled={busy}
                    onClick={() => {
                      update.mutate({ id: category.id, body: { isActive: !category.isActive } });
                    }}
                  >
                    {category.isActive ? 'Deactivate' : 'Reactivate'}
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="sm" aria-label={`Delete ${category.name}`}>
                        Delete
                      </Button>
                    }
                    title={`Delete ${category.name}?`}
                    description="Only a category with no tickets can be deleted."
                    confirmLabel="Delete category"
                    tone="danger"
                    onConfirm={() => remove.mutateAsync(category.id)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function RenameDialog({ category }: { category: TicketCategory }) {
  const [open, setOpen] = useState(false);
  const { update } = useCategoryMutations();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: category.name },
  });
  const errors = form.formState.errors;
  const id = `category-${category.id}`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        form.reset({ name: category.name });
        update.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" aria-label={`Rename ${category.name}`}>
          Rename
        </Button>
      </DialogTrigger>
      <DialogContent title={`Rename ${category.name}`}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (update.isPending) return;
              if (values.name === category.name) {
                setOpen(false);
                return;
              }
              update.mutate(
                { id: category.id, body: { name: values.name } },
                {
                  onSuccess: () => {
                    setOpen(false);
                  },
                },
              );
            })(event)
          }
        >
          <FormError error={update.error} />
          <Field id={`${id}-name`} label="Name" error={errors.name?.message}>
            <Input
              id={`${id}-name`}
              {...invalidProps(`${id}-name`, errors.name)}
              {...form.register('name')}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={update.isPending}>
            Save name
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
