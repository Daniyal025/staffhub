import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { fieldClasses } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useSearch } from './api';
import { SearchResults } from './SearchResults';

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/** The top-bar search: results appear as you type; Enter opens the full results page. */
export function SearchBox() {
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const settled = useDebouncedValue(q, 250);
  const search = useSearch(settled, 5);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === '/' && !isTyping(event.target)) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setQ('');
    input.current?.blur();
  };
  const showPanel = open && settled.trim() !== '';

  return (
    <div
      className="relative w-full max-w-md"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const term = q.trim();
          if (!term) return;
          close();
          void navigate(`/w/${slug}/search?q=${encodeURIComponent(term)}`);
        }}
      >
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={input}
          type="search"
          aria-label="Search"
          placeholder="Search people, posts, documents"
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
          className={cn(fieldClasses, 'h-10 pl-9')}
        />
      </form>
      {showPanel ? (
        <section
          aria-label="Search results"
          className="absolute top-12 right-0 left-0 z-40 max-h-[70vh] overflow-y-auto rounded-overlay border border-line bg-surface p-2 shadow-overlay"
        >
          {search.isError ? (
            <ErrorState error={search.error} onRetry={() => void search.refetch()} />
          ) : search.data ? (
            <SearchResults slug={slug} q={settled} results={search.data} onNavigate={close} />
          ) : (
            <p role="status" className="px-2 py-3 text-ink-muted">
              Searching
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
