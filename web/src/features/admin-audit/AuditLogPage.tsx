import { format } from 'date-fns';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { LoadingRows } from '@/components/ui/skeleton';
import { useManagerOptions } from '@/features/admin-users/api';
import { AUDIT_PAGE_SIZE, useAuditLog, type AuditLogParams } from './api';
import {
  changedFields,
  describeAudit,
  fieldLabel,
  showValue,
  type AuditLogEntry,
} from './describe-audit';

const FILTERS = ['entityType', 'actorId', 'from', 'to'] as const;

/** The entity types the API records, by the name an admin knows them by. */
const ENTITY_TYPES: [string, string][] = [
  ['user', 'People'],
  ['department', 'Departments'],
  ['department_link', 'Quick links'],
  ['post', 'Posts'],
  ['document', 'Documents'],
  ['document_folder', 'Folders'],
  ['leave_request', 'Leave requests'],
  ['leave_type', 'Leave types'],
  ['leave_entitlement', 'Entitlements'],
  ['public_holiday', 'Public holidays'],
  ['ticket', 'Tickets'],
  ['ticket_category', 'Helpdesk categories'],
  ['organization', 'Workspace'],
];

function Entry({ entry }: { entry: AuditLogEntry }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const fields = changedFields(entry.changes);
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1">{describeAudit(entry)}</p>
        <span className="text-sm text-ink-muted">
          <time dateTime={entry.at}>{format(new Date(entry.at), 'd MMM yyyy, HH:mm')}</time>
          {entry.ip ? (
            <>
              {', from '}
              <span className="tabular">{entry.ip}</span>
            </>
          ) : null}
        </span>
      </div>
      {fields.length > 0 ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => {
              setOpen(!open);
            }}
          >
            {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
            Show changes
          </Button>
          <div id={id} hidden={!open} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Changes</caption>
              <thead className="text-ink-muted">
                <tr>
                  <th scope="col" className="py-1 pr-4 font-semibold">
                    Field
                  </th>
                  <th scope="col" className="py-1 pr-4 font-semibold">
                    Before
                  </th>
                  <th scope="col" className="py-1 font-semibold">
                    After
                  </th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => (
                  <tr key={f.field} className="border-t border-line align-top">
                    <td className="py-1 pr-4">{fieldLabel(f.field)}</td>
                    <td className="py-1 pr-4 break-all">{showValue(f.before)}</td>
                    <td className="py-1 break-all">{showValue(f.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </li>
  );
}

/** Who changed what in the workspace, newest first. */
export function AuditLogPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const people = useManagerOptions();
  const value = (key: (typeof FILTERS)[number]) => params.get(key) ?? '';
  const filters: Omit<AuditLogParams, 'page' | 'pageSize'> = {};
  for (const key of FILTERS) {
    const v = params.get(key);
    if (v) filters[key] = v;
  }
  const log = useAuditLog({ page, pageSize: AUDIT_PAGE_SIZE, ...filters });

  const update = (changes: Record<string, string>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, v] of Object.entries(changes)) {
          if (v) next.set(key, v);
          else next.delete(key);
        }
        if (!('page' in changes)) next.delete('page');
        return next;
      },
      { replace: true },
    );
  };
  const filtered = Object.keys(filters).length > 0;

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl">Audit log</h1>
        <p className="max-w-prose text-ink-muted">
          Every change an admin makes, and the system jobs that run, newest first.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-entity">Entity type</Label>
          <Select
            id="audit-entity"
            value={value('entityType')}
            onChange={(event) => {
              update({ entityType: event.target.value });
            }}
          >
            <option value="">Everything</option>
            {ENTITY_TYPES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-person">Person</Label>
          <Select
            id="audit-person"
            value={value('actorId')}
            onChange={(event) => {
              update({ actorId: event.target.value });
            }}
          >
            <option value="">Anyone</option>
            {people.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-from">From</Label>
          <Input
            id="audit-from"
            type="date"
            value={value('from')}
            onChange={(event) => {
              update({ from: event.target.value });
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-to">To</Label>
          <Input
            id="audit-to"
            type="date"
            value={value('to')}
            onChange={(event) => {
              update({ to: event.target.value });
            }}
          />
        </div>
      </div>
      {log.isError ? (
        <ErrorState error={log.error} onRetry={() => log.refetch()} />
      ) : !log.data ? (
        <LoadingRows label="Loading the audit log" />
      ) : log.data.items.length === 0 ? (
        <EmptyState
          title={filtered ? 'Nothing matches these filters.' : 'Nothing has been recorded yet.'}
          action={
            filtered ? (
              <Button
                variant="secondary"
                onClick={() => {
                  update(Object.fromEntries(FILTERS.map((key) => [key, ''])));
                }}
              >
                Clear the filters
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <ul
            aria-label="Audit entries"
            className="divide-y divide-line rounded-panel border border-line bg-surface"
          >
            {log.data.items.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ul>
          <Pagination
            page={log.data.page}
            pageSize={log.data.pageSize}
            total={log.data.total}
            onPage={(next) => {
              update({ page: String(next) });
            }}
          />
        </>
      )}
    </>
  );
}
