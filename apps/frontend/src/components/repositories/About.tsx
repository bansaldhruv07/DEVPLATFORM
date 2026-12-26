'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { shortDate, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { AnalysisSummary, ConnectedRepository } from '@/lib/types';
import { Button, ErrorNote, Skeleton } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

/** Details, search index, saved analyses and the ways to remove a repository. */
export function About({ repository, onChanged }: { repository: ConnectedRepository; onChanged: () => void }) {
  const router = useRouter();
  const { id, owner, repo, index } = repository;
  const analyses = useResource<AnalysisSummary[]>(`/analyses?repository=${encodeURIComponent(`${owner}/${repo}`)}`);
  const [confirming, setConfirming] = useState<'index' | 'repository' | null>(null);

  const remove = async (what: 'index' | 'repository') => {
    try {
      await api.delete(what === 'index' ? `/indexes/${index!.id}` : `/repositories/${id}`);
      if (what === 'index') {
        toast.success('Search index removed.');
        setConfirming(null);
        onChanged();
        analyses.reload();
      } else {
        toast.success('Repository disconnected.');
        router.replace('/dashboard/repositories');
      }
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const facts = [
    ['Visibility', repository.isPrivate ? 'Private' : 'Public'],
    ['Default branch', repository.defaultBranch],
    ['Newest commit', repository.headSha.slice(0, 7)],
    ['Language', repository.language ?? 'Not detected'],
    ['Stars', repository.stars.toLocaleString()],
    ['Last push', repository.pushedAt ? timeAgo(repository.pushedAt) : 'Unknown'],
    ['Synced', timeAgo(repository.syncedAt)],
    ['Search index', !index ? 'Not indexed' : index.outdated ? 'Behind the newest commit' : index.status],
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <section aria-labelledby="details-heading" className="panel p-5">
        <h2 id="details-heading" className="display text-lg">Details</h2>
        <dl className="mt-2">
          {facts.map(([term, value]) => (
            <div key={term} className="flex justify-between gap-3 border-b border-rule py-2 text-sm last:border-0">
              <dt className="text-ink-3">{term}</dt>
              <dd className="min-w-0 truncate font-mono text-xs">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="space-y-4">
        <section aria-labelledby="history-heading" className="panel p-5">
          <h2 id="history-heading" className="display text-lg">Analysis history</h2>
          {analyses.loading && <Skeleton className="mt-3 h-16" />}
          {analyses.error && <div className="mt-3"><ErrorNote onRetry={analyses.reload}>{analyses.error}</ErrorNote></div>}
          {analyses.data?.length === 0 && <p className="mt-2 text-sm text-ink-2">Nothing has been analysed yet.</p>}
          <ul className="mt-2">
            {analyses.data?.map((analysis) => (
              <li key={analysis.id} className="border-b border-rule last:border-0">
                <Link href={`/dashboard/analyses?open=${analysis.id}`} className="flex justify-between gap-3 py-2 text-sm hover:text-cobalt">
                  <span className="min-w-0 truncate">{analysis.title}</span>
                  <span className="shrink-0 font-mono text-[0.6875rem] text-ink-3">{shortDate(analysis.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="remove-heading" className="panel p-5">
          <h2 id="remove-heading" className="display text-lg">Remove</h2>
          <p className="mt-1 text-sm text-ink-2">Nothing changes on GitHub.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {index && (
              <Button size="sm" variant="danger" onBlur={() => setConfirming(null)} onClick={() => (confirming === 'index' ? remove('index') : setConfirming('index'))}>
                <Trash2 className="size-3.5" aria-hidden />
                {confirming === 'index' ? 'Delete index, analyses and job history?' : 'Delete search index'}
              </Button>
            )}
            <Button size="sm" variant="danger" onBlur={() => setConfirming(null)} onClick={() => (confirming === 'repository' ? remove('repository') : setConfirming('repository'))}>
              {confirming === 'repository' ? 'Disconnect this repository?' : 'Disconnect'}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
