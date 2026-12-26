'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CircleCheck, GitPullRequest, ListPlus, MessageSquare, OctagonAlert, ScanSearch, Trash2 } from 'lucide-react';
import { api, errorMessage, get, post } from '@/lib/api';
import { cx, duration, timeAgo } from '@/lib/format';
import { usePaged } from '@/lib/hooks';
import type { Review, ReviewSummary, Severity, Verdict } from '@/lib/types';
import { BoardPicker } from '@/components/board/BoardPicker';
import { useBoards } from '@/components/board/useBoards';
import { DiffView, findingId, SEVERITY_TONE } from '@/components/review/DiffView';
import { SAMPLE_DIFF } from '@/components/review/sample';
import { Badge, Button, EmptyState, ErrorNote, LoadMore, Field, PageHeader, Segmented, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

const SEVERITIES: Severity[] = ['critical', 'major', 'minor', 'nit'];

const VERDICTS: Record<Verdict, { label: string; icon: typeof CircleCheck; style: string }> = {
  approve: { label: 'No issues found', icon: CircleCheck, style: 'border-good text-good' },
  comment: { label: 'Minor comments', icon: MessageSquare, style: 'border-warn text-warn' },
  request_changes: { label: 'Changes needed', icon: OctagonAlert, style: 'border-bad text-bad' },
};

const PRIORITY = { critical: 'high', major: 'high', minor: 'medium', nit: 'low' } as const;

function Reviewing() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div role="status" className="panel marked relative overflow-hidden p-6">
      <motion.div
        aria-hidden
        className="absolute inset-x-0 h-px bg-signal shadow-[0_0_16px_3px_var(--signal)]"
        animate={{ top: ['4%', '96%', '4%'] }}
        transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
      />
      <p className="label mb-5">Reviewing the change · {seconds}s</p>
      <div className="space-y-3" aria-hidden>
        {[82, 64, 91, 47, 73, 88, 55, 69].map((width, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="h-2.5 w-6 rounded-xs bg-sunken" />
            <div className="skeleton h-2.5" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

const summaries = (page: ReviewSummary[]) => page;

export default function ReviewPage() {
  // Reading the query string needs a Suspense boundary for static rendering.
  return (
    <Suspense>
      <ReviewScreen />
    </Suspense>
  );
}

function ReviewScreen() {
  const query = useSearchParams();
  const requested = query.get('open');
  const [mode, setMode] = useState<'url' | 'diff'>('url');
  const [url, setUrl] = useState(() => query.get('url') ?? '');
  const [diff, setDiff] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  const [added, setAdded] = useState<Set<number>>(new Set());
  const history = usePaged<ReviewSummary[], ReviewSummary>('/reviews', summaries);
  const boards = useBoards();

  const show = (next: Review | null) => {
    setReview(next);
    setFilter('all');
    setAdded(new Set());
  };

  // A link from the overview opens one saved review.
  useEffect(() => {
    if (!requested) return;
    get<Review>(`/reviews/${requested}`)
      .then(setReview)
      .catch((error) => setProblem(errorMessage(error)));
  }, [requested]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = mode === 'url' ? { url: url.trim() } : { diff };
    if (!(mode === 'url' ? url.trim() : diff.trim())) {
      setProblem(mode === 'url' ? 'Paste a pull request link.' : 'Paste a diff.');
      return;
    }
    setBusy(true);
    setProblem('');
    show(null);
    try {
      show(await post<Review>('/reviews', input));
      history.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const open = async (id: string) => {
    setProblem('');
    try {
      show(await get<Review>(`/reviews/${id}`));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/reviews/${id}`);
      if (review?.id === id) show(null);
      history.reload();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const findings = review?.findings.map((finding, index) => ({ ...finding, index })) ?? [];
  const shown = findings.filter((f) => filter === 'all' || f.severity === filter);

  const addToBoard = async (indices: number[]) => {
    if (!review) return;
    const tasks = indices.map((i) => {
      const f = review.findings[i];
      return {
        title: f.title.slice(0, 200),
        description: `${f.explanation}\n\nSuggested fix:\n${f.suggestion}\n\nFrom: ${review.title}, ${f.file} line ${f.line}`.slice(0, 2000),
        priority: PRIORITY[f.severity],
        files: [f.file],
      };
    });
    if (await boards.addTasks('review', tasks)) {
      setAdded((current) => new Set([...current, ...indices]));
    }
  };

  const jump = (index: number) => {
    const target = document.getElementById(`finding-${index}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const verdict = review && VERDICTS[review.verdict];
  const pending = shown.filter((f) => !added.has(f.index)).map((f) => f.index).slice(0, 20);

  return (
    <>
      <PageHeader eyebrow="Code review" title="Review a pull request">
        Findings are checked against the diff itself: anything pointing at a line that is not there is discarded.
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-5">
          <form onSubmit={submit} className="panel space-y-3.5 p-4">
            <Segmented
              label="Input type"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setProblem('');
              }}
              options={[
                { value: 'url', label: 'Pull request' },
                { value: 'diff', label: 'Paste a diff' },
              ]}
            />
            {mode === 'url' ? (
              <Field label="Public pull request link">
                {(p) => (
                  <input {...p} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo/pull/1" className={`${inputClass} h-10 font-mono text-xs`} />
                )}
              </Field>
            ) : (
              <Field label="Output of git diff">
                {(p) => (
                  <textarea {...p} value={diff} onChange={(e) => setDiff(e.target.value)} rows={9} spellCheck={false} placeholder={'--- a/file.js\n+++ b/file.js\n@@ -1 +1 @@'} className={`${inputClass} resize-y whitespace-pre py-2 font-mono text-xs`} />
                )}
              </Field>
            )}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('diff');
                  setDiff(SAMPLE_DIFF);
                  setProblem('');
                }}
                className="text-xs font-semibold text-cobalt underline underline-offset-2"
              >
                Load a flawed sample
              </button>
              <Button type="submit" variant="primary" busy={busy}>
                {!busy && <ScanSearch className="size-4" aria-hidden />}
                Review
              </Button>
            </div>
          </form>

          <section aria-label="Past reviews">
            <h2 className="label mb-2">Past reviews</h2>
            {history.error && <ErrorNote onRetry={history.reload}>{history.error}</ErrorNote>}
            {history.data?.length === 0 && <p className="text-sm text-ink-3">None yet.</p>}
            <ul className="space-y-1.5">
              {history.items.map((item) => (
                <li key={item.id} className={cx('flex items-start gap-1 rounded-md border bg-surface', review?.id === item.id ? 'border-cobalt' : 'border-rule')}>
                  <button onClick={() => open(item.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                    <span className="block truncate text-sm font-medium">{item.title}</span>
                    <span className="font-mono text-[0.6875rem] text-ink-3">
                      {item.findingCount} findings · {timeAgo(item.createdAt)}
                    </span>
                  </button>
                  <button onClick={() => remove(item.id)} aria-label={`Delete review ${item.title}`} className="m-1.5 rounded-sm p-1 text-ink-3 hover:text-bad">
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <LoadMore show={history.hasMore} busy={history.loadingMore} onClick={history.loadMore} />
          </section>
        </div>

        <div className="min-w-0 space-y-4" aria-live="polite">
          {problem && <ErrorNote>{problem}</ErrorNote>}
          {busy && <Reviewing />}
          {!busy && !review && (
            <EmptyState icon={<GitPullRequest />} title="Nothing under review">
              Paste a link to a public pull request, or load the sample to see how findings look.
            </EmptyState>
          )}

          <AnimatePresence mode="wait">
            {review && verdict && (
              <motion.div key={review.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-4">
                <section className="panel marked p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="display text-xl">{review.title}</h2>
                      <p className="mt-1 font-mono text-[0.6875rem] text-ink-3">
                        {review.stats.files} {review.stats.files === 1 ? 'file' : 'files'} · <span className="text-good">+{review.stats.additions}</span>{' '}
                        <span className="text-bad">−{review.stats.deletions}</span> · {duration(review.stats.latencyMs)} · {review.model}
                        {review.sourceUrl && (
                          <a href={review.sourceUrl} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center text-cobalt">
                            Open on GitHub <ArrowUpRight className="size-3" />
                          </a>
                        )}
                      </p>
                    </div>
                    {/* The verdict lands like a rubber stamp. */}
                    <motion.div
                      initial={{ scale: 1.6, rotate: -14, opacity: 0 }}
                      animate={{ scale: 1, rotate: -4, opacity: 1 }}
                      transition={{ delay: 0.25, type: 'spring', stiffness: 320, damping: 18 }}
                      className={cx('flex items-center gap-2 rounded-md border-2 px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider', verdict.style)}
                    >
                      <verdict.icon className="size-4" aria-hidden />
                      {verdict.label}
                    </motion.div>
                  </div>
                  <p className="mt-4 leading-relaxed">{review.summary}</p>
                  {(review.stats.discarded > 0 || review.stats.skipped.length > 0) && (
                    <p className="mt-3 border-t border-rule pt-3 text-xs text-ink-3">
                      {review.stats.discarded > 0 && `${review.stats.discarded} finding(s) discarded because they pointed outside the diff. `}
                      {review.stats.skipped.length > 0 && `Not reviewed: ${review.stats.skipped.slice(0, 6).join(', ')}${review.stats.skipped.length > 6 ? '…' : ''}`}
                    </p>
                  )}
                </section>

                {findings.length > 0 && (
                  <section aria-label="Findings" className="panel">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule p-3">
                      <Segmented
                        label="Filter by severity"
                        value={filter}
                        onChange={setFilter}
                        options={[
                          { value: 'all' as const, label: `All ${findings.length}` },
                          ...SEVERITIES.filter((s) => findings.some((f) => f.severity === s)).map((s) => ({
                            value: s,
                            label: `${s} ${findings.filter((f) => f.severity === s).length}`,
                          })),
                        ]}
                      />
                      <div className="flex items-center gap-2">
                        <BoardPicker boards={boards.boards} value={boards.boardId} onChange={boards.setBoardId} />
                        <Button size="sm" busy={boards.adding} disabled={pending.length === 0} onClick={() => addToBoard(pending)}>
                          <ListPlus className="size-3.5" aria-hidden /> Add {pending.length || ''} to board
                        </Button>
                      </div>
                    </div>
                    <ol>
                      {shown.map((finding, i) => (
                        <motion.li key={findingId(finding, finding.index)} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="border-b border-rule last:border-0">
                          <button onClick={() => jump(finding.index)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-sunken/60">
                            <span className="w-16 shrink-0">
                              <Badge tone={SEVERITY_TONE[finding.severity]}>{finding.severity}</Badge>
                            </span>
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">{finding.title}</span>
                            <span className="hidden shrink-0 font-mono text-[0.6875rem] text-ink-3 sm:block">
                              {finding.file.split('/').at(-1)}:{finding.line}
                            </span>
                          </button>
                        </motion.li>
                      ))}
                    </ol>
                  </section>
                )}

                {review.files.map((file) => (
                  <DiffView
                    key={file.path}
                    file={file}
                    findings={shown.filter((f) => f.file === file.path)}
                    added={added}
                    onAdd={(index) => addToBoard([index])}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </>
  );
}
