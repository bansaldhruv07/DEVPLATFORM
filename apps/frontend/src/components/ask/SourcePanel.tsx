'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { cx, duration } from '@/lib/format';
import type { Retrieval } from '@/lib/types';
import { Segmented } from '@/components/ui';
import { Code } from '@/components/ui/Code';

const EXPLANATION = {
  vector:
    'This reads like a question, so sources are ordered by meaning. The keyword position of each chunk is shown for comparison.',
  hybrid:
    'This looks like an exact name, so the keyword and meaning rankings were fused by position to order the sources.',
  keyword: 'Only keyword search ran, because embeddings were unavailable.',
};

interface Props {
  retrieval: Retrieval;
  activeId: number | null;
  onActivate: (id: number | null) => void;
}

export function SourcePanel({ retrieval, activeId, onActivate }: Props) {
  const [view, setView] = useState<'sources' | 'trace'>('sources');
  const items = useRef(new Map<number, HTMLLIElement>());

  // Following a citation switches to the code and scrolls it into view.
  const [seen, setSeen] = useState(activeId);
  if (activeId !== seen) {
    setSeen(activeId);
    if (activeId !== null) setView('sources');
  }

  useEffect(() => {
    if (activeId === null || view !== 'sources') return;
    const timer = setTimeout(
      () => items.current.get(activeId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
      120
    );
    return () => clearTimeout(timer);
  }, [activeId, view]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-3 py-2.5">
        <Segmented
          label="Evidence view"
          value={view}
          onChange={setView}
          options={[
            { value: 'sources', label: `Sources (${retrieval.sources.length})` },
            { value: 'trace', label: 'Retrieval trace' },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {view === 'sources' ? (
          <ul className="space-y-2">
            {retrieval.sources.map((source, i) => {
              const open = activeId === source.id;
              return (
                <motion.li
                  key={`${source.path}:${source.startLine}`}
                  ref={(node) => {
                    if (node) items.current.set(source.id, node);
                    else items.current.delete(source.id);
                  }}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className={cx('overflow-hidden rounded-md border bg-surface transition-colors', open ? 'border-signal' : 'border-rule')}
                >
                  <div className="flex items-center gap-2 pr-2">
                    <button
                      onClick={() => onActivate(open ? null : source.id)}
                      aria-expanded={open}
                      className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-2.5 text-left"
                    >
                      <span className={cx('grid size-5 shrink-0 place-items-center rounded-sm border font-mono text-[0.625rem] font-semibold', open ? 'border-signal bg-signal text-white' : 'border-signal/50 bg-signal-soft text-signal-text')}>
                        {source.id}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-xs" title={source.path}>
                          {source.path}
                        </span>
                        <span className="font-mono text-[0.625rem] text-ink-3">
                          lines {source.startLine}–{source.endLine}
                        </span>
                      </span>
                      <ChevronDown className={cx('size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} aria-hidden />
                    </button>
                    <a href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${source.path} on GitHub`} className="rounded-sm p-1 text-ink-3 hover:text-cobalt">
                      <ArrowUpRight className="size-4" />
                    </a>
                  </div>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: 'auto' }}
                        exit={{ height: 0 }}
                        className="overflow-hidden"
                      >
                        <Code code={source.content} language={source.language} startLine={source.startLine} className="max-h-96 border-t border-rule bg-sunken" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ul>
        ) : (
          <div>
            <p className="text-xs leading-relaxed text-ink-2">
              {EXPLANATION[retrieval.strategy]}
            </p>

            <dl className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-md border border-rule bg-rule">
              {[
                ['Searched', `${retrieval.searched}`],
                ['Embed', duration(retrieval.timings.embedMs)],
                ['Rank', duration(retrieval.timings.searchMs)],
              ].map(([label, value]) => (
                <div key={label} className="bg-surface px-2.5 py-2">
                  <dt className="label">{label}</dt>
                  <dd className="mt-0.5 font-mono text-sm">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-[0.6875rem]">
                <thead>
                  <tr className="label border-b border-rule-strong">
                    <th className="py-1.5 pr-2 font-medium">#</th>
                    <th className="py-1.5 pr-2 font-medium">File</th>
                    <th className="py-1.5 pr-2 text-right font-medium" title="Position in keyword search">Words</th>
                    <th className="py-1.5 pr-2 text-right font-medium" title="Position in vector search">Meaning</th>
                    <th className="py-1.5 text-right font-medium" title="Cosine similarity">Cosine</th>
                  </tr>
                </thead>
                <tbody>
                  {retrieval.sources.map((source) => (
                    <tr key={source.id} className="border-b border-rule">
                      <td className="py-1.5 pr-2 text-signal-text">{source.id}</td>
                      <td className="max-w-40 truncate py-1.5 pr-2" title={source.path}>
                        {source.path.split('/').at(-1)}:{source.startLine}
                      </td>
                      <td className="py-1.5 pr-2 text-right">{source.keywordRank ?? '–'}</td>
                      <td className="py-1.5 pr-2 text-right">{source.vectorRank ?? '–'}</td>
                      <td className="py-1.5 text-right">{source.similarity?.toFixed(3) ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
