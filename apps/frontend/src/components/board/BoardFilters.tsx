'use client';

import { Search, X } from 'lucide-react';
import { inDays, isOverdue } from '@/lib/due';
import type { Member, Task } from '@/lib/types';
import { Button, inputClass } from '@/components/ui';

export interface Filters {
  text: string;
  priority: '' | Task['priority'];
  /** A member's id, or "none" for unassigned. */
  assignee: string;
  due: '' | 'overdue' | 'week' | 'none';
  sort: 'board' | 'due' | 'priority' | 'newest';
}

export const NO_FILTERS: Filters = { text: '', priority: '', assignee: '', due: '', sort: 'board' };

export const isArranged = (f: Filters) => Object.entries(NO_FILTERS).some(([key, value]) => f[key as keyof Filters] !== value);

export const filterTasks = (tasks: Task[], { text, priority, assignee, due }: Filters) => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const weekEnd = inDays(7);

  return tasks.filter((task) => {
    if (priority && task.priority !== priority) return false;
    if (assignee && (task.assigneeId ?? 'none') !== assignee) return false;
    if (due === 'none' && task.dueDate) return false;
    if (due === 'overdue' && (task.status === 'done' || !isOverdue(task.dueDate))) return false;
    // "Due this week" includes what is already late, which is the more urgent part of it.
    if (due === 'week' && (task.status === 'done' || !task.dueDate || task.dueDate > weekEnd)) return false;
    const haystack = `${task.title} ${task.description}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
};

const RANK = { high: 0, medium: 1, low: 2 };
const LAST = '9999-99-99';

export const sorter: Record<Filters['sort'], (a: Task, b: Task) => number> = {
  board: (a, b) => a.order - b.order,
  due: (a, b) => (a.dueDate || LAST).localeCompare(b.dueDate || LAST) || a.order - b.order,
  priority: (a, b) => RANK[a.priority] - RANK[b.priority] || a.order - b.order,
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
};

interface Props {
  value: Filters;
  onChange: (next: Filters) => void;
  members: Member[];
  shown: number;
  total: number;
}

const select = `${inputClass} h-9 !w-auto`;

export function BoardFilters({ value, onChange, members, shown, total }: Props) {
  const set = (changes: Partial<Filters>) => onChange({ ...value, ...changes });

  return (
    <div role="search" aria-label="Find tasks" className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1 sm:max-w-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          value={value.text}
          onChange={(e) => set({ text: e.target.value })}
          placeholder="Search this board"
          aria-label="Search this board"
          className={`${inputClass} h-9 !pl-9`}
        />
      </div>
      <select aria-label="Priority filter" value={value.priority} onChange={(e) => set({ priority: e.target.value as Filters['priority'] })} className={select}>
        <option value="">Any priority</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
      <select aria-label="Assignee filter" value={value.assignee} onChange={(e) => set({ assignee: e.target.value })} className={select}>
        <option value="">Anyone</option>
        <option value="none">Unassigned</option>
        {members.map((m) => (
          <option key={m.userId} value={m.userId}>{m.name}</option>
        ))}
      </select>
      <select aria-label="Due date filter" value={value.due} onChange={(e) => set({ due: e.target.value as Filters['due'] })} className={select}>
        <option value="">Any due date</option>
        <option value="overdue">Overdue</option>
        <option value="week">Due within a week</option>
        <option value="none">No due date</option>
      </select>
      <select aria-label="Sort cards" value={value.sort} onChange={(e) => set({ sort: e.target.value as Filters['sort'] })} className={select}>
        <option value="board">Board order</option>
        <option value="due">Due date first</option>
        <option value="priority">Highest priority first</option>
        <option value="newest">Newest first</option>
      </select>
      {isArranged(value) && (
        <>
          <Button size="sm" variant="ghost" onClick={() => onChange(NO_FILTERS)}>
            <X className="size-3.5" aria-hidden /> Clear
          </Button>
          <p role="status" className="text-xs text-ink-3">
            {shown} of {total} shown. Clear to drag cards.
          </p>
        </>
      )}
    </div>
  );
}
