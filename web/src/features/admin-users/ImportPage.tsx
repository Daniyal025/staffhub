import { createColumnHelper } from '@tanstack/react-table';
import { CircleAlert, CircleCheck, Download } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isApiError } from '@/api/errors';
import { useWorkspace } from '@/app/session';
import { DataTable } from '@/components/data-table';
import { FormError } from '@/components/form-error';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { useDepartments } from '@/features/departments/api';
import { decodeCsv, parseCsv, toCsv } from '@/lib/csv';
import { useImportUsers, type AdminUser } from './api';
import { IMPORT_HEADERS, MAX_IMPORT_ROWS, toImportRows, type ImportRow } from './import-rows';

const people = (n: number) => `${String(n)} ${n === 1 ? 'person' : 'people'}`;

/** One preview line: what the file said, and either "Ready" or each problem. */
interface PreviewRow extends ImportRow {
  name: string;
  email: string;
}

const column = createColumnHelper<PreviewRow>();
const columns = [
  column.accessor('line', {
    header: 'Line',
    cell: (info) => <span className="tabular">{info.getValue()}</span>,
  }),
  column.accessor('name', { header: 'Name' }),
  column.accessor('email', { header: 'Email' }),
  column.display({
    id: 'status',
    header: 'Status',
    cell: (info) => {
      const { problems } = info.row.original;
      if (problems.length === 0) {
        return (
          <span className="inline-flex items-center gap-1.5 font-semibold text-success">
            <CircleCheck aria-hidden="true" className="size-4" />
            Ready
          </span>
        );
      }
      return (
        <ul className="flex flex-col gap-1">
          {problems.map((problem) => (
            <li key={problem} className="flex items-start gap-1.5 text-danger">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span className="text-ink">{problem}</span>
            </li>
          ))}
        </ul>
      );
    },
  }),
];

function downloadTemplate() {
  const href = URL.createObjectURL(new Blob([toCsv([IMPORT_HEADERS])], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = 'staffhub-import-template.csv';
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(href);
  }
}

/** Problems the API found, by row index: "users.1.email" belongs to the second row. */
function rowProblems(error: unknown): Map<number, string[]> {
  const byRow = new Map<number, string[]>();
  if (!isApiError(error)) return byRow;
  for (const { path, message } of error.errors) {
    const match = /^users\.(\d+)\./.exec(path);
    if (!match) continue;
    const index = Number(match[1]);
    byRow.set(index, [...(byRow.get(index) ?? []), message]);
  }
  return byRow;
}

export function ImportPage() {
  const { slug } = useWorkspace();
  const departments = useDepartments();
  const importUsers = useImportUsers();
  const [table, setTable] = useState<string[][] | null>(null);
  const [invited, setInvited] = useState<AdminUser[] | null>(null);
  const sending = useRef(false);

  const parsed = useMemo(() => {
    if (!table || !departments.data) return null;
    const { rows, errors } = toImportRows(table, departments.data);
    const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
    const cell = (line: number, name: string) => {
      const at = header.indexOf(name);
      return at < 0 ? '' : (table[line - 1]?.[at] ?? '').trim();
    };
    const server = rowProblems(importUsers.error);
    const preview: PreviewRow[] = rows.map((row, index) => ({
      ...row,
      problems: [...row.problems, ...(server.get(index) ?? [])],
      name: cell(row.line, 'name'),
      email: cell(row.line, 'email'),
    }));
    return { rows: preview, errors, serverMarked: server.size > 0 };
  }, [table, departments.data, importUsers.error]);

  const ready = parsed?.rows.filter((row) => row.input).length ?? 0;
  const blocked =
    !parsed || parsed.rows.length === 0 || parsed.rows.some((r) => r.problems.length > 0);

  if (invited) {
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <h1 className="text-3xl">Import people</h1>
        <section
          aria-labelledby="invited-heading"
          className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-panel"
        >
          <h2 id="invited-heading" className="text-xl">
            Invited {people(invited.length)}
          </h2>
          <p className="text-ink-muted">Each of them has an email with a link to set a password.</p>
          <ul className="flex flex-col gap-2">
            {invited.map((person) => (
              <li key={person.id} className="flex flex-wrap gap-x-2">
                <Link
                  to={`/w/${slug}/admin/users/${person.id}`}
                  className="font-semibold text-primary underline"
                >
                  {person.fullName}
                </Link>
                <span className="text-ink-muted">{person.email}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <Link to={`/w/${slug}/admin/users`} className={buttonVariants()}>
              Back to Users
            </Link>
            <Button
              variant="secondary"
              onClick={() => {
                setInvited(null);
                setTable(null);
                importUsers.reset();
              }}
            >
              Import another file
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          to={`/w/${slug}/admin/users`}
          className="self-start text-sm font-semibold text-primary underline"
        >
          Back to Users
        </Link>
        <h1 className="text-3xl">Import people</h1>
        <p className="max-w-prose text-ink-muted">
          Invite up to {MAX_IMPORT_ROWS} people from a CSV file with Name and Email columns. Job
          title, Department, Role and Hired on are optional; the users export has the same columns.
          Everyone is invited, or no one is.
        </p>
      </div>
      <div className="flex max-w-xl flex-col gap-4 rounded-panel border border-line bg-surface p-panel">
        <Field id="import-file" label="CSV file" hint="A .csv file saved from a spreadsheet.">
          <Input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            aria-describedby="import-file-hint"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              void file.arrayBuffer().then((bytes) => {
                importUsers.reset();
                setTable(parseCsv(decodeCsv(bytes)));
                input.value = '';
              });
            }}
          />
        </Field>
        <Button variant="secondary" className="self-start" onClick={downloadTemplate}>
          <Download aria-hidden="true" />
          Download a template
        </Button>
      </div>
      {parsed?.errors.map((error) => (
        <p key={error} role="alert" className="flex items-start gap-2 text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="text-ink">{error}</span>
        </p>
      ))}
      {parsed && parsed.rows.length > 0 ? (
        <>
          <FormError
            error={importUsers.error}
            {...(parsed.serverMarked && {
              message: 'No one was invited. Fix the marked rows and try again.',
            })}
          />
          <DataTable
            caption="People in the file"
            columns={columns}
            data={parsed.rows}
            empty={null}
          />
          {blocked && !parsed.serverMarked ? (
            <p className="text-ink-muted">Fix the rows marked in the file and choose it again.</p>
          ) : null}
          <Button
            className="self-start"
            disabled={blocked || importUsers.isPending}
            onClick={() => {
              if (sending.current || blocked) return;
              sending.current = true;
              const users = parsed.rows.flatMap((row) => (row.input ? [row.input] : []));
              importUsers.mutate(users, {
                onSuccess: setInvited,
                onSettled: () => {
                  sending.current = false;
                },
              });
            }}
          >
            Invite {people(ready)}
          </Button>
        </>
      ) : null}
    </div>
  );
}
