import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from './data-table';

interface Row {
  name: string;
  team: string;
}
const columns: ColumnDef<Row>[] = [
  { header: 'Name', accessorKey: 'name' },
  { header: 'Team', accessorKey: 'team' },
];

describe('DataTable', () => {
  it('renders a caption, column headers and one row per item', () => {
    render(
      <DataTable
        caption="People"
        columns={columns}
        data={[
          { name: 'Sam', team: 'IT' },
          { name: 'Ann', team: 'HR' },
        ]}
        empty="Nobody yet."
      />,
    );
    const table = screen.getByRole('table', { name: 'People' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Name', 'Team']);
    expect(headers[0]).toHaveAttribute('scope', 'col');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });

  it('shows the empty node instead of a table when there are no rows', () => {
    render(<DataTable caption="People" columns={columns} data={[]} empty="Nobody yet." />);
    expect(screen.getByText('Nobody yet.')).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it("pages through the server's pages", async () => {
    const onPage = vi.fn();
    render(
      <DataTable
        caption="People"
        columns={columns}
        data={[{ name: 'Sam', team: 'IT' }]}
        empty="Nobody yet."
        page={{ page: 1, pageSize: 1, total: 3, onPage }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});
