import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/api/errors';
import { ErrorState } from './error-state';

it('an error state says what happened and Try again retries', async () => {
  const onRetry = vi.fn();
  render(<ErrorState error={new ApiError({ status: 0, code: 'NETWORK' })} onRetry={onRetry} />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    "Can't reach StaffHub. Check your connection and try again.",
  );
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});
