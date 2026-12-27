'use client';

import { Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowUp, FileCode2, FileSearch, History as HistoryIcon, MessagesSquare, Plus, RotateCw, Square, X } from 'lucide-react';
import { errorMessage, get } from '@/lib/api';
import { useStream } from '@/lib/stream';
import { cx, duration } from '@/lib/format';
import type { AiRun, Conversation, Retrieval } from '@/lib/types';
import { History } from '@/components/ask/History';
import { RepoList } from '@/components/ask/RepoList';
import { SourcePanel } from '@/components/ask/SourcePanel';
import { useIndexes } from '@/components/ask/useIndexes';
import { Button, Dialog, EmptyState, ErrorNote, PageHeader } from '@/components/ui';
import { CopyButton, Markdown } from '@/components/ui/Code';
import { toast } from '@/components/ui/Toaster';

interface Exchange {
  id: number;
  question: string;
  answer: string;
  retrieval?: Retrieval;
  run?: AiRun;
  status: 'working' | 'done' | 'stopped';
}

const STARTERS = [
  'What does this project do, and how is it organised?',
  'Where does execution start?',
  'How are errors handled?',
  'What would you test first, and why?',
];

const isWide = () => window.matchMedia('(min-width: 80rem)').matches;

export default function AskPage() {
  return (
    <Suspense>
      <AskScreen />
    </Suspense>
  );
}

