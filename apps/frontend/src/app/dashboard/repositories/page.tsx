'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { FolderGit2, Lock, Plus, Search, Star, Trash2 } from 'lucide-react';
import { api, errorMessage, post } from '@/lib/api';
import { compact, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { ConnectedRepository } from '@/lib/types';
import { AccountRepositories } from '@/components/repositories/AccountRepositories';
import { IndexBadge } from '@/components/repositories/IndexBadge';
import { Badge, Button, EmptyState, ErrorNote, PageHeader, Skeleton, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

export default function RepositoriesPage() {
  const { data, error, loading, reload, setData } = useResource<ConnectedRepository[]>('/repositories');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = data?.filter((r) => `${r.owner}/${r.repo} ${r.description} ${r.language ?? ''}`.toLowerCase().includes(needle));

  const connectByName = async (name: string) => {
    try {
      await post('/repositories', { url: name });
      toast.success(`${name} connected.`);
      reload();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  const connect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setProblem('');
    try {
      const added = await post<ConnectedRepository>('/repositories', { url });
      setUrl('');
      toast.success(`${added.owner}/${added.repo} connected.`, {
        href: `/dashboard/repositories/${added.id}`,
        label: 'Open',
      });
      reload();
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/repositories/${id}`);
      setData((list) => list.filter((r) => r.id !== id));
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  return (
    <>
      <PageHeader eyebrow="Source" title="Repositories">
        Connect a GitHub repository to browse its files and history, and to ask questions about it.
      </PageHeader>

      <form onSubmit={connect} className="mb-5 flex max-w-2xl gap-2">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="owner/repo or GitHub link" aria-label="Repository to connect" className={`${inputClass} h-10 font-mono text-sm`} />
        <Button type="submit" variant="primary" busy={busy}>
          {!busy && <Plus className="size-4" aria-hidden />} Connect
        </Button>
      </form>

      {problem && <div className="mb-4 max-w-2xl"><ErrorNote>{problem}</ErrorNote></div>}
      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>}
      {data?.length === 0 && (
        <EmptyState icon={<FolderGit2 />} title="No repositories connected">
          Try a small one, such as sindresorhus/p-limit.
        </EmptyState>
      )}

      {data && data.length > 3 && (
        <div className="relative mb-3 max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter connected repositories" aria-label="Filter connected repositories" className={`${inputClass} h-9 !pl-9`} />
        </div>
      )}
      {data && data.length > 0 && shown?.length === 0 && <p className="text-sm text-ink-2">No connected repository matches.</p>}

      {shown && shown.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-rule bg-surface">
          <AnimatePresence initial={false}>
            {shown.map((repository) => (
              <motion.li
                key={repository.id}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, x: -20 }}
                className="flex items-center gap-3 border-b border-rule px-4 py-3.5 transition-colors last:border-0 hover:bg-sunken/50"
              >
                <Link href={`/dashboard/repositories/${repository.id}`} className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold">
                      <span className="text-ink-3">{repository.owner}/</span>
                      {repository.repo}
                    </span>
                    {repository.isPrivate && <Badge><Lock className="size-3" aria-hidden /> private</Badge>}
                    <IndexBadge index={repository.index} />
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-ink-2">{repository.description || 'No description'}</span>
                  <span className="mt-1 flex flex-wrap gap-3 font-mono text-[0.6875rem] text-ink-3">
                    {repository.language && <span>{repository.language}</span>}
                    <span className="inline-flex items-center gap-1"><Star className="size-3" aria-hidden />{compact(repository.stars)}</span>
                    {repository.pushedAt && <span>pushed {timeAgo(repository.pushedAt)}</span>}
                  </span>
                </Link>
                {confirming === repository.id ? (
                  <Button size="sm" variant="danger" autoFocus onBlur={() => setConfirming(null)} onClick={() => remove(repository.id)}>Disconnect?</Button>
                ) : (
                  <button onClick={() => setConfirming(repository.id)} aria-label={`Disconnect ${repository.repo}`} className="rounded-sm p-1.5 text-ink-3 hover:text-bad">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {data && <AccountRepositories already={new Set(data.map((r) => `${r.owner}/${r.repo}`))} onConnect={connectByName} />}
    </>
  );
}
