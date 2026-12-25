'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, FileCode2, ListChecks, ListPlus, Sparkle } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { cx } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { Priority, RepoIndex } from '@/lib/types';
import { BoardPicker } from '@/components/board/BoardPicker';
import { useBoards } from '@/components/board/useBoards';
import { Button, EmptyState, ErrorNote, Field, PageHeader, Skeleton, inputClass } from '@/components/ui';

interface Proposed {
  title: string;
  description: string;
  priority: Priority;
  estimateHours: number;
  files: string[];
}

interface Plan {
  model: string;
  groundedIn: string[];
  tasks: Proposed[];
}

const EXAMPLES = [
  'Add sign-in with Google alongside email and password',
  'Make the API resilient when the database is briefly unavailable',
  'Add rate limiting to every public endpoint, with tests',
];

export default function PlannerPage() {
  const [goal, setGoal] = useState('');
  const [indexId, setIndexId] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const indexes = useResource<RepoIndex[]>('/indexes');
  const boards = useBoards();
  const ready = indexes.data?.filter((i) => i.status === 'ready') ?? [];

  const generate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (goal.trim().length < 10) {
      setProblem('Describe the goal in a sentence or two.');
      return;
    }
    setBusy(true);
    setProblem('');
    setPlan(null);
    try {
      const next = await post<Plan>('/planner', { goal, indexId: indexId || undefined });
      setPlan(next);
      setChosen(new Set(next.tasks.map((_, i) => i)));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const edit = (index: number, change: Partial<Proposed>) =>
    setPlan((p) => p && { ...p, tasks: p.tasks.map((t, i) => (i === index ? { ...t, ...change } : t)) });

  const toggle = (index: number) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(index)) next.add(index);
      return next;
    });

  const selected = plan?.tasks.filter((t, i) => chosen.has(i) && t.title.trim()) ?? [];
  const totalHours = selected.reduce((sum, t) => sum + t.estimateHours, 0);

  const addSelected = async () => {
    // Added cards are unticked, so a second click cannot duplicate them.
    if (await boards.addTasks('planner', selected)) setChosen(new Set());
  };

  return (
    <>
      <PageHeader eyebrow="AI planner" title="Turn a goal into tasks">
        The model proposes; you edit and choose. Nothing reaches a board until you add it.
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <form onSubmit={generate} className="panel h-fit space-y-4 p-4 lg:sticky lg:top-20">
          <Field label="What do you want to achieve?">
            {(p) => (
              <textarea {...p} value={goal} onChange={(e) => setGoal(e.target.value)} rows={5} maxLength={1500} placeholder="Describe the outcome, and any constraint that matters." className={`${inputClass} resize-y py-2.5`} />
            )}
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" onClick={() => setGoal(example)} className="rounded-sm border border-rule-strong px-2 py-1 text-left text-xs text-ink-2 hover:border-cobalt hover:text-cobalt">
                {example}
              </button>
            ))}
          </div>
          <Field label="Ground it in a repository" hint={ready.length ? 'Tasks will name files from this codebase.' : 'Index a repository under “Ask codebase” to enable this.'}>
            {(p) => (
              <select {...p} value={indexId} onChange={(e) => setIndexId(e.target.value)} className={`${inputClass} h-10`} disabled={ready.length === 0}>
                <option value="">No repository</option>
                {ready.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.owner}/{i.repo}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Button type="submit" variant="primary" busy={busy} className="w-full">
            {!busy && <Sparkle className="size-4" aria-hidden />}
            {busy ? 'Planning…' : 'Propose tasks'}
          </Button>
        </form>

        <div className="min-w-0 space-y-4" aria-live="polite">
          {problem && <ErrorNote>{problem}</ErrorNote>}
          {busy && (
            <div role="status" aria-label="Planning" className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="panel space-y-2.5 p-4">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-4/5" />
                </div>
              ))}
            </div>
          )}
          {!busy && !plan && (
            <EmptyState icon={<ListChecks />} title="No plan yet">
              Small, ordered tasks with acceptance criteria and estimates will appear here.
            </EmptyState>
          )}

          {plan && (
            <>
              <div className="panel sticky top-16 z-10 flex flex-wrap items-center justify-between gap-3 p-3 shadow-panel">
                <p className="font-mono text-xs">
                  <strong>{selected.length}</strong> of {plan.tasks.length} selected · <strong>{totalHours}</strong> h estimated
                </p>
                <div className="flex items-center gap-2">
                  <BoardPicker boards={boards.boards} value={boards.boardId} onChange={boards.setBoardId} />
                  <Button variant="primary" size="sm" busy={boards.adding} disabled={selected.length === 0} onClick={addSelected}>
                    <ListPlus className="size-3.5" aria-hidden /> Add to board
                  </Button>
                </div>
              </div>

              <ol className="space-y-3">
                <AnimatePresence>
                  {plan.tasks.map((task, i) => (
                    <motion.li
                      key={`${plan.model}-${i}`}
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.07 }}
                      className={cx('panel flex gap-3.5 p-4 transition-opacity', !chosen.has(i) && 'opacity-55')}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={chosen.has(i)}
                        aria-label={`Include task ${i + 1}`}
                        onClick={() => toggle(i)}
                        className={cx('mt-1 grid size-5 shrink-0 place-items-center rounded-sm border', chosen.has(i) ? 'border-cobalt bg-cobalt text-cobalt-ink' : 'border-rule-strong')}
                      >
                        {chosen.has(i) && <Check className="size-3.5" strokeWidth={3} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="label">{String(i + 1).padStart(2, '0')}</span>
                          <input
                            value={task.title}
                            onChange={(e) => edit(i, { title: e.target.value })}
                            maxLength={200}
                            aria-label={`Title of task ${i + 1}`}
                            className="display min-w-52 flex-1 rounded-sm border border-transparent bg-transparent px-1.5 py-0.5 text-base hover:border-rule focus:border-cobalt focus:outline-none"
                          />
                          <select value={task.priority} onChange={(e) => edit(i, { priority: e.target.value as Priority })} aria-label="Priority" className={`${inputClass} h-7 !w-auto font-mono text-[0.6875rem]`}>
                            <option value="high">high</option>
                            <option value="medium">medium</option>
                            <option value="low">low</option>
                          </select>
                          <label className="flex items-center gap-1 font-mono text-[0.6875rem] text-ink-3">
                            <input type="number" min={0} max={999} step={0.5} value={task.estimateHours} onChange={(e) => edit(i, { estimateHours: Math.max(0, Number(e.target.value)) })} aria-label="Estimate in hours" className={`${inputClass} h-7 !w-16 !px-1.5 text-right`} />
                            h
                          </label>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{task.description}</p>
                        {task.files.length > 0 && (
                          <ul className="mt-2.5 flex flex-wrap gap-1.5">
                            {task.files.map((file) => (
                              <li key={file} className="inline-flex items-center gap-1 rounded-sm border border-rule bg-sunken px-1.5 py-0.5 font-mono text-[0.6875rem]">
                                <FileCode2 className="size-3 text-signal" aria-hidden />
                                {file}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
            </>
          )}
        </div>
      </div>
    </>
  );
}
