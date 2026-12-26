'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { usePaged, useResource } from '@/lib/hooks';
import { SEARCH_LABEL, SearchGroup, SearchItem, SearchReply, SearchType } from '@/lib/types';
import { Button, EmptyState, ErrorNote, LoadMore, PageHeader, Skeleton, inputClass } from '@/components/ui';

const itemsOf = (reply: SearchReply) => reply.groups[0]?.items ?? [];

function Items({ items }: { items: SearchItem[] }) {
  return (
    <ul className="panel divide-y divide-rule">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={item.href} className="block px-4 py-3 hover:bg-sunken">
            <span className="block truncate text-sm font-semibold">{item.title}</span>
            {item.detail && <span className="block truncate text-xs text-ink-3">{item.detail}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Every match of one kind, a page at a time. */
function AllOf({ q, type, onBack }: { q: string; type: SearchType; onBack: () => void }) {
  const list = usePaged<SearchReply, SearchItem>(`/search?q=${encodeURIComponent(q)}&type=${type}`, itemsOf);

  return (
    <section aria-label={SEARCH_LABEL[type]}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="display text-lg">{SEARCH_LABEL[type]}</h2>
        <Button size="sm" variant="ghost" onClick={onBack}>All results</Button>
      </div>
      {list.error && <ErrorNote onRetry={list.reload}>{list.error}</ErrorNote>}
      {list.loading ? <Skeleton className="h-40" /> : <Items items={list.items} />}
      <LoadMore show={list.hasMore} busy={list.loadingMore} onClick={list.loadMore} />
    </section>
  );
}

function Overview({ q, onMore }: { q: string; onMore: (type: SearchType) => void }) {
  const { data, error, loading, reload } = useResource<SearchReply>(`/search?q=${encodeURIComponent(q)}`);

  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  if (loading || !data) return <Skeleton className="h-64" />;
  if (data.groups.length === 0) {
    return (
      <EmptyState icon={<Search />} title="Nothing found">
        No project, task, repository, conversation, analysis or review contains “{q}”.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-6">
      {data.groups.map((group: SearchGroup) => (
        <section key={group.type} aria-label={SEARCH_LABEL[group.type]}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="display text-lg">{SEARCH_LABEL[group.type]}</h2>
            {group.more && (
              <Button size="sm" variant="ghost" onClick={() => onMore(group.type)}>
                Show all<span className="sr-only"> {SEARCH_LABEL[group.type].toLowerCase()}</span>
              </Button>
            )}
          </div>
          <Items items={group.items} />
        </section>
      ))}
    </div>
  );
}

function SearchScreen() {
  const router = useRouter();
  const q = (useSearchParams().get('q') ?? '').trim();
  const [text, setText] = useState(q);
  const [type, setType] = useState<SearchType | null>(null);
  // A search started from the command palette changes only the query string.
  const [seen, setSeen] = useState(q);
  if (q !== seen) {
    setSeen(q);
    setText(q);
    setType(null);
  }

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Search">
        Projects, tasks, repositories, conversations, analyses and reviews, by their names.
      </PageHeader>

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          router.replace(`/dashboard/search?q=${encodeURIComponent(text.trim())}`);
        }}
        className="mb-6 flex max-w-xl gap-2"
      >
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Search everything"
          placeholder="At least 2 characters"
          maxLength={100}
          className={`${inputClass} h-10`}
        />
        <Button type="submit" variant="primary" disabled={text.trim().length < 2}>Search</Button>
      </form>

      {q.length >= 2 &&
        (type ? <AllOf q={q} type={type} onBack={() => setType(null)} /> : <Overview q={q} onMore={setType} />)}
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchScreen />
    </Suspense>
  );
}
