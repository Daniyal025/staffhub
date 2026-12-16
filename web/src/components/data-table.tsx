import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { Pagination } from './pagination';

export interface TablePage {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

/**
 * Renders a header or cell definition by calling it. TanStack's flexRender mounts a function as a
 * component, so columns rebuilt on each render would remount every cell and close any dialog
 * open inside one.
 */
function render<C>(definition: ((context: C) => ReactNode) | ReactNode, context: C): ReactNode {
  return typeof definition === 'function' ? definition(context) : definition;
}

/**
 * An admin list: a real table with a caption and column headers, paged by the server. With no
 * rows it shows the empty node instead.
 */
export function DataTable<T>({
  columns,
  data,
  caption,
  empty,
  page,
}: {
  // ColumnDef's value type varies per column; TanStack's own examples type it this way.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  data: T[];
  caption: string;
  empty: ReactNode;
  page?: TablePage;
}) {
  // TanStack Table returns fresh functions each render, which is how this component uses them.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
  });
  if (data.length === 0) return <>{empty}</>;
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto rounded-panel border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-line text-ink-muted">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className="px-4 py-3 font-semibold">
                    {header.isPlaceholder
                      ? null
                      : render(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="border-b border-line last:border-0">
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3 align-middle">
                    {render(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page ? <Pagination {...page} /> : null}
    </div>
  );
}
