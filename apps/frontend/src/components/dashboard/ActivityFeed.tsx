'use client';

import Link from 'next/link';
import {
  ArrowRightLeft, CircleCheckBig, FileSearch, FolderGit2, FolderKanban, GitPullRequest, History, Pencil,
  SquareKanban, TriangleAlert, UserMinus, UserPlus,
} from 'lucide-react';
import { cx, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { useSocket, useSocketEvent } from '@/lib/socket';
import type { Activity } from '@/lib/types';
import { ErrorNote, Skeleton } from '@/components/ui';

const KIND = {
  repository: { icon: FolderGit2, tone: 'text-cobalt' },
  indexed: { icon: CircleCheckBig, tone: 'text-good' },
  index_failed: { icon: TriangleAlert, tone: 'text-bad' },
  analysis: { icon: FileSearch, tone: 'text-cobalt' },
  review: { icon: GitPullRequest, tone: 'text-cobalt' },
  task_created: { icon: SquareKanban, tone: 'text-ink-3' },
  task_completed: { icon: CircleCheckBig, tone: 'text-good' },
  task_moved: { icon: ArrowRightLeft, tone: 'text-ink-3' },
  project_created: { icon: FolderKanban, tone: 'text-cobalt' },
  project_updated: { icon: Pencil, tone: 'text-ink-3' },
  repository_linked: { icon: FolderGit2, tone: 'text-cobalt' },
  member_joined: { icon: UserPlus, tone: 'text-good' },
  member_left: { icon: UserMinus, tone: 'text-ink-3' },
} as const;

/** What has happened in the workspace, newest first. */
export function ActivityFeed({ className, projectId }: { className?: string; projectId?: string }) {
  const { data, error, loading, reload } = useResource<Activity[]>(
    projectId ? `/activity?boardId=${projectId}` : '/activity'
  );
  const { socket } = useSocket();
  // Background work finishing is the one thing that changes while this is on screen.
  useSocketEvent(socket, 'notification', reload);

  return (
    <section aria-labelledby="activity-heading" className={cx('panel p-5', className)}>
      <h2 id="activity-heading" className="display text-lg">Activity</h2>
      {error && <div className="mt-3"><ErrorNote onRetry={reload}>{error}</ErrorNote></div>}
      {loading && <Skeleton className="mt-3 h-40" />}
      {data?.length === 0 && (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <History className="size-4 text-ink-3" aria-hidden /> Nothing yet. What you do here will be listed.
        </p>
      )}
      <ol className="mt-2">
        {data?.map((item) => {
          const { icon: Icon, tone } = KIND[item.type];
          return (
            <li key={item.id} className="border-b border-rule last:border-0">
              <Link href={item.link} className="flex items-start gap-3 py-2.5 hover:bg-sunken">
                <Icon className={cx('mt-0.5 size-4 shrink-0', tone)} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.title}</span>
                  {item.detail && <span className="block truncate text-xs text-ink-3">{item.detail}</span>}
                </span>
                <time dateTime={item.at} className="shrink-0 font-mono text-[0.6875rem] text-ink-3">{timeAgo(item.at)}</time>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
