'use client';

import { motion } from 'framer-motion';
import { ListPlus } from 'lucide-react';
import { cx } from '@/lib/format';
import type { DiffFile, Finding, Severity } from '@/lib/types';
import { Badge, Button, Tone } from '@/components/ui';
import { Markdown } from '@/components/ui/Code';

export const SEVERITY_TONE: Record<Severity, Tone> = {
  critical: 'bad',
  major: 'signal',
  minor: 'warn',
  nit: 'neutral',
};

export const findingId = (finding: Finding, index: number) => `finding-${index}`;

/** Lines kept on each side of a finding when a file is long. */
const CONTEXT = 6;
const FOLD_OVER = 90;

interface Props {
  file: DiffFile;
  findings: Array<Finding & { index: number }>;
  added: Set<number>;
  onAdd: (index: number) => void;
}

export function DiffView({ file, findings, added, onAdd }: Props) {
  // In long files, show only the neighbourhood of each finding.
  const visible = (() => {
    if (file.lines.length <= FOLD_OVER || findings.length === 0) return null;
    const keep = new Set<number>();
    file.lines.forEach((line, i) => {
      if (line.type === 'hunk') keep.add(i);
      if (findings.some((f) => f.line === line.newLine)) {
        for (let n = i - CONTEXT; n <= i + CONTEXT; n++) keep.add(n);
      }
    });
    return keep;
  })();

  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-rule bg-surface px-3 py-2">
        <h3 className="min-w-0 truncate font-mono text-xs font-semibold" title={file.path}>
          {file.path}
        </h3>
        <span className="shrink-0 font-mono text-[0.6875rem]">
          <span className="text-good">+{file.additions}</span> <span className="text-bad">−{file.deletions}</span>
        </span>
      </div>

      <div className="overflow-x-auto font-mono text-[0.75rem] leading-[1.7]">
        <div className="min-w-max">
          {file.lines.map((line, i) => {
            if (visible && !visible.has(i)) {
              return visible.has(i - 1) ? (
                <div key={i} className="px-3 text-ink-3">
                  ⋯
                </div>
              ) : null;
            }
            const here = findings.filter((f) => f.line === line.newLine);

            return (
              <div key={i}>
                <div
                  className={cx(
                    'flex',
                    line.type === 'add' && 'bg-good-soft/70',
                    line.type === 'del' && 'bg-bad-soft/70',
                    line.type === 'hunk' && 'border-y border-rule bg-sunken text-ink-3',
                    here.length > 0 && '!bg-signal-soft'
                  )}
                >
                  <span aria-hidden className={cx('w-12 shrink-0 select-none border-r pr-2 text-right text-ink-3/70', here.length ? 'border-r-[3px] border-signal' : 'border-rule')}>
                    {line.newLine ?? ''}
                  </span>
                  <span aria-hidden className="w-6 shrink-0 select-none text-center text-ink-3">
                    {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ''}
                  </span>
                  <span className="whitespace-pre pr-6">{line.text || ' '}</span>
                </div>

                {here.map((finding) => (
                  <motion.article
                    key={finding.index}
                    id={findingId(finding, finding.index)}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="sticky left-0 m-2 ml-4 w-[min(40rem,calc(100vw-5rem))] scroll-mt-24 rounded-md border border-signal/60 bg-raised p-3.5 font-sans shadow-panel"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={SEVERITY_TONE[finding.severity]}>{finding.severity}</Badge>
                      <Badge>{finding.category}</Badge>
                      <span className="font-mono text-[0.6875rem] text-ink-3">line {finding.line}</span>
                    </div>
                    <h4 className="mt-2 text-sm font-semibold">{finding.title}</h4>
                    <div className="mt-1 text-sm [&_.prose-doc]:text-[0.8125rem]">
                      <Markdown>{finding.explanation}</Markdown>
                    </div>
                    <div className="mt-2 border-t border-rule pt-2">
                      <p className="label mb-1">Suggested fix</p>
                      <div className="[&_.prose-doc]:text-[0.8125rem]">
                        <Markdown>{finding.suggestion}</Markdown>
                      </div>
                    </div>
                    <div className="mt-2.5 flex justify-end">
                      <Button size="sm" disabled={added.has(finding.index)} onClick={() => onAdd(finding.index)}>
                        <ListPlus className="size-3.5" aria-hidden />
                        {added.has(finding.index) ? 'On the board' : 'Add to board'}
                      </Button>
                    </div>
                  </motion.article>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