function AskScreen() {
  const query = useSearchParams();
  const requested = query.get('repo');
  const [focusFile, setFocusFile] = useState(query.get('file'));
  const { indexes, loading, error: loadError, reload, add, remove } = useIndexes();
  const [chosen, setChosen] = useState<string | null>(requested);
  const [seen, setSeen] = useState(requested);
  if (requested !== seen) {
    setSeen(requested);
    if (requested) setChosen(requested);
  }
  const [threads, setThreads] = useState<Record<string, Exchange[]>>({});
  /** The saved conversation each repository's thread belongs to, once the server has one. */
  const [saved, setSaved] = useState<Record<string, string | undefined>>({});
  const pending = useRef<string | undefined>(undefined);
  const [history, setHistory] = useState(false);
  const [question, setQuestion] = useState('');
  const [focus, setFocus] = useState<{ exchange: number; source: number | null } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const { start, stop, running, error, setError } = useStream();
  const nextId = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const selected =
    indexes?.find((i) => i.id === chosen) ?? indexes?.find((i) => i.status === 'ready') ?? indexes?.[0];
  const thread = (selected && threads[selected.id]) || [];
  const focused = thread.find((e) => e.id === focus?.exchange) ?? thread.at(-1);

  // Follow the answer as it streams, unless the reader has scrolled up.
  const latest = thread.at(-1)?.answer;
  useEffect(() => {
    if (pinned.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [latest, thread.length]);

  const ask = (text: string) => {
    const value = text.trim();
    if (!selected || selected.status !== 'ready' || value.length < 3 || running) return;

    const indexId = selected.id;
    const id = ++nextId.current;
    pending.current = undefined;

    const update = (change: (e: Exchange) => Exchange) =>
      setThreads((all) => ({
        ...all,
        [indexId]: (all[indexId] ?? []).map((e) => (e.id === id ? change(e) : e)),
      }));

    setThreads((all) => ({
      ...all,
      [indexId]: [...(all[indexId] ?? []), { id, question: value, answer: '', status: 'working' }],
    }));
    setQuestion('');
    setFocus({ exchange: id, source: null });
    pinned.current = true;

    const body = { question: value, conversationId: saved[indexId], focusPath: focusFile ?? undefined };
    void start(`/indexes/${indexId}/ask`, body, (event, data) => {
      if (event === 'retrieval') {
        pending.current = data.conversationId;
        update((e) => ({ ...e, retrieval: data }));
      }
      if (event === 'token') update((e) => ({ ...e, answer: e.answer + data.text }));
      if (event === 'done') {
        setSaved((all) => ({ ...all, [indexId]: data.conversationId }));
        update((e) => ({ ...e, run: data, status: 'done' }));
      }
    }).then(() => update((e) => (e.status === 'working' ? { ...e, status: 'stopped' } : e)));
  };

  /** Stop, keeping the conversation: the server saves whatever had already arrived. */
  const halt = () => {
    const conversation = pending.current;
    if (selected && conversation && thread.at(-1)?.answer) {
      setSaved((all) => ({ ...all, [selected.id]: conversation }));
    }
    stop();
  };

  const reset = () => {
    stop();
    setError('');
    setFocus(null);
  };

  const startNew = () => {
    if (!selected) return;
    reset();
    setThreads((all) => ({ ...all, [selected.id]: [] }));
    setSaved((all) => ({ ...all, [selected.id]: undefined }));
  };

  const openSaved = async (conversationId: string) => {
    try {
      const conversation = await get<Conversation>(`/conversations/${conversationId}`);
      reset();
      setThreads((all) => ({
        ...all,
        [conversation.indexId]: conversation.exchanges.map((e) => ({
          id: ++nextId.current,
          question: e.question,
          answer: e.answer,
          retrieval: e.retrieval,
          run: { model: e.model, latencyMs: e.latencyMs },
          status: e.stopped ? 'stopped' : 'done',
        })),
      }));
      setSaved((all) => ({ ...all, [conversation.indexId]: conversation.id }));
      pinned.current = true;
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  // A link from search names the conversation to open.
  const linked = query.get('conversation');
  const openLinked = useEffectEvent((id: string) => void openSaved(id));
  useEffect(() => {
    if (!linked) return;
    // After this render, as a click would.
    const timer = setTimeout(() => openLinked(linked));
    return () => clearTimeout(timer);
  }, [linked]);

  const cite = (exchange: number, source: number) => {
    setFocus({ exchange, source });
    if (!isWide()) setDrawer(true);
  };

  const evidence = focused?.retrieval ? (
    <SourcePanel
      key={focused.id}
      retrieval={focused.retrieval}
      activeId={focus?.exchange === focused.id ? focus.source : null}
      onActivate={(source) => setFocus({ exchange: focused.id, source })}
    />
  ) : null;

  return (
    <>
      <PageHeader eyebrow="Repository intelligence" title="Ask the codebase">
        Answers come only from the indexed files, and every number links to the lines behind it.
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_24rem]">
        <section aria-label="Repositories" className="lg:max-h-[calc(100dvh-16.5rem)] lg:overflow-y-auto">
          <RepoList
            indexes={indexes}
            loading={loading}
            loadError={loadError}
            selectedId={selected?.id ?? null}
            onSelect={(id) => {
              if (id !== selected?.id) {
                halt();
                setError('');
                setFocus(null);
              }
              setChosen(id);
            }}
            onAdd={add}
            onRemove={remove}
            onRetry={reload}
          />
        </section>

        <section aria-label="Conversation" className="panel marked flex h-[calc(100dvh-16.5rem)] min-h-[28rem] flex-col">
          {selected && (
            <div className="flex items-center justify-end gap-1 border-b border-rule px-2 py-1.5">
              <Button size="sm" variant="ghost" onClick={() => setHistory(true)}>
                <HistoryIcon className="size-3.5" aria-hidden /> History
              </Button>
              <Button size="sm" variant="ghost" onClick={startNew} disabled={thread.length === 0}>
                <Plus className="size-3.5" aria-hidden /> New conversation
              </Button>
            </div>
          )}
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            {thread.length === 0 ? (
              <div className="grid min-h-full place-items-center">
                <div className="w-full max-w-md">
                  <EmptyState
                    icon={<MessagesSquare />}
                    title={
                      !selected
                        ? 'Index a repository to begin'
                        : selected.status === 'ready'
                          ? `Ask about ${selected.repo}`
                          : selected.status === 'failed'
                            ? `Indexing ${selected.repo} failed`
                            : `Indexing ${selected.repo}`
                    }
                  >
                    {!selected
                      ? 'Add any public GitHub repository on the left. Small ones are ready in under a minute.'
                      : selected.status === 'ready'
                        ? 'Name a feature, a file or a behaviour you want to understand.'
                        : selected.status === 'failed'
                          ? 'The reason is shown in the list. Use the circular arrow there to try again.'
                          : 'This page updates by itself when it is ready.'}
                  </EmptyState>
                  {selected?.status === 'ready' && (
                    <div className="mt-4 grid gap-2">
                      {STARTERS.map((text, i) => (
                        <motion.button
                          key={text}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: i * 0.06 }}
                          onClick={() => ask(text)}
                          className="rounded-md border border-rule bg-raised px-3.5 py-2.5 text-left text-sm transition-colors hover:border-cobalt hover:text-cobalt"
                        >
                          {text}
                        </motion.button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <ol className="space-y-8">
                {thread.map((exchange) => (
                  <li key={exchange.id}>
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
                      <p className="max-w-[85%] whitespace-pre-wrap rounded-md rounded-br-xs bg-cobalt px-3.5 py-2.5 text-sm text-cobalt-ink">
                        {exchange.question}
                      </p>
                    </motion.div>

                    <div className="mt-4" aria-live="polite">
                      {exchange.answer ? (
                        <div className={cx(exchange.status === 'working' && 'caret')}>
                          <Markdown
                            citationCount={exchange.retrieval?.sources.length}
                            onCite={(source) => cite(exchange.id, source)}
                          >
                            {exchange.answer}
                          </Markdown>
                        </div>
                      ) : exchange.status === 'working' ? (
                        <div role="status" className="flex items-center gap-3">
                          <span className="relative h-4 w-16 overflow-hidden rounded-xs border border-rule bg-sunken" aria-hidden>
                            <motion.span
                              className="absolute inset-y-0 w-1/3 bg-signal"
                              animate={{ x: ['-100%', '300%'] }}
                              transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
                            />
                          </span>
                          <span className="label">
                            {exchange.retrieval ? 'Reading the sources' : 'Searching the repository'}
                          </span>
                        </div>
                      ) : (
                        <p className="text-sm text-ink-3">No answer was produced.</p>
                      )}

                      {exchange.status === 'stopped' && !running && exchange.id === thread.at(-1)?.id && (
                        <Button size="sm" className="mt-2" onClick={() => ask(exchange.question)}>
                          <RotateCw className="size-3.5" aria-hidden /> Ask again
                        </Button>
                      )}

                      {exchange.status !== 'working' && exchange.answer && (
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule pt-2 font-mono text-[0.6875rem] text-ink-3">
                          {exchange.retrieval && (
                            <button onClick={() => cite(exchange.id, 1)} className="inline-flex items-center gap-1 hover:text-ink">
                              <FileSearch className="size-3.5" /> {exchange.retrieval.sources.length} sources
                            </button>
                          )}
                          {exchange.run?.model && <span>{exchange.run.model}</span>}
                          {exchange.run?.latencyMs && <span>{duration(exchange.run.latencyMs)}</span>}
                          {exchange.status === 'stopped' && <span className="text-warn">stopped early</span>}
                          <CopyButton text={exchange.answer} />
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="border-t border-rule p-3">
            {error && (
              <div className="mb-2">
                <ErrorNote>{error}</ErrorNote>
              </div>
            )}
            {focusFile && (
              <p className="mb-2 inline-flex max-w-full items-center gap-1.5 rounded-sm border border-signal/50 bg-signal-soft py-1 pl-2 pr-1 font-mono text-[0.6875rem] text-signal-text">
                <FileCode2 className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">About {focusFile}</span>
                <button onClick={() => setFocusFile(null)} aria-label="Stop asking about this file" className="rounded-xs p-0.5 hover:bg-signal hover:text-white">
                  <X className="size-3" />
                </button>
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(question);
              }}
              className="flex items-end gap-2 rounded-md border border-rule-strong bg-raised p-1.5 focus-within:border-cobalt focus-within:ring-3 focus-within:ring-cobalt-soft"
            >
              <textarea
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    ask(question);
                  }
                }}
                rows={1}
                maxLength={1000}
                disabled={selected?.status !== 'ready'}
                placeholder={selected?.status === 'ready' ? `Ask about ${selected.owner}/${selected.repo}` : 'Waiting for a ready repository'}
                aria-label="Your question"
                className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-ink-3"
              />
              {running ? (
                <Button onClick={halt} size="sm" className="!h-9">
                  <Square className="size-3.5 fill-current" aria-hidden /> Stop
                </Button>
              ) : (
                <Button type="submit" variant="primary" size="sm" className="!size-9 !px-0" aria-label="Send question" disabled={question.trim().length < 3 || selected?.status !== 'ready'}>
                  <ArrowUp className="size-4" />
                </Button>
              )}
            </form>
          </div>
        </section>

        <aside aria-label="Evidence" className="panel hidden h-[calc(100dvh-16.5rem)] min-h-[28rem] overflow-hidden xl:block">
          {evidence ?? (
            <div className="hatch grid h-full place-items-center p-8 text-center">
              <div>
                <FileSearch className="mx-auto mb-3 size-6 text-ink-3" aria-hidden />
                <p className="text-sm text-ink-2">The code behind each answer appears here.</p>
              </div>
            </div>
          )}
        </aside>
      </div>

      {selected && (
        <History
          open={history}
          onClose={() => setHistory(false)}
          indexId={selected.id}
          current={saved[selected.id]}
          onOpen={(id) => {
            setHistory(false);
            void openSaved(id);
          }}
          onDeleted={(id) => {
            if (saved[selected.id] === id) startNew();
          }}
        />
      )}

      <Dialog open={drawer} onClose={() => setDrawer(false)} title="Evidence" side>
        <div className="-m-5 h-[calc(100dvh-3.6rem)]">{evidence}</div>
      </Dialog>
    </>
  );
}
