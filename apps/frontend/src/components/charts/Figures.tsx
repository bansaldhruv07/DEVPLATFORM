'use client';

import { useEffect, useRef } from 'react';
import { animate, motion, useReducedMotion } from 'framer-motion';

/** A number that counts up when it first appears, and from its old value when it changes. */
export function Ticker({ value, format = (n) => Math.round(n).toLocaleString('en') }: { value: number; format?: (n: number) => string }) {
  const node = useRef<HTMLSpanElement>(null);
  const still = useReducedMotion();
  const shown = useRef(0);
  const render = useRef(format);
  useEffect(() => {
    render.current = format;
  });

  useEffect(() => {
    if (!node.current) return;
    if (still) {
      shown.current = value;
      node.current.textContent = render.current(value);
      return;
    }
    const controls = animate(shown.current, value, {
      duration: 0.9,
      ease: 'easeOut',
      onUpdate: (n) => {
        shown.current = n;
        if (node.current) node.current.textContent = render.current(n);
      },
    });
    return () => controls.stop();
  }, [value, still]);

  return <span ref={node}>{format(value)}</span>;
}

export function Stat({ label, children, note, index = 0 }: { label: string; children: React.ReactNode; note?: string; index?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06 }} className="panel p-4">
      <p className="label">{label}</p>
      <p className="display mt-2 text-3xl tabular-nums">{children}</p>
      {note && <p className="mt-1 text-xs text-ink-3">{note}</p>}
    </motion.div>
  );
}

/** A labelled bar showing one value against a maximum. */
export function Meter({ label, value, max, display, delay = 0 }: { label: string; value: number; max: number; display?: string; delay?: number }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-sm">
        <span className="min-w-0 truncate first-letter:uppercase">{label}</span>
        <span className="shrink-0 font-mono text-xs text-ink-2">{display ?? `${value} / ${max}`}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className="h-2 overflow-hidden rounded-xs bg-cobalt-soft">
        <motion.div
          className="h-full rounded-r-[4px] bg-series-1"
          initial={{ width: 0 }}
          animate={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }}
          transition={{ delay, duration: 0.7 }}
        />
      </div>
    </div>
  );
}

const ARC = 2 * Math.PI * 52;

export function ScoreDial({ score, grade }: { score: number; grade: string }) {
  return (
    <div className="relative size-44" role="img" aria-label={`Health score ${score} out of 100, grade ${grade}`}>
      <svg viewBox="0 0 140 140" className="size-full" aria-hidden>
        {/* Dial ticks, like a gauge on a drawing. */}
        {Array.from({ length: 60 }, (_, i) => (
          <line key={i} x1="70" y1="3" x2="70" y2={i % 5 ? 6 : 9} stroke="var(--rule-strong)" strokeWidth="1" transform={`rotate(${i * 6} 70 70)`} />
        ))}
        <circle cx="70" cy="70" r="52" fill="none" stroke="var(--cobalt-soft)" strokeWidth="9" />
        <motion.circle
          cx="70"
          cy="70"
          r="52"
          fill="none"
          stroke="var(--series-1)"
          strokeWidth="9"
          strokeDasharray={ARC}
          initial={{ strokeDashoffset: ARC }}
          animate={{ strokeDashoffset: ARC * (1 - score / 100) }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
          transform="rotate(-90 70 70)"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="display text-4xl tabular-nums">
          <Ticker value={score} />
        </span>
        <span className="label mt-0.5">Grade {grade}</span>
      </div>
    </div>
  );
}
