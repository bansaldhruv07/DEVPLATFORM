'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { compact } from '@/lib/format';

export interface Series {
  name: string;
  /** A CSS colour, normally one of the validated series tokens. */
  color: string;
}

interface Props {
  title: string;
  data: Array<{ label: string; values: number[] }>;
  series: Series[];
  height?: number;
}

/** Round the axis maximum up to a clean number with at most four steps. */
const axis = (max: number) => {
  if (max <= 4) return { top: 4, step: 1 };
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw && Number.isInteger(s))!;
  return { top: Math.ceil(max / step) * step, step };
};

/** A column with a rounded data end and a square base on the axis. */
const column = (x: number, y: number, width: number, base: number) => {
  const r = Math.min(4, width / 2, base - y);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${base}Z`;
};

const LEFT = 36;
const BOTTOM = 22;
const TOP = 8;

export function BarChart({ title, data, series, height = 200 }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!frame.current) return;
    // A momentary zero width (while hidden) is ignored, so the chart is not rebuilt.
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const { top, step } = axis(Math.max(0, ...data.flatMap((d) => d.values)));
  const plot = height - TOP - BOTTOM;
  const base = TOP + plot;
  const slot = (width - LEFT) / Math.max(data.length, 1);
  const bar = Math.max(1, Math.min(24, (slot * 0.7 - 2 * (series.length - 1)) / series.length));
  const group = bar * series.length + 2 * (series.length - 1);
  const y = (value: number) => base - (value / top) * plot;
  // Label only as many positions as fit without colliding.
  const every = Math.max(1, Math.ceil(54 / Math.max(slot, 1)));
  const active = hover === null ? null : data[hover];

  return (
    <figure>
      {series.length > 1 && (
        <ul className="mb-2 flex gap-4 text-xs text-ink-2">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs" style={{ background: s.color }} aria-hidden />
              {s.name}
            </li>
          ))}
        </ul>
      )}

      <div ref={frame} className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`${title}. The values are listed in the table below.`}>
            {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((tick) => (
              <g key={tick}>
                <line x1={LEFT} x2={width} y1={y(tick)} y2={y(tick)} stroke="var(--rule)" strokeWidth="1" />
                <text x={LEFT - 8} y={y(tick) + 3.5} textAnchor="end" className="fill-ink-3 font-mono text-[10px]">
                  {compact(tick)}
                </text>
              </g>
            ))}

            {data.map((point, i) => {
              const start = LEFT + i * slot + (slot - group) / 2;
              return (
                <g key={`${point.label}-${i}`}>
                  {hover === i && <rect x={LEFT + i * slot} y={TOP} width={slot} height={plot} fill="var(--grid-line)" />}
                  {point.values.map(
                    (value, s) =>
                      value > 0 && (
                        <motion.path
                          key={s}
                          d={column(start + s * (bar + 2), y(value), bar, base)}
                          fill={series[s].color}
                          initial={{ scaleY: 0 }}
                          animate={{ scaleY: 1 }}
                          style={{ originY: 1, transformBox: 'fill-box' }}
                          transition={{ delay: i * 0.012, duration: 0.45 }}
                        />
                      )
                  )}
                  {(data.length - 1 - i) % every === 0 && (
                    <text x={LEFT + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="fill-ink-3 font-mono text-[10px]">
                      {point.label}
                    </text>
                  )}
                  {/* The whole slot is the hover target, which is easier to hit than the bar. */}
                  <rect x={LEFT + i * slot} y={TOP} width={slot} height={plot} fill="transparent" onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
          </svg>
        )}

        {active && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-rule-strong bg-raised px-2.5 py-1.5 text-xs shadow-panel"
            style={{ left: Math.min(Math.max(LEFT + hover! * slot + slot / 2, 70), width - 70) }}
          >
            <p className="label">{active.label}</p>
            {series.map((s, i) => (
              <p key={s.name} className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                <span className="size-2 rounded-xs" style={{ background: s.color }} aria-hidden />
                <strong className="font-mono">{active.values[i].toLocaleString('en')}</strong> {s.name.toLowerCase()}
              </p>
            ))}
          </div>
        )}
      </div>

      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-ink-3 hover:text-ink">View as table</summary>
        <div className="mt-2 max-h-52 overflow-auto">
          <table className="w-full text-left font-mono text-[0.6875rem]">
            <thead>
              <tr className="border-b border-rule-strong">
                <th className="py-1 font-medium">{title}</th>
                {series.map((s) => (
                  <th key={s.name} className="py-1 text-right font-medium">{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((point, i) => (
                <tr key={i} className="border-b border-rule">
                  <td className="py-1">{point.label}</td>
                  {point.values.map((value, s) => (
                    <td key={s} className="py-1 text-right">{value.toLocaleString('en')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
