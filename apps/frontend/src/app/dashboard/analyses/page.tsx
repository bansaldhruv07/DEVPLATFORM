'use client';

import { Suspense, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bug, Download, FileText, ListPlus, Square, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, errorMessage, get, post } from '@/lib/api';
import { cx, timeAgo } from '@/lib/format';
import { usePaged, useResource } from '@/lib/hooks';
import { useStream } from '@/lib/stream';
import type { Analysis, AnalysisSummary, RepoIndex } from '@/lib/types';
import { BoardPicker } from '@/components/board/BoardPicker';
import { useBoards } from '@/components/board/useBoards';
import { Badge, Button, EmptyState, ErrorNote, Field, LoadMore, PageHeader, Segmented, Skeleton, inputClass } from '@/components/ui';
import { CopyButton, Markdown } from '@/components/ui/Code';
import { toast } from '@/components/ui/Toaster';

const DOCUMENTS = [
  { kind: 'architecture', label: 'Architecture overview' },
  { kind: 'readme', label: 'README' },
  { kind: 'api', label: 'API reference' },
] as const;

const CONFIDENCE = { low: 'warn', medium: 'cobalt', high: 'good' } as const;

const summaries = (page: AnalysisSummary[]) => page;

const download = (name: string, content: string) => {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
};

