'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cx } from '@/lib/format';

/**
 * A scripted illustration of one question moving through the real pipeline.
 * The file names describe this project; it is labelled as an illustration.
 */
// A short query naming an identifier, which is when the two rankings are fused.
const QUESTION = 'where is tokenVersion bumped?';

const CANDIDATES = [
  { file: 'routes/auth.ts', keyword: 2, vector: 1 },
  { file: 'services/tokens.ts', keyword: 4, vector: 2 },
  { file: 'models/User.ts', keyword: 1, vector: 5 },
  { file: 'middleware/auth.ts', keyword: 3, vector: 4 },
];

const ANSWER: Array<{ text: string; cite?: number }> = [
  { text: 'Logging out increments the account’s token version', cite: 1 },
  { text: '. Each refresh token carries the version it was issued with', cite: 2 },
  { text: ', so every older token stops working', cite: 3 },
  { text: '.' },
];

const countWords = (parts: typeof ANSWER) =>
  parts.reduce((sum, part) => sum + part.text.split(' ').length, 0);
const WORDS = countWords(ANSWER);
// Each part of the answer, with the position of its first word.
const PARTS = ANSWER.map((part, i) => ({
  ...part,
  tokens: part.text.split(' '),
  start: countWords(ANSWER.slice(0, i)),
}));
// Stages: typing the question, ranking, fusing, answering, holding.
const STAGE_MS = [1700, 1500, 1500, 2600, 4200];

export function TraceDemo() {
  const still = useReducedMotion();
  const [stage, setStage] = useState(0);
  const [typed, setTyped] = useState(0);
  const [words, setWords] = useState(0);
  const shown = still ? 4 : stage;

  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => {
      if (stage === STAGE_MS.length - 1) {
        setTyped(0);
        setWords(0);
      }
      setStage((s) => (s + 1) % STAGE_MS.length);
    }, STAGE_MS[stage]);
    return () => clearTimeout(timer);
  }, [stage, still]);

  useEffect(() => {
    if (still || stage !== 0) return;
    const timer = setInterval(() => setTyped((n) => Math.min(n + 1, QUESTION.length)), 32);
    return () => clearInterval(timer);
  }, [stage, still]);

  useEffect(() => {
    if (still || stage !== 3) return;
    const timer = setInterval(() => setWords((n) => Math.min(n + 1, WORDS)), 90);
    return () => clearInterval(timer);
  }, [stage, still]);

  const fused = shown >= 2;
  const rows = fused
    ? [...CANDIDATES].sort(
        (a, b) => 1 / (60 + b.keyword) + 1 / (60 + b.vector) - (1 / (60 + a.keyword) + 1 / (60 + a.vector))
      )
    : CANDIDATES;
  const visibleWords = shown === 3 && !still ? words : shown > 3 ? WORDS : 0;

  return (
    <figure className="panel marked shadow-panel">
      <figcaption className="flex items-center justify-between border-b border-rule px-4 py-2.5">
        <span className="label">Illustration · how an answer is built</span>
        <span className="flex gap-1" aria-hidden>
          {STAGE_MS.slice(0, 4).map((_, i) => (
            <span key={i} className={cx('h-1 w-5 rounded-full transition-colors duration-300', shown >= i ? 'bg-signal' : 'bg-rule')} />
          ))}
        </span>
      </figcaption>

      <div className="p-4 sm:p-5">
        <p className="min-h-11 rounded-md border border-rule bg-sunken px-3 py-2.5 font-mono text-[0.8125rem]">
          <span className={cx(shown === 0 && 'caret')}>{shown === 0 ? QUESTION.slice(0, typed) : QUESTION}</span>
        </p>

        <table className="mt-4 w-full text-left">
          <thead>
            <tr className="label border-b border-rule">
              <th className="pb-1.5 font-medium">Chunk</th>
              <th className="w-16 pb-1.5 text-right font-medium">Words</th>
              <th className="w-16 pb-1.5 text-right font-medium">Meaning</th>
              <th className="w-14 pb-1.5 text-right font-medium">Cite</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <motion.tr
                layout
                key={row.file}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                className="border-b border-rule/70 font-mono text-xs"
              >
                <td className="py-2">{row.file}</td>
                {[row.keyword, row.vector].map((rank, column) => (
                  <td key={column} className="py-2 text-right text-ink-2">
                    <motion.span animate={{ opacity: shown >= 1 ? 1 : 0 }} transition={{ delay: shown === 1 ? i * 0.12 + column * 0.25 : 0 }}>
                      #{rank}
                    </motion.span>
                  </td>
                ))}
                <td className="py-1 text-right">
                  <AnimatePresence>
                    {fused && i < 3 && (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        exit={{ scale: 0 }}
                        transition={{ delay: 0.35 + i * 0.12, type: 'spring', stiffness: 500, damping: 24 }}
                        className="inline-grid size-5 place-items-center rounded-sm border border-signal/50 bg-signal-soft text-[0.625rem] font-semibold text-signal-text"
                      >
                        {i + 1}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </td>
              </motion.tr>
            ))}
          </tbody>
        </table>

        {/* The full answer reserves the space, so the panel never jumps. */}
        <div className="relative mt-4 text-[0.9375rem] leading-relaxed">
          <p aria-hidden={shown < 3}>
            {PARTS.map(({ tokens, start, cite }) => (
              <span key={start}>
                {tokens.map((word, n) => (
                  <span key={n} className={cx('transition-opacity duration-200', start + n < visibleWords ? 'opacity-100' : 'opacity-0')}>
                    {n > 0 && ' '}
                    {word}
                  </span>
                ))}
                {cite && (
                  <span
                    className={cx(
                      'ml-1 inline-grid size-[1.15rem] -translate-y-px place-items-center rounded-sm border border-signal/50 bg-signal-soft align-middle font-mono text-[0.625rem] font-semibold text-signal-text transition-opacity',
                      start + tokens.length <= visibleWords ? 'opacity-100' : 'opacity-0'
                    )}
                  >
                    {cite}
                  </span>
                )}
              </span>
            ))}
          </p>
        </div>
      </div>
    </figure>
  );
}
