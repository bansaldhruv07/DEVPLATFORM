'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { get } from '@/lib/api';
import { dueLabel, isOverdue } from '@/lib/due';
import { cx, duration, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { AnalysisSummary, CommitInfo, ConnectedRepository, JobList, MyTask, STATUS_LABEL } from '@/lib/types';
import { Skeleton } from '@/components/ui';

const more = 'text-xs font-semibold text-cobalt underline underline-offset-2';

function Panel({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="panel p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="display text-lg">{title}</h2>
        <Link href={href} className={more}>View all<span className="sr-only"> {title.toLowerCase()}</span></Link>
      </div>
      {children}
    </section>
  );
}

export function AssignedToYou() {
  const { data, error, loading } = useResource<MyTask[]>('/tasks/mine');

  return (
    <Panel title="Assigned to you" href="/dashboard/kanban">
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {loading && <Skeleton className="mt-3 h-16" />}
      {data?.length === 0 && <p className="mt-3 text-sm text-ink-2">No unfinished tasks are assigned to you.</p>}
      <ul className="mt-2">
        {data?.map((task) => (
          <li key={task.id} className="border-b border-rule last:border-0">
            <Link href={`/dashboard/kanban?board=${task.boardId}&task=${task.id}`} className="block py-2.5 hover:bg-sunken">
              <span className="block truncate text-sm font-medium">{task.title}</span>
              <span className="block truncate font-mono text-[0.6875rem] text-ink-3">
                {task.boardName} · {STATUS_LABEL[task.status]}
                {task.dueDate && (
                  <span className={cx(isOverdue(task.dueDate) && 'font-semibold text-bad')}>
                    {' '}· {isOverdue(task.dueDate) ? 'overdue since' : 'due'} {dueLabel(task.dueDate)}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function JobSummary() {
  const { data, error, loading } = useResource<JobList>('/jobs');
  const stats = data?.stats;

  return (
    <Panel title="Background jobs" href="/dashboard/jobs">
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {loading && <Skeleton className="mt-3 h-16" />}
      {stats?.total === 0 && <p className="mt-3 text-sm text-ink-2">No jobs have run yet.</p>}
      {stats && stats.total > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
          {[
            ['Succeeded', stats.succeeded],
            ['Failed', stats.failed],
            ['Running now', stats.active],
            ['Median duration', duration(stats.medianMs)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="label">{label}</dt>
              <dd className="display text-2xl tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  );
}

export function RecentAnalyses() {
  const { data, error, loading } = useResource<AnalysisSummary[]>('/analyses');

  return (
    <Panel title="Recent analyses" href="/dashboard/analyses">
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {loading && <Skeleton className="mt-3 h-16" />}
      {data?.length === 0 && <p className="mt-3 text-sm text-ink-2">No documents or issue analyses yet.</p>}
      <ul className="mt-2">
        {data?.slice(0, 4).map((item) => (
          <li key={item.id} className="border-b border-rule last:border-0">
            <Link href={`/dashboard/analyses?open=${item.id}`} className="block py-2.5 hover:bg-sunken">
              <span className="block truncate text-sm font-medium">{item.title}</span>
              <span className="block truncate font-mono text-[0.6875rem] text-ink-3">{item.repository} · {timeAgo(item.createdAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

interface Commit extends CommitInfo {
  repository: string;
}

const REPOSITORIES_SHOWN = 3;
const COMMITS_SHOWN = 6;

/** The newest commits across the most recently synced repositories, from GitHub. */
export function LatestCommits() {
  const repositories = useResource<ConnectedRepository[]>('/repositories');
  const watched = repositories.data?.slice(0, REPOSITORIES_SHOWN);
  const ids = watched?.map((r) => r.id).join();
  const [loaded, setLoaded] = useState<{ ids: string; commits: Commit[]; failed: number }>();

  useEffect(() => {
    if (!ids) return;
    let current = true;
    const targets = (watched ?? []).map((r) => ({ id: r.id, name: `${r.owner}/${r.repo}` }));

    Promise.allSettled(
      targets.map(async (t) =>
        (await get<CommitInfo[]>(`/repositories/${t.id}/commits`)).map((c) => ({ ...c, repository: t.name }))
      )
    ).then((results) => {
      if (!current) return;
      const commits = results
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
        .slice(0, COMMITS_SHOWN);
      setLoaded({ ids, commits, failed: results.filter((r) => r.status === 'rejected').length });
    });

    return () => {
      current = false;
    };
    // `watched` is rebuilt on every render; its ids say when it really changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const ready = loaded && loaded.ids === ids ? loaded : undefined;

  return (
    <Panel title="Latest commits" href="/dashboard/repositories">
      {repositories.error && <p className="mt-2 text-sm text-bad">{repositories.error}</p>}
      {(repositories.loading || (ids && !ready)) && <Skeleton className="mt-3 h-16" />}
      {repositories.data?.length === 0 && (
        <p className="mt-3 text-sm text-ink-2">Connect a repository to see its commits here.</p>
      )}
      {ready && ready.failed > 0 && (
        <p className="mt-2 text-xs text-warn">GitHub did not answer for {ready.failed} of your repositories.</p>
      )}
      <ul className="mt-2">
        {ready?.commits.map((commit) => (
          <li key={`${commit.repository}:${commit.sha}`} className="border-b border-rule last:border-0">
            <a href={commit.url} target="_blank" rel="noopener noreferrer" className="block py-2.5 hover:bg-sunken">
              <span className="block truncate text-sm font-medium">{commit.message.split('\n')[0]}</span>
              <span className="block truncate font-mono text-[0.6875rem] text-ink-3">
                {commit.repository} · {commit.sha.slice(0, 7)} · {commit.date ? timeAgo(commit.date) : commit.author}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
