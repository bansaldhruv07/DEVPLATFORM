'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, CircleCheck, HeartPulse, OctagonAlert, Sparkle, TriangleAlert } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { compact, shortDate, timeAgo } from '@/lib/format';
import { useStream } from '@/lib/stream';
import type { HealthReport } from '@/lib/types';
import { BarChart } from '@/components/charts/BarChart';
import { Meter, ScoreDial, Stat, Ticker } from '@/components/charts/Figures';
import { Button, EmptyState, ErrorNote, PageHeader, Skeleton, inputClass } from '@/components/ui';
import { Markdown } from '@/components/ui/Code';

const EXAMPLES = ['vercel/next.js', 'expressjs/express', 'pallets/flask'];

const TONES = {
  good: { icon: CircleCheck, color: 'text-good' },
  warn: { icon: TriangleAlert, color: 'text-warn' },
  bad: { icon: OctagonAlert, color: 'text-bad' },
};

export default function RepoHealthPage() {
  const [url, setUrl] = useState('');
  const [report, setReport] = useState<HealthReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [summary, setSummary] = useState('');
  const stream = useStream();

  const analyse = async (value: string) => {
    if (!value.trim() || busy) return;
    setUrl(value);
    setBusy(true);
    setProblem('');
    setReport(null);
    setSummary('');
    stream.stop();
    stream.setError('');
    try {
      setReport(await post<HealthReport>('/repos/health', { url: value }));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const summarise = () => {
    setSummary('');
    void stream.start('/repos/summary', { url: report!.repository.fullName }, (event, data) => {
      if (event === 'token') setSummary((s) => s + data.text);
    });
  };

  return (
    <>
      <PageHeader eyebrow="Due diligence" title="Repository health">
        A transparent score from public GitHub data, before you depend on a project or contribute to it.
      </PageHeader>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void analyse(url);
        }}
        className="panel mb-5 p-4"
      >
        <div className="flex flex-wrap gap-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="owner/repo or GitHub link" aria-label="Repository" className={`${inputClass} h-11 min-w-0 flex-1 font-mono text-sm`} />
          <Button type="submit" variant="primary" size="lg" className="!h-11" busy={busy}>Analyse</Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="label mr-1">Examples</span>
          {EXAMPLES.map((name) => (
            <button key={name} type="button" onClick={() => analyse(name)} className="rounded-sm border border-rule-strong px-2 py-1 font-mono text-[0.6875rem] hover:border-cobalt hover:text-cobalt">
              {name}
            </button>
          ))}
        </div>
      </form>

      {problem && <ErrorNote onRetry={() => analyse(url)}>{problem}</ErrorNote>}
      {busy && (
        <div role="status" aria-label="Analysing" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Skeleton className="h-64" />
          <Skeleton className="h-64 lg:col-span-2" />
          <Skeleton className="h-56 lg:col-span-3" />
        </div>
      )}
      {!busy && !report && !problem && (
        <EmptyState icon={<HeartPulse />} title="Pick a repository">
          You will see its score, commit activity, languages and warning signs.
        </EmptyState>
      )}

      {report && (
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className="panel marked flex flex-col items-center p-5">
            <ScoreDial score={report.health.overall} grade={report.health.grade} />
            <div className="mt-5 w-full space-y-3.5">
              {Object.entries(report.health.breakdown).map(([name, value], i) => (
                <Meter key={name} label={name} value={value} max={25} delay={0.2 + i * 0.1} />
              ))}
            </div>
          </section>

          <section className="panel p-5 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="display break-words text-2xl">{report.repository.fullName}</h2>
                <p className="mt-1 max-w-xl text-sm text-ink-2">{report.repository.description}</p>
              </div>
              <a href={report.repository.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-cobalt">
                GitHub <ArrowUpRight className="size-4" />
              </a>
            </div>
            <p className="mt-2 font-mono text-[0.6875rem] text-ink-3">
              {report.repository.language ?? 'Mixed'} · {report.repository.license ?? 'No licence'} · last push {timeAgo(report.repository.lastPush)}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Stars" index={0}><Ticker value={report.repository.stars} format={compact} /></Stat>
              <Stat label="Forks" index={1}><Ticker value={report.repository.forks} format={compact} /></Stat>
              <Stat label="Contributors" index={2}><Ticker value={report.metrics.contributors} format={compact} /></Stat>
              <Stat label="Open issues" index={3} note="includes pull requests"><Ticker value={report.repository.openIssues} format={compact} /></Stat>
            </div>

            <ul className="mt-4 space-y-2 border-t border-rule pt-4">
              {report.health.insights.map((insight) => {
                const tone = TONES[insight.tone];
                return (
                  <li key={insight.text} className="flex items-start gap-2.5 text-sm">
                    <tone.icon className={`mt-0.5 size-4 shrink-0 ${tone.color}`} aria-label={insight.tone} />
                    {insight.text}
                  </li>
                );
              })}
              {report.health.insights.length === 0 && <li className="text-sm text-ink-3">No warning signs.</li>}
            </ul>
          </section>

          <section className="panel p-5 lg:col-span-2">
            <h3 className="display text-lg">Commits per week</h3>
            <p className="mb-3 text-xs text-ink-3">Last 52 weeks, default branch</p>
            {report.activity.length ? (
              <BarChart
                title="Week"
                series={[{ name: 'Commits', color: 'var(--series-1)' }]}
                data={report.activity.map((w) => ({ label: shortDate(new Date(w.week * 1000).toISOString()), values: [w.commits] }))}
              />
            ) : (
              <p className="hatch rounded-md border border-dashed border-rule-strong p-6 text-center text-sm text-ink-2">
                GitHub is still calculating these statistics. Analyse again in a minute.
              </p>
            )}
          </section>

          <section className="panel p-5">
            <h3 className="display mb-4 text-lg">Languages</h3>
            <div className="space-y-3.5">
              {report.languages.slice(0, 6).map((language, i) => (
                <Meter key={language.name} label={language.name} value={language.share} max={100} display={`${language.share.toFixed(1)}%`} delay={i * 0.08} />
              ))}
              {report.languages.length === 0 && <p className="text-sm text-ink-3">No language data.</p>}
            </div>
          </section>

          <section className="panel p-5 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="display text-lg">AI assessment</h3>
              {stream.running ? (
                <Button size="sm" onClick={stream.stop}>Stop</Button>
              ) : (
                <Button size="sm" variant="primary" onClick={summarise}>
                  <Sparkle className="size-3.5" aria-hidden /> {summary ? 'Write again' : 'Write assessment'}
                </Button>
              )}
            </div>
            {stream.error && <div className="mt-3"><ErrorNote>{stream.error}</ErrorNote></div>}
            {summary || stream.running ? (
              <div className={`mt-3 max-w-3xl ${stream.running ? 'caret' : ''}`} aria-live="polite">
                <Markdown>{summary}</Markdown>
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-2">A short written verdict based on the numbers above and the README.</p>
            )}
          </section>
        </motion.div>
      )}
    </>
  );
}
