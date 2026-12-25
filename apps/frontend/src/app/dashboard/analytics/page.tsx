'use client';

import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { compact, duration, hours, percent, shortDate } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { Insights, STATUS_LABEL } from '@/lib/types';
import { BarChart } from '@/components/charts/BarChart';
import { Meter, Stat, Ticker } from '@/components/charts/Figures';
import { Button, ErrorNote, PageHeader, Skeleton } from '@/components/ui';

const FEATURES: Record<string, string> = {
  ask: 'Ask codebase', review: 'PR review', planner: 'Planner', explain: 'Explain', debug: 'Debug', summary: 'Repo assessment',
};
const ORIGINS = { manual: 'Written by hand', planner: 'From the AI planner', review: 'From code review' };

function Panel({ title, note, children, className = '' }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className={`panel min-w-0 p-5 ${className}`}>
      <h3 className="display text-lg">{title}</h3>
      {note && <p className="mb-3 text-xs text-ink-3">{note}</p>}
      <div className={note ? '' : 'mt-3'}>{children}</div>
    </motion.section>
  );
}

export default function InsightsPage() {
  const { data, error, loading, reload } = useResource<Insights>('/insights');

  return (
    <>
      <PageHeader
        eyebrow="Observability"
        title="Insights"
        actions={<Button size="sm" onClick={reload}><RefreshCw className="size-3.5" aria-hidden /> Refresh</Button>}
      >
        What your team shipped, and what the AI features cost in time, tokens and failures.
      </PageHeader>

      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && (
        <div role="status" aria-label="Loading insights" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
          <Skeleton className="h-72 sm:col-span-2 lg:col-span-4" />
        </div>
      )}

      {data && (
        <div className="space-y-10">
          <section aria-labelledby="ai-heading">
            <h2 id="ai-heading" className="label mb-3 !text-signal-text">AI usage · last {data.days} days</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat label="Requests" note={`Daily limit ${data.ai.dailyLimit}`} index={0}><Ticker value={data.ai.calls} /></Stat>
              <Stat label="Tokens" note={`${compact(data.ai.inputTokens)} in · ${compact(data.ai.outputTokens)} out`} index={1}>
                <Ticker value={data.ai.inputTokens + data.ai.outputTokens} format={compact} />
              </Stat>
              <Stat label="Median latency" note={`95th percentile ${duration(data.ai.p95Ms)}`} index={2}>{duration(data.ai.p50Ms)}</Stat>
              <Stat label="Error rate" note="Failed model calls" index={3}>{data.ai.calls ? `${(data.ai.errorRate * 100).toFixed(1)}%` : '–'}</Stat>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Panel title="Requests per day" note="UTC">
                <BarChart title="Day" series={[{ name: 'Requests', color: 'var(--series-1)' }]} data={data.ai.daily.map((d) => ({ label: shortDate(d.date), values: [d.calls] }))} />
              </Panel>
              <Panel title="Tokens per day" note="Input and output combined">
                <BarChart title="Day" series={[{ name: 'Tokens', color: 'var(--series-1)' }]} data={data.ai.daily.map((d) => ({ label: shortDate(d.date), values: [d.tokens] }))} />
              </Panel>
              <Panel title="By feature" className="lg:col-span-2">
                {data.ai.byFeature.length === 0 ? (
                  <p className="text-sm text-ink-3">No AI requests yet. Ask a question about a repository to see figures here.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[30rem] text-left text-sm">
                      <thead>
                        <tr className="label border-b border-rule-strong">
                          <th className="py-2 font-medium">Feature</th>
                          <th className="py-2 text-right font-medium">Requests</th>
                          <th className="py-2 text-right font-medium">Tokens</th>
                          <th className="py-2 text-right font-medium">Average time</th>
                          <th className="py-2 text-right font-medium">Failures</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs">
                        {data.ai.byFeature.map((row) => (
                          <tr key={row.feature} className="border-b border-rule">
                            <td className="py-2.5 font-sans text-sm">{FEATURES[row.feature] ?? row.feature}</td>
                            <td className="py-2.5 text-right">{row.calls}</td>
                            <td className="py-2.5 text-right">{row.tokens.toLocaleString('en')}</td>
                            <td className="py-2.5 text-right">{duration(row.averageMs)}</td>
                            <td className={`py-2.5 text-right ${row.failures ? 'text-bad' : ''}`}>{row.failures}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </div>
          </section>

          <section aria-labelledby="delivery-heading">
            <h2 id="delivery-heading" className="label mb-3 !text-signal-text">Delivery · all your boards</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat label="Tasks" index={0}><Ticker value={data.tasks.total} /></Stat>
              <Stat label="Completed" index={1}>{percent(data.tasks.completionRate)}</Stat>
              <Stat label="Median cycle time" note="Created to done" index={2}>{hours(data.tasks.medianCycleHours)}</Stat>
              <Stat label="Reviews run" index={3}><Ticker value={data.workspace.reviews} /></Stat>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Panel title="Created and completed" note="Tasks per day, UTC" className="lg:col-span-3">
                <BarChart
                  title="Day"
                  height={220}
                  series={[{ name: 'Created', color: 'var(--series-1)' }, { name: 'Completed', color: 'var(--series-2)' }]}
                  data={data.tasks.daily.map((d) => ({ label: shortDate(d.date), values: [d.created, d.completed] }))}
                />
              </Panel>
              <Panel title="By status">
                <div className="space-y-3.5">
                  {data.tasks.byStatus.map((row, i) => <Meter key={row.key} label={STATUS_LABEL[row.key]} value={row.count} max={data.tasks.total} display={`${row.count}`} delay={i * 0.08} />)}
                </div>
              </Panel>
              <Panel title="By priority">
                <div className="space-y-3.5">
                  {[...data.tasks.byPriority].reverse().map((row, i) => <Meter key={row.key} label={row.key} value={row.count} max={data.tasks.total} display={`${row.count}`} delay={i * 0.08} />)}
                </div>
              </Panel>
              <Panel title="Where tasks come from">
                <div className="space-y-3.5">
                  {data.tasks.byOrigin.map((row, i) => <Meter key={row.key} label={ORIGINS[row.key]} value={row.count} max={data.tasks.total} display={`${row.count}`} delay={i * 0.08} />)}
                </div>
              </Panel>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
