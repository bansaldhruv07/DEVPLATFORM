import { forwardRef } from 'react';
import { CalendarDays, Clock, FileCode2, GitPullRequest, Sparkle } from 'lucide-react';
import { dueLabel, isOverdue } from '@/lib/due';
import { cx, initials } from '@/lib/format';
import type { Member, Task } from '@/lib/types';

const PRIORITY = {
  high: { bar: 'bg-bad', label: 'High' },
  medium: { bar: 'bg-warn', label: 'Medium' },
  low: { bar: 'bg-rule-strong', label: 'Low' },
};

type Props = React.HTMLAttributes<HTMLDivElement> & {
  task: Task;
  assignee?: Member;
  movedBy?: string;
  lifted?: boolean;
};

export const TaskCard = forwardRef<HTMLDivElement, Props>(function TaskCard(
  { task, assignee, movedBy, lifted, className, ...props },
  ref
) {
  const priority = PRIORITY[task.priority];
  const late = task.status !== 'done' && isOverdue(task.dueDate);

  return (
    <div
      ref={ref}
      {...props}
      className={cx(
        'relative cursor-grab touch-manipulation select-none rounded-md border bg-raised py-3 pl-4 pr-3 text-left transition-[border-color,box-shadow]',
        lifted
          ? 'rotate-2 cursor-grabbing border-ink shadow-[6px_6px_0_rgb(0_0_0/0.18)]'
          : 'border-rule hover:border-rule-strong hover:shadow-panel',
        movedBy && '!border-signal',
        className
      )}
    >
      <span className={cx('absolute inset-y-2.5 left-0 w-[3px] rounded-r-xs', priority.bar)} aria-hidden />
      <span className="sr-only">{priority.label} priority.</span>

      {movedBy && (
        <p className="label mb-1.5 !text-signal-text">{movedBy} is moving this</p>
      )}
      <p className={cx('text-sm font-medium leading-snug', task.status === 'done' && 'text-ink-2')}>{task.title}</p>

      {(task.origin !== 'manual' || task.estimateHours || task.files.length > 0 || task.dueDate || assignee) && (

        <div className="mt-2.5 flex items-center gap-2.5 font-mono text-[0.625rem] text-ink-3">
          {task.dueDate && (
            <span className={cx('inline-flex items-center gap-1', late && 'font-semibold text-bad')}>
              <CalendarDays className="size-3" aria-hidden />
              <span className="sr-only">{late ? 'Overdue, was due' : 'Due'}</span> {dueLabel(task.dueDate)}
            </span>
          )}
          {task.origin === 'planner' && (
            <span className="inline-flex items-center gap-1 text-cobalt" title="Proposed by the AI planner">
              <Sparkle className="size-3" aria-hidden /> plan
            </span>
          )}
          {task.origin === 'review' && (
            <span className="inline-flex items-center gap-1 text-signal-text" title="From a code review finding">
              <GitPullRequest className="size-3" aria-hidden /> review
            </span>
          )}
          {Boolean(task.estimateHours) && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden /> {task.estimateHours}h
            </span>
          )}
          {task.files.length > 0 && (
            <span className="inline-flex items-center gap-1" title={task.files.join('\n')}>
              <FileCode2 className="size-3" aria-hidden /> {task.files.length}
            </span>
          )}
          {assignee && (
            <span className="ml-auto grid size-5 place-items-center rounded-sm bg-cobalt-soft text-[0.5625rem] font-bold text-cobalt" title={assignee.name}>
              {initials(assignee.name)}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
