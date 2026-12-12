import { Folder, FolderOpen } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import type { DocumentFolder } from './api';

const countLabel = (n: number) => `${n} ${n === 1 ? 'document' : 'documents'}`;

/** Children by parent id; a folder whose parent is missing (not visible) shows at the top. */
export function folderChildren(folders: DocumentFolder[]): Map<string | null, DocumentFolder[]> {
  const ids = new Set(folders.map((f) => f.id));
  const byParent = new Map<string | null, DocumentFolder[]>();
  for (const f of folders) {
    const parent = f.parentId && ids.has(f.parentId) ? f.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), f]);
  }
  return byParent;
}

function Branch({
  parent,
  byParent,
  current,
  base,
}: {
  parent: string | null;
  byParent: Map<string | null, DocumentFolder[]>;
  current: string | null;
  base: string;
}) {
  const children = byParent.get(parent);
  if (!children?.length) return null;
  return (
    <ul className={cn('flex flex-col gap-0.5', parent && 'ml-4 border-l border-line pl-2')}>
      {children.map((f) => {
        const active = f.id === current;
        const Icon = active ? FolderOpen : Folder;
        return (
          <li key={f.id}>
            <Link
              to={`${base}?folder=${f.id}`}
              aria-current={active ? 'page' : undefined}
              aria-label={`${f.name}, ${countLabel(f.documentCount)}`}
              className={cn(
                'flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-ink/5',
                active && 'bg-primary-soft font-semibold text-primary',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="tabular text-xs text-ink-muted">{f.documentCount}</span>
            </Link>
            <Branch parent={f.id} byParent={byParent} current={current} base={base} />
          </li>
        );
      })}
    </ul>
  );
}

export function FolderTree({
  folders,
  current,
  base,
}: {
  folders: DocumentFolder[];
  current: string | null;
  base: string;
}) {
  return (
    <nav aria-label="Folders" className="flex flex-col gap-1">
      <Link
        to={base}
        aria-current={current === null ? 'page' : undefined}
        className={cn(
          'rounded-control px-2 py-1.5 text-sm hover:bg-ink/5',
          current === null && 'bg-primary-soft font-semibold text-primary',
        )}
      >
        Top level
      </Link>
      <Branch parent={null} byParent={folderChildren(folders)} current={current} base={base} />
    </nav>
  );
}