function IssueResult({ analysis }: { analysis: Analysis }) {
  const boards = useBoards();
  const [added, setAdded] = useState(false);
  const issue = analysis.issue!;

  const addTask = async () => {
    const description = [
      issue.likelyCause,
      issue.steps.length ? `Steps:\n${issue.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
      issue.url ?? '',
    ].filter(Boolean).join('\n\n');
    const ok = await boards.addTasks('planner', [
      {
        title: analysis.title.slice(0, 200),
        description: description.slice(0, 2000),
        files: issue.files.map((f) => f.path),
      },
    ]);
    if (ok) setAdded(true);
  };

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-2 flex items-center gap-2">
          <h3 className="label">Most likely cause</h3>
          <Badge tone={CONFIDENCE[issue.confidence]}>{issue.confidence} confidence</Badge>
        </div>
        <Markdown>{issue.likelyCause}</Markdown>
      </section>

      {issue.files.length > 0 && (
        <section>
          <h3 className="label mb-2">Files to look at</h3>
          <ul className="divide-y divide-rule rounded-md border border-rule">
            {issue.files.map((file) => (
              <li key={file.path} className="px-3 py-2">
                <p className="break-all font-mono text-xs font-semibold">{file.path}</p>
                <p className="text-sm text-ink-2">{file.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {[['Steps', issue.steps], ['Risks', issue.risks]].map(([title, items]) =>
        (items as string[]).length > 0 ? (
          <section key={title as string}>
            <h3 className="label mb-2">{title as string}</h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
              {(items as string[]).map((item) => <li key={item}>{item}</li>)}
            </ol>
          </section>
        ) : null
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-4">
        <BoardPicker boards={boards.boards} value={boards.boardId} onChange={boards.setBoardId} />
        <Button size="sm" variant="primary" busy={boards.adding} disabled={added} onClick={addTask}>
          <ListPlus className="size-3.5" aria-hidden /> {added ? 'On the board' : 'Add as a task'}
        </Button>
        {issue.url && (
          <a href={issue.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-cobalt underline underline-offset-2">
            View the issue
          </a>
        )}
      </div>
    </div>
  );
}

export default function AnalysesPage() {
  // Reading the query string needs a Suspense boundary for static rendering.
  return (
    <Suspense>
      <AnalysesScreen />
    </Suspense>
  );
}

function AnalysesScreen() {
  const requested = useSearchParams().get('open');
  const indexes = useResource<RepoIndex[]>('/indexes');
  const history = usePaged<AnalysisSummary[], AnalysisSummary>('/analyses', summaries);
  const ready = indexes.data?.filter((i) => i.status === 'ready') ?? [];
  const [chosen, setChosen] = useState('');
  const indexId = chosen || ready[0]?.id || '';
  const [mode, setMode] = useState<'document' | 'issue'>('document');
  const [kind, setKind] = useState<(typeof DOCUMENTS)[number]['kind']>('architecture');
  const [issueText, setIssueText] = useState('');
  const [open, setOpen] = useState<Analysis | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const stream = useStream();

  // A link from the overview opens one saved analysis.
  useEffect(() => {
    if (!requested) return;
    get<Analysis>(`/analyses/${requested}`)
      .then(setOpen)
      .catch((error) => setProblem(errorMessage(error)));
  }, [requested]);

  const show = async (id: string) => {
    setProblem('');
    stream.setError('');
    try {
      setDraft(null);
      setOpen(await get<Analysis>(`/analyses/${id}`));
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };

  const writeDocument = () => {
    setOpen(null);
    setDraft('');
    setProblem('');
    void stream.start(`/analyses/documents/${indexId}`, { kind }, (event, data) => {
      if (event === 'token') setDraft((d) => (d ?? '') + data.text);
      if (event === 'done') {
        history.reload();
        void show(data.id);
      }
    });
  };

  const analyseIssue = async () => {
    const value = issueText.trim();
    if (value.length < 15) return setProblem('Paste an issue link, or describe the problem in a sentence.');
    setBusy(true);
    setProblem('');
    setOpen(null);
    setDraft(null);
    try {
      const isLink = /^https?:\/\/(www\.)?github\.com\/\S+\/issues\/\d+/.test(value);
      setOpen(await post<Analysis>(`/analyses/issues/${indexId}`, isLink ? { url: value } : { text: value }));
      history.reload();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/analyses/${id}`);
      if (open?.id === id) setOpen(null);
      history.reload();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const content = open?.kind !== 'issue' ? (draft ?? open?.content ?? '') : '';

  return (
    <>
      <PageHeader eyebrow="Repository intelligence" title="Analyses">
        Write documentation from the code, or find where a problem most likely lives.
      </PageHeader>

      {indexes.loading && <Skeleton className="h-64" />}
      {indexes.data && ready.length === 0 && (
        <EmptyState
          icon={<FileText />}
          title="Index a repository first"
          action={<Link href="/dashboard/ask" className="font-semibold text-cobalt underline underline-offset-2">Go to Ask codebase</Link>}
        >
          Analyses read the indexed code.
        </EmptyState>
      )}

      {ready.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[21rem_minmax(0,1fr)]">
          <div className="space-y-5">
            <div className="panel space-y-3.5 p-4">
              <Field label="Repository">
                {(p) => (
                  <select {...p} value={indexId} onChange={(e) => setChosen(e.target.value)} className={`${inputClass} h-10 font-mono text-xs`}>
                    {ready.map((i) => <option key={i.id} value={i.id}>{i.owner}/{i.repo}</option>)}
                  </select>
                )}
              </Field>
              <Segmented
                label="Type of analysis"
                value={mode}
                onChange={(next) => { setMode(next); setProblem(''); }}
                options={[
                  { value: 'document', label: <><FileText className="size-3.5" aria-hidden /> Document</> },
                  { value: 'issue', label: <><Bug className="size-3.5" aria-hidden /> Issue</> },
                ]}
              />
              {mode === 'document' ? (
                <>
                  <Field label="Write">
                    {(p) => (
                      <select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={`${inputClass} h-10`}>
                        {DOCUMENTS.map((d) => <option key={d.kind} value={d.kind}>{d.label}</option>)}
                      </select>
                    )}
                  </Field>
                  {stream.running ? (
                    <Button className="w-full" onClick={stream.stop}><Square className="size-3.5 fill-current" aria-hidden /> Stop</Button>
                  ) : (
                    <Button variant="primary" className="w-full" onClick={writeDocument}>Write it</Button>
                  )}
                </>
              ) : (
                <>
                  <Field label="Issue link or description">
                    {(p) => <textarea {...p} value={issueText} onChange={(e) => setIssueText(e.target.value)} rows={5} maxLength={6000} className={`${inputClass} resize-y py-2`} />}
                  </Field>
                  <Button variant="primary" className="w-full" busy={busy} onClick={analyseIssue}>Analyse</Button>
                </>
              )}
            </div>

            <section aria-label="Saved analyses">
              <h2 className="label mb-2">Saved</h2>
              {history.error && <ErrorNote onRetry={history.reload}>{history.error}</ErrorNote>}
              {history.data?.length === 0 && <p className="text-sm text-ink-3">Nothing yet.</p>}
              <ul className="space-y-1.5">
                {history.items.map((item) => (
                  <li key={item.id} className={cx('flex items-start gap-1 rounded-md border bg-surface', open?.id === item.id ? 'border-cobalt' : 'border-rule')}>
                    <button onClick={() => show(item.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                      <span className="block truncate text-sm font-medium">{item.title}</span>
                      <span className="block truncate font-mono text-[0.6875rem] text-ink-3">{item.repository} · {timeAgo(item.createdAt)}</span>
                    </button>
                    <button onClick={() => remove(item.id)} aria-label={`Delete ${item.title}`} className="m-1.5 rounded-sm p-1 text-ink-3 hover:text-bad">
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <LoadMore show={history.hasMore} busy={history.loadingMore} onClick={history.loadMore} />
            </section>
          </div>

          <div className="min-w-0 space-y-4" aria-live="polite">
            {(problem || stream.error) && <ErrorNote>{problem || stream.error}</ErrorNote>}
            {busy && <div role="status" aria-label="Analysing" className="panel space-y-3 p-6"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3" /><Skeleton className="h-3 w-4/5" /></div>}
            {!busy && !open && draft === null && (
              <EmptyState icon={<FileText />} title="Nothing open">
                Choose what to write or describe an issue. Results are saved here.
              </EmptyState>
            )}

            {(open || draft !== null) && (
              <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel marked">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3">
                  <div className="min-w-0">
                    <h2 className="display truncate text-lg">{open?.title ?? 'Writing…'}</h2>
                    {open && <p className="font-mono text-[0.6875rem] text-ink-3">{open.repository} at {open.commitSha?.slice(0, 7)} · {open.model}</p>}
                  </div>
                  {content && !stream.running && (
                    <span className="flex items-center gap-3">
                      <CopyButton text={content} />
                      <button onClick={() => download(`${(open?.title ?? 'document').replace(/\W+/g, '-')}.md`, content)} className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-ink-3 hover:text-ink">
                        <Download className="size-3.5" /> .md
                      </button>
                    </span>
                  )}
                </header>
                <div className="p-5">
                  {open?.kind === 'issue' ? (
                    <IssueResult key={open.id} analysis={open} />
                  ) : content ? (
                    <div className={cx('max-w-3xl', stream.running && 'caret')}><Markdown>{content}</Markdown></div>
                  ) : (
                    <div role="status" aria-label="Reading the code" className="space-y-3"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3" /><Skeleton className="h-3 w-4/5" /></div>
                  )}
                  {open && open.sources.length > 0 && (
                    <details className="mt-5 border-t border-rule pt-3 text-xs">
                      <summary className="cursor-pointer text-ink-3">Based on {open.sources.length} parts of the code</summary>
                      <ul className="mt-2 space-y-0.5 font-mono text-[0.6875rem] text-ink-2">
                        {open.sources.map((s) => <li key={`${s.path}:${s.startLine}`}>{s.path} · lines {s.startLine}–{s.endLine}</li>)}
                      </ul>
                    </details>
                  )}
                </div>
              </motion.article>
            )}
          </div>
        </div>
      )}
    </>
  );
}
