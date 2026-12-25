'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Check, GitPullRequest, ListChecks, MessagesSquare } from 'lucide-react';
import { cx, percent, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { Insights, RepoIndex, STATUS_LABEL } from '@/lib/types';
import { Stat, Ticker } from '@/components/charts/Figures';
import { Badge, ErrorNote, PageHeader, Skeleton, buttonClass } from '@/components/ui';
import { useAuth } from '@/store/auth';

const ACTIONS = [
  { href: '/dashboard/ask', icon: MessagesSquare, title: 'Ask a codebase', body: 'Index a repository and get answers cited to the line.' },
  { href: '/dashboard/review', icon: GitPullRequest, title: 'Review a change', body: 'Paste a pull request link or a diff.' },
  { href: '/dashboard/planner', icon: ListChecks, title: 'Plan a goal', body: 'Break it into tasks and send them to the board.' },
];

export default function OverviewPage() {
  const user = useAuth((s) => s.user)!;
  const insights = useResource<Insights>('/insights');
  const repositories = useResource<RepoIndex[]>('/indexes');
  const data = insights.data;
  const open = data ? data.tasks.total - (data.tasks.byStatus.find((s) => s.key === 'done')?.count ?? 0) : 0;

  const steps = data
    ? [
        { done: data.workspace.repositories > 0, label: 'Index your first repository', href: '/dashboard/ask' },
        { done: data.ai.byFeature.some((f) => f.feature === 'ask'), label: 'Ask it a question', href: '/dashboard/ask' },
        { done: data.workspace.reviews > 0, label: 'Review a change', href: '/dashboard/review' },
        { done: data.tasks.byOrigin.some((o) => o.key !== 'manual' && o.count > 0), label: 'Send an AI task to your board', href: '/dashboard/planner' },
      ]
    : [];
  const completed = steps.filter((s) => s.done).length;

  return (
    <>
      <PageHeader eyebrow="Overview" title={`Hello, ${user.name.split(' ')[0]}`}>
        {user.isDemo ? 'This is a demo workspace with sample tasks. It disappears after 24 hours.' : 'Here is where your work stands.'}
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {ACTIONS.map((action, i) => (
          <motion.div key={action.href} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}>
            <Link href={action.href} className="panel group flex h-full flex-col p-5 transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-ink hover:shadow-[5px_5px_0_var(--ink)]">
              <span className="grid size-10 place-items-center rounded-md bg-cobalt-soft text-cobalt transition-colors group-hover:bg-cobalt group-hover:text-cobalt-ink">
                <action.icon className="size-5" aria-hidden />
              </span>
              <h2 className="display mt-4 flex items-center gap-2 text-xl">
                {action.title}
                <ArrowRight className="size-4 -translate-x-2 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden />
              </h2>
              <p className="mt-1.5 text-sm text-ink-2">{action.body}</p>
            </Link>
          </motion.div>
        ))}
      </div>

      {insights.error && <div className="mt-5"><ErrorNote onRetry={insights.reload}>{insights.error}</ErrorNote></div>}

      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {data ? (
          <>
            <Stat label="Open tasks" index={0}><Ticker value={open} /></Stat>
            <Stat label="Completed" index={1}>{percent(data.tasks.completionRate)}</Stat>
            <Stat label="Repositories" index={2}><Ticker value={data.workspace.repositories} /></Stat>
            <Stat label="AI requests" note={`Last ${data.days} days`} index={3}><Ticker value={data.ai.calls} /></Stat>
          </>
        ) : (
          !insights.error && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="panel marked p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-lg">Getting started</h2>
            {data && <span className="font-mono text-xs text-ink-3">{completed} / {steps.length}</span>}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-xs bg-sunken">
            <motion.div className="h-full bg-signal" animate={{ width: `${steps.length ? (completed / steps.length) * 100 : 0}%` }} />
          </div>
          <ul className="mt-3">
            {steps.map((step) => (
              <li key={step.label}>
                <Link href={step.href} className="group flex items-center gap-3 border-b border-rule py-2.5 text-sm last:border-0">
                  <span className={cx('grid size-5 place-items-center rounded-sm border', step.done ? 'border-good bg-good-soft text-good' : 'border-rule-strong')}>
                    {step.done && <Check className="size-3.5" strokeWidth={3} aria-label="Done" />}
                  </span>
                  <span className={cx('flex-1', step.done && 'text-ink-3 line-through')}>{step.label}</span>
                  <ArrowRight className="size-3.5 text-ink-3 opacity-0 group-hover:opacity-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-5">
          <h2 className="display text-lg">Repositories</h2>
          {repositories.error && <p className="mt-2 text-sm text-bad">{repositories.error}</p>}
          {repositories.loading && <Skeleton className="mt-3 h-20" />}
          {repositories.data?.length === 0 && (
            <div className="mt-3">
              <p className="text-sm text-ink-2">Nothing indexed yet.</p>
              <Link href="/dashboard/ask" className={`${buttonClass('primary', 'sm')} mt-3`}>Index a repository</Link>
            </div>
          )}
          <ul className="mt-2">
            {repositories.data?.slice(0, 5).map((index) => (
              <li key={index.id} className="flex items-center justify-between gap-3 border-b border-rule py-2.5 last:border-0">
                <span className="min-w-0 truncate font-mono text-xs">{index.owner}/{index.repo}</span>
                <Badge tone={index.status === 'ready' ? 'good' : index.status === 'failed' ? 'bad' : 'signal'}>{index.status}</Badge>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-5">
          <h2 className="display text-lg">Recent tasks</h2>
          {insights.loading && <Skeleton className="mt-3 h-20" />}
          {data?.tasks.recent.length === 0 && <p className="mt-3 text-sm text-ink-2">Your board is empty.</p>}
          <ul className="mt-2">
            {data?.tasks.recent.map((task) => (
              <li key={task.id} className="border-b border-rule py-2.5 last:border-0">
                <p className="truncate text-sm font-medium">{task.title}</p>
                <p className="font-mono text-[0.6875rem] text-ink-3">{STATUS_LABEL[task.status]} · {timeAgo(task.updatedAt)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
