'use client';

import { memo, useState } from 'react';
import { Highlight, PrismTheme } from 'prism-react-renderer';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { cx } from '@/lib/format';

// Colours come from CSS variables, so highlighting follows the theme.
const theme: PrismTheme = {
  plain: { color: 'var(--ink)' },
  styles: [
    { types: ['comment', 'prolog', 'cdata'], style: { color: 'var(--code-comment)', fontStyle: 'italic' } },
    { types: ['keyword', 'operator', 'tag', 'selector', 'atrule'], style: { color: 'var(--code-keyword)' } },
    { types: ['string', 'char', 'attr-value', 'inserted'], style: { color: 'var(--code-string)' } },
    { types: ['number', 'boolean', 'constant', 'symbol'], style: { color: 'var(--code-number)' } },
    { types: ['function', 'class-name', 'maybe-class-name'], style: { color: 'var(--code-function)' } },
    { types: ['punctuation'], style: { color: 'var(--ink-3)' } },
  ],
};

const ALIASES: Record<string, string> = {
  ts: 'typescript', js: 'javascript', py: 'python', sh: 'bash', yml: 'yaml', 'c++': 'cpp', java: 'clike',
  csharp: 'clike', php: 'clike', ruby: 'clike', c: 'cpp',
};

interface CodeProps {
  code: string;
  language?: string;
  /** Number of the first line; omit to hide line numbers. */
  startLine?: number;
  className?: string;
}

export const Code = memo(function Code({ code, language = 'text', startLine, className }: CodeProps) {
  return (
    <Highlight code={code} language={ALIASES[language] ?? language} theme={theme}>
      {({ tokens, getLineProps, getTokenProps }) => (
        <pre className={cx('overflow-x-auto py-3 font-mono text-[0.75rem] leading-[1.65]', className)}>
          <code className="block min-w-max">
            {tokens.map((line, i) => (
              <span key={i} {...getLineProps({ line })} className="flex px-3">
                {startLine !== undefined && (
                  <span aria-hidden className="mr-4 w-9 shrink-0 select-none text-right text-ink-3/70">
                    {startLine + i}
                  </span>
                )}
                <span className="pr-3">
                  {line.map((token, key) => (
                    <span key={key} {...getTokenProps({ token })} />
                  ))}
                </span>
              </span>
            ))}
          </code>
        </pre>
      )}
    </Highlight>
  );
});

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // The clipboard is unavailable outside secure contexts.
        }
      }}
      className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-ink-3 hover:text-ink"
    >
      {copied ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

interface MarkdownProps {
  children: string;
  /** Turns [1] style references into buttons that reveal the source. */
  onCite?: (id: number) => void;
  citationCount?: number;
}

/**
 * Render model output. react-markdown never injects raw HTML, so a response cannot
 * run scripts in the page. Images are dropped to prevent tracking requests.
 */
export function Markdown({ children, onCite, citationCount = 0 }: MarkdownProps) {
  // Outside code, rewrite [1] and [1, 2] into links that the renderer turns into chips.
  const text = onCite
    ? children
        .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
        .map((part, i) =>
          i % 2
            ? part
            : part.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\](?!\()/g, (all, list: string) => {
                const ids = list.split(',').map(Number);
                return ids.every((id) => id >= 1 && id <= citationCount)
                  ? ids.map((id) => `[${id}](#cite-${id})`).join('')
                  : all;
              })
        )
        .join('')
    : children;

  return (
    <div className="prose-doc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({ href, children: label }) => {
            const cite = href?.startsWith('#cite-') ? Number(href.slice(6)) : null;
            if (cite && onCite) {
              return (
                <button
                  type="button"
                  onClick={() => onCite(cite)}
                  aria-label={`Show source ${cite}`}
                  className="mx-0.5 inline-grid h-[1.15rem] min-w-[1.15rem] -translate-y-px place-items-center rounded-sm border border-signal/50 bg-signal-soft px-1 align-middle font-mono text-[0.625rem] font-semibold text-signal-text transition-colors hover:bg-signal hover:text-white"
                >
                  {cite}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            );
          },
          pre: ({ children: block }) => <>{block}</>,
          code: ({ className, children: content }) => {
            const language = /language-([\w+-]+)/.exec(className ?? '')?.[1];
            const source = String(content ?? '');
            if (!language && !source.includes('\n')) return <code>{content}</code>;
            const trimmed = source.replace(/\n$/, '');
            return (
              <div className="overflow-hidden rounded-md border border-rule bg-sunken">
                <div className="flex items-center justify-between border-b border-rule px-3 py-1">
                  <span className="label">{language ?? 'code'}</span>
                  <CopyButton text={trimmed} />
                </div>
                <Code code={trimmed} language={language} />
              </div>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
