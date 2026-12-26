'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Cog, RotateCcw, Square } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { cx, duration, timeAgo } from '@/lib/format';
import { usePaged, useResource } from '@/lib/hooks';
import { useSocket, useSocketEvent } from '@/lib/socket';
import type { JobList, JobRun, JobStatus } from '@/lib/types';
import { Stat, Ticker } from '@/components/charts/Figures';
import { Badge, Button, EmptyState, ErrorNote, LoadMore, PageHeader, Segmented, Skeleton, Tone } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

const TONE: Record<JobStatus, Tone> = {
  queued: 'neutral',
  running: 'signal',
  retrying: 'warn',
  succeeded: 'good',
  failed: 'bad',
  cancelled: 'neutral',
};

const isActive = (job: JobRun) => ['queued', 'running', 'retrying'].includes(job.status);

/** The log of one job, fetched when it is opened and again whenever the job changes. */
function Log({ job }: { job: JobRun }) {
  const { data, error, reload } = useResource<JobRun>(`/jobs/${job.id}`);

  useEffect(() => {
    reload();
  }, [job.status, job.attempts, reload]);

  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  if (!data) return <Skeleton className="h-16" />;
  if (!data.log?.length) return <p className="text-sm text-ink-3">Waiting for a worker to pick this up.</p>;

  return (
    <ol className="space-y-1 font-mono text-xs">
      {data.log.map((line, i) => (
        <li key={i} className="flex gap-3">
          <time dateTime={line.at} className="shrink-0 tabular-nums text-ink-3">
            {new Date(line.at).toLocaleTimeString('en-GB')}
          </time>
          <span className={cx('min-w-0 break-words', line.level === 'error' ? 'text-bad' : line.level === 'warn' ? 'text-warn' : 'text-ink-2')}>
            {line.message}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Row({ job, onRetry, onCancel, busy }: { job: JobRun; onRetry?: () => void; onCancel: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const panel = `job-${job.id}-log`;

  return (
    <li className="border-b border-rule last:border-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panel}
          className="flex min-w-0 flex-1 basis-60 items-center gap-3 text-left"
        >
          <ChevronDown className={cx('size-4 shrink-0 text-ink-3 transition-transform', !open && '-rotate-90')} aria-hidden />
          <span className="min-w-0">
            <span className="block truncate font-mono text-sm font-semibold">{job.repository}</span>
            <span className="block truncate text-xs text-ink-3">
              {job.trigger === 'retry' ? 'Run again' : 'Indexing'} · {timeAgo(job.createdAt)}
              {job.status === 'succeeded' && job.result?.files !== undefined &&
                ` · ${job.result.files} files, ${job.result.reusedFiles ?? 0} reused`}
            </span>
          </span>
        </button>

        <Badge tone={TONE[job.status]}>{job.status}</Badge>
        <dl className="flex gap-5 font-mono text-xs">
          <div>
            <dt className="label !text-[0.625rem]">Attempts</dt>
            <dd className="tabular-nums">{job.attempts} of {job.maxAttempts}</dd>
          </div>
          <div className="w-16">
            <dt className="label !text-[0.625rem]">Duration</dt>
            <dd className="tabular-nums">{duration(job.durationMs)}</dd>
          </div>
        </dl>
        {(job.status === 'failed' || job.status === 'cancelled') && onRetry && (
          <Button size="sm" busy={busy} onClick={onRetry}>
            <RotateCcw className="size-3.5" aria-hidden /> Run again
          </Button>
        )}
        {isActive(job) && (
          <Button size="sm" variant="ghost" busy={busy} onClick={onCancel}>
            <Square className="size-3 fill-current" aria-hidden /> Cancel
          </Button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panel}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-3 border-t border-rule bg-sunken px-4 py-3">
              <Log job={job} />
              {job.status === 'succeeded' && (
                <Link href={`/dashboard/ask?repo=${job.indexId}`} className="inline-block text-sm font-semibold text-cobalt underline underline-offset-2">
                  Ask about this repository
                </Link>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

type Filter = 'all' | 'failed' | 'succeeded' | 'cancelled';
const jobsOf = (page: JobList) => page.jobs;

export default function JobsPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const { data, items, error, loading, reload, setItems, hasMore, loadingMore, loadMore } = usePaged<JobList, JobRun>(
    filter === 'all' ? '/jobs' : `/jobs?status=${filter}`,
    jobsOf
  );
  const { socket, connected } = useSocket();
  const [acting, setActing] = useState('');

  const changed = useCallback(
    (next: JobRun) => {
      // Keep what only the list knows, such as whether this is the newest run.
      setItems((list) => list.map((j) => (j.id === next.id ? { ...j, ...next } : j)));
      // A run that is not listed yet has to be fetched. So do the totals when one starts or ends.
      if (!items.some((j) => j.id === next.id) || !['running', 'retrying'].includes(next.status)) reload();
    },
    [items, setItems, reload]
  );
  useSocketEvent<JobRun>(socket, 'job:update', changed);

  // Polling covers queued jobs and a live connection that is down.
  const busy = items.some(isActive);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(reload, connected ? 10_000 : 3_000);
    return () => clearInterval(timer);
  }, [busy, connected, reload]);

  const act = async (id: string, action: 'retry' | 'cancel') => {
    setActing(id);
    try {
      await post<JobRun>(`/jobs/${id}/${action}`);
      reload();
    } catch (cause) {
      toast.error(errorMessage(cause));
      reload();
    } finally {
      setActing('');
    }
  };

  // Anything that happened while the live connection was down is fetched when it returns.
  useEffect(() => {
    if (connected) reload();
  }, [connected, reload]);

  const stats = data?.stats;

  return (
    <>
      <PageHeader eyebrow="Workspace" title="Jobs">
        Every indexing run, with its attempts, how long it took and what happened. The last 30 days are kept.
      </PageHeader>

      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <Skeleton className="h-64" />}

      {stats?.total === 0 && (
        <EmptyState
          icon={<Cog />}
          title="No jobs yet"
          action={<Link href="/dashboard/ask" className="font-semibold text-cobalt underline underline-offset-2">Index a repository</Link>}
        >
          Indexing runs in the background and shows up here.
        </EmptyState>
      )}

      {stats && stats.total > 0 && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Running now"><Ticker value={stats.active} /></Stat>
            <Stat label="Succeeded" index={1}><Ticker value={stats.succeeded} /></Stat>
            <Stat label="Failed" index={2}><Ticker value={stats.failed} /></Stat>
            <Stat label="Median duration" index={3} note="Successful runs">{duration(stats.medianMs)}</Stat>
          </div>

          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'failed', label: 'Failed' },
              { value: 'succeeded', label: 'Succeeded' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />

          {items.length === 0 ? (
            <p className="text-sm text-ink-3">No {filter} jobs.</p>
          ) : (
            <div>
              <ul aria-label="Job history" className="panel">
                {items.map((job) => (
                  <Row
                    key={job.id}
                    job={job}
                    busy={acting === job.id}
                    onCancel={() => act(job.id, 'cancel')}
                    // Only the newest run of a repository can be run again.
                    onRetry={job.latest ? () => act(job.id, 'retry') : undefined}
                  />
                ))}
              </ul>
              <LoadMore show={hasMore} busy={loadingMore} onClick={loadMore} />
            </div>
          )}
        </div>
      )}
    </>
  );
}
