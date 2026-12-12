import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/api/errors';
import { Button } from './ui/button';
import { ConfirmDialog } from './confirm-dialog';

function setup(onConfirm: () => Promise<unknown>) {
  render(
    <ConfirmDialog
      trigger={<Button>Delete folder</Button>}
      title="Delete the Finance folder?"
      description="This can't be undone."
      confirmLabel="Delete folder"
      tone="danger"
      onConfirm={onConfirm}
    />,
  );
}

describe('ConfirmDialog', () => {
  it('names the thing, confirms once and closes on success', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    setup(onConfirm);
    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete the Finance folder?' });
    expect(dialog).toHaveTextContent("This can't be undone.");
    const confirm = screen.getAllByRole('button', { name: 'Delete folder' }).at(-1)!;
    await userEvent.dblClick(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open and shows the API message when onConfirm fails', async () => {
    setup(() =>
      Promise.reject(
        new ApiError({
          status: 409,
          code: 'FOLDER_NOT_EMPTY',
          detail: 'Move or delete its documents first.',
        }),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete folder' }).at(-1)!);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(dialog).toBeVisible();
  });

  it('disables confirm while pending', async () => {
    setup(() => new Promise(() => undefined));
    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }));
    await screen.findByRole('dialog');
    const confirm = screen.getAllByRole('button', { name: 'Delete folder' }).at(-1)!;
    await userEvent.click(confirm);
    expect(confirm).toBeDisabled();
  });
});
