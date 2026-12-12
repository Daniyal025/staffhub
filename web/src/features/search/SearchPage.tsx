import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useWorkspace } from '@/app/session';
import { ErrorState } from '@/components/error-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingRows } from '@/components/ui/skeleton';
import { useSearch } from './api';
import { SearchResults } from './SearchResults';

export function SearchPage() {
  const { slug } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  const search = useSearch(q, 20);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-3xl">{q ? `Results for "${q}"` : 'Search'}</h1>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setParams(draft.trim() ? { q: draft.trim() } : {});
        }}
      >
        <Input
          type="search"
          aria-label="Search people, posts and documents"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        <Button type="submit">Search</Button>
      </form>
      {!q ? (
        <p className="text-ink-muted">
          Search for people, posts and documents by name or words in them.
        </p>
      ) : search.isError ? (
        <ErrorState error={search.error} onRetry={() => void search.refetch()} />
      ) : !search.data ? (
        <LoadingRows label="Searching" />
      ) : (
        <div className="rounded-panel border border-line bg-surface p-4">
          <SearchResults slug={slug} q={q} results={search.data} />
        </div>
      )}
    </div>
  );
}
