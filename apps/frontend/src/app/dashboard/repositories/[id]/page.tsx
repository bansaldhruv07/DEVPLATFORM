'use client';

import { Suspense, useCallback, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, FileCode2, GitCommitHorizontal, MessagesSquare, RefreshCw } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { BranchInfo, CommitInfo, ConnectedRepository, FileContent, RepoIndex, TreeListing } from '@/lib/types';
import { FileTree } from '@/components/repositories/FileTree';
import { IndexBadge } from '@/components/repositories/IndexBadge';
import { Button, EmptyState, ErrorNote, PageHeader, Segmented, Skeleton, inputClass } from '@/components/ui';
import { Code, CopyButton, Markdown } from '@/components/ui/Code';
import { toast } from '@/components/ui/Toaster';

/** Highlighting very large files freezes the tab, so they are shown as plain text. */
const HIGHLIGHT_LIMIT = 60_000;

function Viewer({ id, path, refName, indexId }: { id: string; path: string | null; refName: string; indexId?: string }) {
  const { data, error, loading, reload } = useResource<FileContent>(
    path ? `/repositories/${id}/file?ref=${encodeURIComponent(refName)}&path=${encodeURIComponent(path)}` : null
  );

  if (!path) {
    return (
      <div className="hatch grid h-full place-items-center p-8 text-center text-sm text-ink-2">
        <div>
          <FileCode2 className="mx-auto mb-3 size-6 text-ink-3" aria-hidden />
          Choose a file to read it.
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-3 py-2">
        <h2 className="min-w-0 truncate font-mono text-xs font-semibold" title={path}>{path}</h2>
        {data && (
          <span className="flex shrink-0 items-center gap-3">
            {indexId && !data.binary && (
              <Link href={`/dashboard/ask?repo=${indexId}&file=${encodeURIComponent(path)}`} className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-signal-text hover:underline">
                <MessagesSquare className="size-3.5" aria-hidden /> Ask about this file
              </Link>
            )}
            {!data.binary && <CopyButton text={data.content} />}
            <a href={data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-ink-3 hover:text-ink">
              GitHub <ArrowUpRight className="size-3.5" />
            </a>
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {loading && <div className="space-y-2 p-4"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-3/4" /></div>}
        {error && <div className="p-3"><ErrorNote onRetry={reload}>{error}</ErrorNote></div>}
        {data?.binary && <p className="p-4 text-sm text-ink-2">This is a binary file.</p>}
        {data && !data.binary && (
          <>
            {data.content.length > HIGHLIGHT_LIMIT ? (
              <pre className="p-3 font-mono text-[0.75rem] leading-[1.65]">{data.content}</pre>
            ) : (
              <Code code={data.content.replace(/\n$/, '')} language={data.language} startLine={1} />
            )}
            {data.truncated && <p className="border-t border-rule p-3 text-xs text-warn">Only the first part of this file is shown.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Commits({ id, refName }: { id: string; refName: string }) {
  const { data, error, loading, reload } = useResource<CommitInfo[]>(`/repositories/${id}/commits?ref=${encodeURIComponent(refName)}`);
  if (loading) return <Skeleton className="h-64" />;
  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  return (
    <ol className="overflow-hidden rounded-lg border border-rule bg-surface">
      {data?.map((commit) => (
        <li key={commit.sha} className="flex items-start gap-3 border-b border-rule px-4 py-3 last:border-0">
          <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{commit.message.split('\n')[0]}</p>
            <p className="font-mono text-[0.6875rem] text-ink-3">
              {commit.author}{commit.date ? ` · ${timeAgo(commit.date)}` : ''}
            </p>
          </div>
          <a href={commit.url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-sm border border-rule px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:border-cobalt hover:text-cobalt">
            {commit.sha.slice(0, 7)}
          </a>
        </li>
      ))}
    </ol>
  );
}

function Readme({ id }: { id: string }) {
  const { data, error, loading, reload } = useResource<{ content: string | null }>(`/repositories/${id}/readme`);
  if (loading) return <Skeleton className="h-64" />;
  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  if (!data?.content) return <EmptyState icon={<FileCode2 />} title="No README">This repository does not have one.</EmptyState>;
  return (
    <article className="panel max-w-3xl p-6">
      <Markdown>{data.content}</Markdown>
    </article>
  );
}

function RepositoryScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const query = useSearchParams();
  const repository = useResource<ConnectedRepository>(`/repositories/${id}`);
  const branches = useResource<BranchInfo[]>(`/repositories/${id}/branches`);
  const [tab, setTab] = useState<'files' | 'commits' | 'readme'>('files');
  const [branch, setBranch] = useState<string | null>(query.get('ref'));
  const [path, setPath] = useState<string | null>(query.get('path'));
  const [busy, setBusy] = useState<'sync' | 'ask' | null>(null);
  const refName = branch ?? repository.data?.defaultBranch ?? '';
  const tree = useResource<TreeListing>(refName ? `/repositories/${id}/tree?ref=${encodeURIComponent(refName)}` : null);

  const select = useCallback(
    (next: string) => {
      setPath(next);
      // Keep the address shareable without reloading the screen.
      window.history.replaceState(null, '', `?path=${encodeURIComponent(next)}${branch ? `&ref=${encodeURIComponent(branch)}` : ''}`);
    },
    [branch]
  );

  if (repository.error) return <ErrorNote onRetry={repository.reload}>{repository.error}</ErrorNote>;
  if (!repository.data) return <Skeleton className="h-96" />;
  const { owner, repo, description, index } = repository.data;

  const sync = async () => {
    setBusy('sync');
    try {
      const next = await post<ConnectedRepository>(`/repositories/${id}/sync`);
      repository.setData(() => next);
      branches.reload();
      tree.reload();
      toast.success(next.index?.outdated ? 'Synced. There are new commits since the last index.' : 'Synced.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const ask = async () => {
    if (index?.status === 'ready' && !index.outdated) return router.push(`/dashboard/ask?repo=${index.id}`);
    setBusy('ask');
    try {
      const created = await post<RepoIndex>('/indexes', { url: `${owner}/${repo}` });
      router.push(`/dashboard/ask?repo=${created.id}`);
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(null);
    }
  };

  return (
    <>
      <Link href="/dashboard/repositories" className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> All repositories
      </Link>
      <PageHeader
        eyebrow={owner}
        title={repo}
        actions={
          <>
            <IndexBadge index={index} />
            <Button size="sm" busy={busy === 'sync'} onClick={sync}>
              {busy !== 'sync' && <RefreshCw className="size-3.5" aria-hidden />} Sync
            </Button>
            <Button size="sm" variant="primary" busy={busy === 'ask'} onClick={ask}>
              {busy !== 'ask' && <MessagesSquare className="size-3.5" aria-hidden />}
              {index?.status === 'ready' && !index.outdated ? 'Ask about it' : 'Index and ask'}
            </Button>
          </>
        }
      >
        {description}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="View"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'files', label: 'Files' },
            { value: 'commits', label: 'Commits' },
            { value: 'readme', label: 'README' },
          ]}
        />
        {tab !== 'readme' && (
          <select value={refName} onChange={(e) => { setBranch(e.target.value); setPath(null); }} aria-label="Branch" className={`${inputClass} h-9 !w-auto max-w-64 font-mono text-xs`}>
            {!branches.data?.some((b) => b.name === refName) && <option value={refName}>{refName}</option>}
            {branches.data?.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
          </select>
        )}
      </div>

      {tab === 'files' && (
        <>
          {tree.error && <ErrorNote onRetry={tree.reload}>{tree.error}</ErrorNote>}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <div className="panel h-80 overflow-hidden lg:h-[calc(100dvh-20rem)] lg:min-h-[26rem]">
              {tree.data ? (
                <FileTree key={tree.data.sha} entries={tree.data.entries} selected={path} onSelect={select} />
              ) : (
                <div className="space-y-2 p-3"><Skeleton className="h-4" /><Skeleton className="h-4" /><Skeleton className="h-4" /></div>
              )}
            </div>
            <div className="panel h-[60dvh] min-w-0 overflow-hidden lg:h-[calc(100dvh-20rem)] lg:min-h-[26rem]">
              <Viewer id={id} path={path} refName={refName} indexId={index?.status === 'ready' ? index.id : undefined} />
            </div>
          </div>
          {tree.data?.truncated && <p className="mt-2 text-xs text-warn">This repository is large; only part of its file list is shown.</p>}
        </>
      )}
      {tab === 'commits' && <Commits id={id} refName={refName} />}
      {tab === 'readme' && <Readme id={id} />}
    </>
  );
}

export default function RepositoryPage() {
  return (
    <Suspense>
      <RepositoryScreen />
    </Suspense>
  );
}
