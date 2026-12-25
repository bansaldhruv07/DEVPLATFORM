'use client';

import { useRef, useState } from 'react';
import { Bug, Code2, Square } from 'lucide-react';
import { duration } from '@/lib/format';
import { useStream } from '@/lib/stream';
import type { AiRun } from '@/lib/types';
import { Button, EmptyState, ErrorNote, Field, PageHeader, Segmented, inputClass } from '@/components/ui';
import { CopyButton, Markdown } from '@/components/ui/Code';

const LANGUAGES = ['typescript', 'javascript', 'python', 'java', 'c++', 'go', 'rust', 'php', 'ruby', 'swift', 'sql'];

const EXAMPLES = {
  explain: {
    code: `function debounce(fn, delay) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}`,
    error: '',
  },
  debug: {
    code: `const users = [{ name: 'Ada' }, { name: 'Linus' }];

for (let i = 0; i <= users.length; i++) {
  console.log(users[i].name.toUpperCase());
}`,
    error: "TypeError: Cannot read properties of undefined (reading 'name')",
  },
};

export default function ExplainPage() {
  const [mode, setMode] = useState<'explain' | 'debug'>('explain');
  const [language, setLanguage] = useState('typescript');
  const [code, setCode] = useState('');
  const [failure, setFailure] = useState('');
  const [answer, setAnswer] = useState('');
  const [run, setRun] = useState<AiRun | null>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const stream = useStream();

  const lines = code.split('\n').length;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return stream.setError('Paste some code first.');
    if (mode === 'debug' && !failure.trim()) return stream.setError('Paste the error message.');
    setAnswer('');
    setRun(null);
    void stream.start(
      `/code/${mode}`,
      mode === 'debug' ? { code, language, error: failure } : { code, language },
      (name, data) => {
        if (name === 'token') setAnswer((a) => a + data.text);
        if (name === 'done') setRun(data);
      }
    );
  };

  return (
    <>
      <PageHeader eyebrow="Code assistant" title="Explain and debug">
        Paste a snippet and read the answer as it is written.
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form onSubmit={submit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Task"
              value={mode}
              onChange={(next) => {
                stream.stop();
                stream.setError('');
                setMode(next);
                setAnswer('');
                setRun(null);
              }}
              options={[
                { value: 'explain', label: <><Code2 className="size-3.5" aria-hidden /> Explain</> },
                { value: 'debug', label: <><Bug className="size-3.5" aria-hidden /> Debug</> },
              ]}
            />
            <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language" className={`${inputClass} h-9 !w-40 font-mono text-xs`}>
              {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
            </select>
          </div>

          <div className="panel marked overflow-hidden">
            <div className="flex items-center justify-between border-b border-rule px-3 py-2">
              <span className="label">{lines} {lines === 1 ? 'line' : 'lines'} · {code.length.toLocaleString('en')} / 20,000</span>
              <button
                type="button"
                onClick={() => {
                  setCode(EXAMPLES[mode].code);
                  setFailure(EXAMPLES[mode].error);
                  setLanguage('javascript');
                  stream.setError('');
                }}
                className="text-xs font-semibold text-cobalt underline underline-offset-2"
              >
                Load example
              </button>
            </div>
            <div className="flex h-80 bg-sunken font-mono text-[0.8125rem] leading-6">
              <pre ref={gutter} aria-hidden className="w-12 shrink-0 select-none overflow-hidden border-r border-rule py-3 pr-2 text-right text-ink-3">
                {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
              </pre>
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onScroll={(e) => gutter.current && (gutter.current.scrollTop = e.currentTarget.scrollTop)}
                maxLength={20_000}
                wrap="off"
                spellCheck={false}
                aria-label="Code"
                placeholder={`Paste your ${language} here`}
                className="min-w-0 flex-1 resize-none overflow-auto whitespace-pre bg-transparent px-3 py-3 outline-none placeholder:text-ink-3"
              />
            </div>
          </div>

          {mode === 'debug' && (
            <Field label="Error message">
              {(p) => <textarea {...p} value={failure} onChange={(e) => setFailure(e.target.value)} maxLength={5000} rows={3} spellCheck={false} className={`${inputClass} resize-y py-2 font-mono text-xs !text-bad`} />}
            </Field>
          )}
          {stream.error && <ErrorNote>{stream.error}</ErrorNote>}

          {stream.running ? (
            <Button onClick={stream.stop} size="lg" className="w-full"><Square className="size-3.5 fill-current" aria-hidden /> Stop</Button>
          ) : (
            <Button type="submit" variant="primary" size="lg" className="w-full">
              {mode === 'explain' ? 'Explain this code' : 'Find the bug'}
            </Button>
          )}
        </form>

        <section aria-label="Answer" aria-live="polite" className="panel flex min-h-[28rem] flex-col lg:max-h-[calc(100dvh-13rem)]">
          <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
            <span className="label">{mode === 'explain' ? 'Explanation' : 'Diagnosis'}</span>
            {answer && !stream.running && <CopyButton text={answer} />}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {answer ? (
              <div className={stream.running ? 'caret' : ''}><Markdown>{answer}</Markdown></div>
            ) : stream.running ? (
              <div role="status" aria-label="Thinking" className="space-y-3">
                {[70, 92, 84, 60, 88, 45].map((w) => <div key={w} className="skeleton h-3" style={{ width: `${w}%` }} />)}
              </div>
            ) : (
              <EmptyState icon={mode === 'explain' ? <Code2 /> : <Bug />} title="Waiting for code">
                {mode === 'explain' ? 'What it does, how it works and what could go wrong.' : 'The root cause, a fixed version and how to avoid it.'}
              </EmptyState>
            )}
          </div>
          {run?.model && (
            <p className="border-t border-rule px-4 py-2 font-mono text-[0.6875rem] text-ink-3">
              {run.model} · {duration(run.latencyMs)} · {((run.usage?.inputTokens ?? 0) + (run.usage?.outputTokens ?? 0)).toLocaleString('en')} tokens
            </p>
          )}
        </section>
      </div>
    </>
  );
}
