'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronRight, GitCommitHorizontal, GitMerge, GitPullRequest, GitPullRequestClosed } from 'lucide-react';
import { cx, timeAgo } from '@/lib/format';
import { usePaged, useResource } from '@/lib/hooks';
import type { ChangedFile, CommitDetail, CommitInfo, PullDetail, PullSummary } from '@/lib/types';
import { Badge, buttonClass, EmptyState, ErrorNote, LoadMore, Segmented, Skeleton } from '@/components/ui';
import { Markdown } from '@/components/ui/Code';

const same = <T,>(items: T[]) => items;

/** One file's patch, coloured by whether each line was added or removed. */
function Patch({ patch }: { patch: string }) {
  return (
    <pre className="overflow-x-auto border-t border-rule bg-raised py-1 font-mono text-[0.6875rem] leading-[1.7]">
      {patch.split('\n').map((line, i) => (
        <span
          key={i}
          className={cx(
            'block min-w-max px-3',
            line.startsWith('+') && 'bg-good-soft',
            line.startsWith('-') && 'bg-bad-soft',
            line.startsWith('@@') && 'text-ink-3'
          )}
        >
          {line || ' '}
        </span>
      ))}
    </pre>
  );
}

function ChangedFiles({ files, truncated }: { files: ChangedFile[]; truncated: boolean }) {
  return (
    <div className="space-y-1.5">
      {files.map((file) => (
        <details key={file.path} className="overflow-hidden rounded-md border border-rule bg-surface">
          <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 font-mono text-xs">
            <span className="min-w-0 flex-1 truncate">{file.path}</span>
            {file.status !== 'modified' && <span className="text-ink-3">{file.status}</span>}
            <span className="text-good">+{file.additions}</span>
            <span className="text-bad">−{file.deletions}</span>
          </summary>
          {file.patch ? <Patch patch={file.patch} /> : <p className="border-t border-rule px-3 py-2 text-xs text-ink-3">GitHub does not provide a diff for this file.</p>}
        </details>
      ))}
      {truncated && <p className="text-xs text-warn">Only the first files are listed.</p>}
    </div>
  );
}

/** A row that opens to show more, fetched only when first opened. */
function Expandable({ label, summary, children }: { label: string; summary: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-rule last:border-0">
      <button
        type="button"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-sunken/60"
      >
        <ChevronRight className={cx('mt-0.5 size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-90')} aria-hidden />
        {summary}
      </button>
      {open && <div className="px-4 pb-4 sm:pl-11">{children}</div>}
    </li>
  );
}

function CommitBody({ id, sha }: { id: string; sha: string }) {
  const { data, error, loading, reload } = useResource<CommitDetail>(`/repositories/${id}/commits/${sha}`);
  if (loading) return <Skeleton className="h-24" />;
  if (error || !data) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  const body = data.message.split('\n').slice(1).join('\n').trim();
  return (
    <div className="space-y-3">
      {body && <p className="whitespace-pre-wrap text-sm text-ink-2">{body}</p>}
      <p className="font-mono text-[0.6875rem] text-ink-3">
        {data.files.length} {data.files.length === 1 ? 'file' : 'files'} · <span className="text-good">+{data.additions}</span>{' '}
        <span className="text-bad">−{data.deletions}</span> ·{' '}
        <a href={data.url} target="_blank" rel="noopener noreferrer" className="hover:text-ink">on GitHub <ArrowUpRight className="inline size-3" /></a>
      </p>
      <ChangedFiles files={data.files} truncated={data.truncated} />
    </div>
  );
}

