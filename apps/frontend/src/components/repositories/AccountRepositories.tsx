'use client';

import { useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { usePaged } from '@/lib/hooks';
import type { AccountRepositories as Listing } from '@/lib/types';
import { Badge, Button, ErrorNote, LoadMore, Skeleton, inputClass } from '@/components/ui';

const repositoriesOf = (data: Listing) => data.repositories;

/** What a connected GitHub account can reach. Shows nothing without one. */
export function AccountRepositories({ already, onConnect }: { already: Set<string>; onConnect: (name: string) => Promise<void> }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const list = usePaged<Listing, Listing['repositories'][number]>(
    `/repositories/available?q=${encodeURIComponent(query)}`,
    repositoriesOf
  );
  if (list.data && !list.data.connected) return null;
  if (!list.data && !query && !list.error) return null;

  const connect = async (name: string) => {
    setBusy(name);
    await onConnect(name);
    setBusy(null);
  };

  return (
    <section aria-labelledby="account-heading" className="mt-8">
      <h2 id="account-heading" className="display text-lg">From your GitHub account</h2>
      <div className="relative my-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your repositories" aria-label="Search your GitHub repositories" className={`${inputClass} h-9 !pl-9`} />
      </div>
      {list.loading && <Skeleton className="h-24" />}
      {list.error && <ErrorNote onRetry={list.reload}>{list.error}</ErrorNote>}
      {list.data && list.items.length === 0 && <p className="text-sm text-ink-2">No repository matches.</p>}
      {list.items.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-rule bg-surface">
          {list.items.map((item) => (
            <li key={item.fullName} className="flex items-center gap-3 border-b border-rule px-4 py-2.5 last:border-0">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-mono text-xs font-semibold">{item.fullName}</span>
                  {item.isPrivate && <Badge><Lock className="size-3" aria-hidden /> private</Badge>}
                </span>
                {item.description && <span className="block truncate text-xs text-ink-3">{item.description}</span>}
              </span>
              {already.has(item.fullName) ? (
                <Badge tone="good">connected</Badge>
              ) : (
                <Button size="sm" busy={busy === item.fullName} onClick={() => connect(item.fullName)}>Connect</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <LoadMore show={list.hasMore} busy={list.loadingMore} onClick={list.loadMore} />
      {list.data?.truncated && <p className="mt-2 text-xs text-ink-3">Only your 300 most recently pushed repositories are searched.</p>}
    </section>
  );
}
