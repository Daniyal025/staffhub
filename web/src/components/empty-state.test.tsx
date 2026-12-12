import { render, screen } from '@testing-library/react';
import { EmptyState } from './empty-state';

it('an empty state shows its title and its next action', () => {
  render(
    <EmptyState title="No tickets yet." action={<button type="button">Raise ticket</button>} />,
  );
  expect(screen.getByText('No tickets yet.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Raise ticket' })).toBeVisible();
});