export function Commits({ id, refName }: { id: string; refName: string }) {
  const list = usePaged<CommitInfo[], CommitInfo>(`/repositories/${id}/commits?ref=${encodeURIComponent(refName)}`, same);
  if (list.loading) return <Skeleton className="h-64" />;
  if (list.error) return <ErrorNote onRetry={list.reload}>{list.error}</ErrorNote>;
  return (
    <>
      <ol className="overflow-hidden rounded-lg border border-rule bg-surface">
        {list.items.map((commit) => (
          <Expandable
            key={commit.sha}
            label={`Commit ${commit.sha.slice(0, 7)}: ${commit.message.split('\n')[0]}`}
            summary={
              <>
                <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{commit.message.split('\n')[0]}</span>
                  <span className="block font-mono text-[0.6875rem] text-ink-3">
                    {commit.author}{commit.date ? ` · ${timeAgo(commit.date)}` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[0.6875rem] text-ink-2">{commit.sha.slice(0, 7)}</span>
              </>
            }
          >
            <CommitBody id={id} sha={commit.sha} />
          </Expandable>
        ))}
      </ol>
      <LoadMore show={list.hasMore} busy={list.loadingMore} onClick={list.loadMore} />
    </>
  );
}

const PULL_STATE = {
  open: { icon: GitPullRequest, tone: 'good' as const, colour: 'text-good' },
  merged: { icon: GitMerge, tone: 'cobalt' as const, colour: 'text-cobalt' },
  closed: { icon: GitPullRequestClosed, tone: 'bad' as const, colour: 'text-bad' },
};

function PullBody({ id, number, reviewable }: { id: string; number: number; reviewable: boolean }) {
  const { data, error, loading, reload } = useResource<PullDetail>(`/repositories/${id}/pulls/${number}`);
  if (loading) return <Skeleton className="h-24" />;
  if (error || !data) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  return (
    <div className="space-y-3">
      {data.body && <div className="max-w-3xl"><Markdown>{data.body}</Markdown></div>}
      <p className="font-mono text-[0.6875rem] text-ink-3">
        {data.commits} {data.commits === 1 ? 'commit' : 'commits'} · {data.changedFiles} {data.changedFiles === 1 ? 'file' : 'files'} ·{' '}
        <span className="text-good">+{data.additions}</span> <span className="text-bad">−{data.deletions}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {reviewable && (
          <Link href={`/dashboard/review?url=${encodeURIComponent(data.url)}`} className={buttonClass('primary', 'sm')}>
            Review this pull request
          </Link>
        )}
        <a href={data.url} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'sm')}>
          Open on GitHub <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </div>
      <ChangedFiles files={data.files} truncated={data.truncated} />
    </div>
  );
}

export function Pulls({ id, reviewable }: { id: string; reviewable: boolean }) {
  const [state, setState] = useState<'open' | 'closed' | 'all'>('open');
  const list = usePaged<PullSummary[], PullSummary>(`/repositories/${id}/pulls?state=${state}`, same);

  return (
    <>
      <div className="mb-3">
        <Segmented
          label="Which pull requests"
          value={state}
          onChange={setState}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Closed' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      {list.loading && <Skeleton className="h-64" />}
      {list.error && <ErrorNote onRetry={list.reload}>{list.error}</ErrorNote>}
      {!list.loading && !list.error && list.items.length === 0 && (
        <EmptyState icon={<GitPullRequest />} title="No pull requests">None with this filter.</EmptyState>
      )}
      {list.items.length > 0 && (
        <ol className="overflow-hidden rounded-lg border border-rule bg-surface">
          {list.items.map((pull) => {
            const { icon: Icon, tone, colour } = PULL_STATE[pull.state];
            return (
              <Expandable
                key={pull.number}
                label={`Pull request ${pull.number}: ${pull.title}`}
                summary={
                  <>
                    <Icon className={cx('mt-0.5 size-4 shrink-0', colour)} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{pull.title}</span>
                      <span className="block truncate font-mono text-[0.6875rem] text-ink-3">
                        #{pull.number} by {pull.author}{pull.createdAt ? ` · ${timeAgo(pull.createdAt)}` : ''}
                        {pull.from && pull.into ? ` · ${pull.from} → ${pull.into}` : ''}
                      </span>
                    </span>
                    <Badge tone={tone}>{pull.draft ? 'draft' : pull.state}</Badge>
                  </>
                }
              >
                <PullBody id={id} number={pull.number} reviewable={reviewable} />
              </Expandable>
            );
          })}
        </ol>
      )}
      <LoadMore show={list.hasMore} busy={list.loadingMore} onClick={list.loadMore} />
    </>
  );
}
