'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, RotateCw, Trash2 } from 'lucide-react';
import { errorMessage } from '@/lib/api';
import { cx } from '@/lib/format';
import type { RepoIndex } from '@/lib/types';
import { Badge, Button, ErrorNote, Skeleton, inputClass } from '@/components/ui';
import { isBusy } from './useIndexes';

const SUGGESTIONS = ['expressjs/cors', 'sindresorhus/p-limit', 'pallets/itsdangerous'];

const stageLabel = (index: RepoIndex) => {
  if (index.waiting) return 'Waiting for AI rate limit';
  if (index.status === 'queued' && index.attempts > 0) return 'Retrying shortly';
  return { queued: 'Queued', fetching: 'Reading files', embedding: 'Embedding', ready: 'Ready', failed: 'Failed' }[
    index.status
  ];
};

interface Props {
  indexes?: RepoIndex[];
  loading: boolean;
  loadError?: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: (url: string) => Promise<RepoIndex>;
  onRemove: (id: string) => void;
  onRetry: () => void;
}

export function RepoList({ indexes, loading, loadError, selectedId, onSelect, onAdd, onRemove, onRetry }: Props) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);

  const add = async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    setProblem('');
    try {
      const index = await onAdd(value);
      setUrl('');
      onSelect(index.id);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add(url);
        }}
        className="flex gap-2"
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="owner/repo or GitHub link"
          aria-label="Repository to index"
          className={`${inputClass} h-10 font-mono text-xs`}
        />
        <Button type="submit" variant="primary" busy={busy} aria-label="Index repository" className="!px-3">
          {!busy && <Plus className="size-4" aria-hidden />}
        </Button>
      </form>

      {problem && <ErrorNote>{problem}</ErrorNote>}
      {loadError && <ErrorNote onRetry={onRetry}>{loadError}</ErrorNote>}
      {loading && <Skeleton className="h-16 w-full" />}

      {indexes?.length === 0 && (
        <div className="rounded-md border border-dashed border-rule-strong p-3">
          <p className="text-xs text-ink-2">Start with a small public repository:</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((name) => (
              <button
                key={name}
                onClick={() => add(name)}
                disabled={busy}
                className="rounded-sm border border-rule-strong px-2 py-1 font-mono text-[0.6875rem] transition-colors hover:border-cobalt hover:text-cobalt disabled:opacity-50"
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}

      <ul className="space-y-1.5">
        <AnimatePresence initial={false}>
          {indexes?.map((index) => {
            const selected = index.id === selectedId;
            return (
              <motion.li
                layout
                key={index.id}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className={cx(
                  'group rounded-md border transition-colors',
                  selected ? 'border-cobalt bg-cobalt-soft' : 'border-rule bg-surface hover:border-rule-strong'
                )}
              >
                <button onClick={() => onSelect(index.id)} aria-pressed={selected} className="w-full px-3 pt-2.5 text-left">
                  <span className="block truncate font-mono text-xs text-ink-3">{index.owner}/</span>
                  <span className="block truncate text-sm font-semibold">{index.repo}</span>
                </button>

                <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1.5">
                  {index.status === 'ready' ? (
                    <span className="font-mono text-[0.6875rem] text-ink-3">
                      {index.fileCount} files · {index.chunkCount} chunks
                    </span>
                  ) : (
                    <Badge tone={index.status === 'failed' ? 'bad' : index.waiting ? 'warn' : 'signal'}>
                      {stageLabel(index)}
                    </Badge>
                  )}
                  <span className="flex items-center gap-1">
                    {confirming === index.id ? (
                      <button
                        onClick={() => onRemove(index.id)}
                        onBlur={() => setConfirming(null)}
                        autoFocus
                        className="rounded-sm bg-bad-soft px-1.5 text-[0.6875rem] font-semibold text-bad"
                      >
                        Remove?
                      </button>
                    ) : (
                      !isBusy(index) && (
                        <>
                          <button onClick={() => add(`${index.owner}/${index.repo}`)} title="Index the latest commit" aria-label={`Re-index ${index.repo}`} className="rounded-sm p-1 text-ink-3 hover:text-cobalt">
                            <RotateCw className="size-3.5" />
                          </button>
                          <button onClick={() => setConfirming(index.id)} title="Remove" aria-label={`Remove ${index.repo}`} className="rounded-sm p-1 text-ink-3 hover:text-bad">
                            <Trash2 className="size-3.5" />
                          </button>
                        </>
                      )
                    )}
                  </span>
                </div>

                {isBusy(index) && (
                  <div
                    role="progressbar"
                    aria-label={`Indexing ${index.repo}`}
                    aria-valuenow={index.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1 overflow-hidden rounded-b-md bg-sunken"
                  >
                    <motion.div className="h-full bg-signal" animate={{ width: `${Math.max(index.progress, 3)}%` }} />
                  </div>
                )}
                {index.error && <p className="border-t border-rule px-3 py-2 text-xs text-bad">{index.error}</p>}
                {index.status === 'ready' && index.embeddedCount < index.chunkCount && (
                  <p className="border-t border-rule px-3 py-2 text-xs text-warn">
                    {index.embeddedCount === 0
                      ? 'Keyword search only: embeddings were unavailable.'
                      : `${index.embeddedCount} of ${index.chunkCount} chunks embedded.`}{' '}
                    Re-index later to finish.
                  </p>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
