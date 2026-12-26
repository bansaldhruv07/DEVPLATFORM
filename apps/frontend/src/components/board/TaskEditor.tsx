'use client';

import { useState } from 'react';
import { FileCode2, Trash2 } from 'lucide-react';
import { timeAgo } from '@/lib/format';
import { Member, Priority, Status, STATUS_LABEL, STATUSES, Task } from '@/lib/types';
import { Button, Field, inputClass } from '@/components/ui';
import type { TaskChanges } from './useBoard';

interface Props {
  task: Task;
  members: Member[];
  onSave: (changes: TaskChanges) => void;
  onDelete: () => void;
}

export function TaskEditor({ task, members, onSave, onDelete }: Props) {
  const [form, setForm] = useState({
    title: task.title,
    description: task.description,
    priority: task.priority,
    status: task.status,
    assigneeId: task.assigneeId ?? '',
    dueDate: task.dueDate ?? '',
  });
  const [confirming, setConfirming] = useState(false);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = { ...form, title: form.title.trim(), assigneeId: form.assigneeId || null, dueDate: form.dueDate || null };
    if (!next.title) return;
    // Send only what changed, so edits made by others to other fields survive.
    const changes = Object.fromEntries(
      Object.entries(next).filter(([key, value]) => value !== (task[key as keyof Task] ?? null))
    ) as TaskChanges;
    onSave(changes);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Title" error={form.title.trim() ? undefined : 'A title is required'}>
        {(p) => <input {...p} value={form.title} onChange={set('title')} maxLength={200} className={`${inputClass} h-10`} />}
      </Field>
      <Field label="Description">
        {(p) => <textarea {...p} value={form.description} onChange={set('description')} maxLength={2000} rows={8} className={`${inputClass} resize-y py-2`} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Status">
          {(p) => (
            <select {...p} value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Status }))} className={`${inputClass} h-10`}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Priority">
          {(p) => (
            <select {...p} value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value as Priority }))} className={`${inputClass} h-10`}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          )}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Assignee">
          {(p) => (
            <select {...p} value={form.assigneeId} onChange={set('assigneeId')} className={`${inputClass} h-10`}>
              <option value="">Nobody</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.name}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Due date">
          {(p) => <input {...p} type="date" value={form.dueDate} onChange={set('dueDate')} className={`${inputClass} h-10`} />}
        </Field>
      </div>

      {task.files.length > 0 && (
        <div>
          <p className="label mb-1.5">Related files</p>
          <ul className="space-y-1">
            {task.files.map((file) => (
              <li key={file} className="flex items-center gap-1.5 font-mono text-xs">
                <FileCode2 className="size-3.5 text-signal" aria-hidden /> <span className="break-all">{file}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="font-mono text-[0.6875rem] text-ink-3">
        Created {timeAgo(task.createdAt)}
        {task.estimateHours ? ` · estimated ${task.estimateHours} h` : ''}
      </p>

      <div className="flex items-center justify-between border-t border-rule pt-4">
        <Button variant="danger" size="sm" onClick={() => (confirming ? onDelete() : setConfirming(true))} onBlur={() => setConfirming(false)}>
          <Trash2 className="size-3.5" aria-hidden /> {confirming ? 'Confirm delete' : 'Delete'}
        </Button>
        <Button type="submit" variant="primary">Save changes</Button>
      </div>
    </form>
  );
}
