import { render, screen } from '@testing-library/react';
import { Check } from 'lucide-react';
import { StatusChip } from './status-chip';

describe('StatusChip', () => {
  it('a status chip names its status in text, not only colour', () => {
    render(<StatusChip tone="success" icon={Check} label="Approved" />);
    expect(screen.getByText('Approved')).toBeVisible();
  });

  it('its icon is hidden from screen readers so the label is read once', () => {
    const { container } = render(<StatusChip tone="danger" icon={Check} label="Rejected" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
