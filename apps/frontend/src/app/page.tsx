'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, GitPullRequest, ListChecks, MessagesSquare, SquareKanban } from 'lucide-react';
import { DemoButton } from '@/components/marketing/DemoButton';
import { TraceDemo } from '@/components/marketing/TraceDemo';
import { Logo } from '@/components/shell/Logo';
import { ThemeToggle } from '@/components/shell/ThemeToggle';
import { buttonClass } from '@/components/ui';
import { useAuth } from '@/store/auth';

const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-60px' },
};

const FEATURES = [
  {
    icon: MessagesSquare,
    title: 'Ask the codebase',
    body: 'Point it at a public GitHub repository and ask in plain language. Every claim in the answer carries a number that opens the exact lines it came from, pinned to one commit.',
    detail: ['Meaning search, plus exact-name matching', 'Streams as it is written', 'Follow-up questions keep context'],
  },
  {
    icon: GitPullRequest,
    title: 'Review a pull request',
    body: 'Paste a pull request link or a diff. Findings arrive ranked by severity and pinned to lines, and any finding that points at a line the diff does not contain is thrown away.',
    detail: ['Bugs, security and reliability', 'Annotated diff view', 'One click turns a finding into a task'],
  },
  {
    icon: ListChecks,
    title: 'Plan the work',
    body: 'Describe a goal. Get a short list of tasks with acceptance criteria and estimates, grounded in the files of an indexed repository. You choose what reaches the board.',
    detail: ['Structured, validated output', 'Only real file paths', 'Nothing is added without you'],
  },
  {
    icon: SquareKanban,
    title: 'Ship it together',
    body: 'A board that updates for everyone as cards move, shows who is looking, and works with a mouse, a finger or a keyboard.',
    detail: ['Live presence', 'Invite by link', 'Changes are saved first, then broadcast'],
  },
];

const NOTES = [
  ['Access', 'Short-lived tokens in memory, a rotating HTTP-only cookie, revocation on logout, membership checks on every board.'],
  ['Abuse', 'Rate limits, daily AI quotas, an exact CORS allow-list and strict input schemas.'],
  ['Failure', 'Model fallback, paced embedding under rate limits, and keyword search when embeddings are unavailable.'],
  ['Evidence', 'Unit and API tests, a retrieval evaluation, and a page that shows latency and token use per feature.'],
];

export default function LandingPage() {
  const signedIn = useAuth((s) => s.status === 'signedIn');

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Logo />
          <nav aria-label="Site" className="ml-6 hidden gap-6 text-sm font-medium text-ink-2 md:flex">
            <a href="#features" className="hover:text-ink">What it does</a>
            <a href="#engineering" className="hover:text-ink">Engineering</a>
          </nav>
          <div className="flex-1" />
          <ThemeToggle />
          {signedIn ? (
            <Link href="/dashboard" className={buttonClass('primary', 'sm')}>Open workspace</Link>
          ) : (
            <>
              <Link href="/login" className={buttonClass('ghost', 'sm')}>Sign in</Link>
              <Link href="/register" className={`${buttonClass('secondary', 'sm')} max-sm:hidden`}>Create account</Link>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="grid-paper border-b border-rule">
          <div className="mx-auto grid grid-cols-1 max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1.05fr_1fr]">
            <div>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="label mb-5 flex items-center gap-2">
                <span className="size-2 bg-signal" aria-hidden />
                Repository intelligence for developers
              </motion.p>
              <h1 className="display text-[2.625rem] leading-[1.04] sm:text-[3.5rem]">
                {['Ask your codebase.', 'Get answers with'].map((line, i) => (
                  <motion.span
                    key={line}
                    initial={{ opacity: 0, y: 28 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.08 + i * 0.1, duration: 0.55 }}
                    className="block"
                  >
                    {line}
                  </motion.span>
                ))}
                <motion.span
                  initial={{ opacity: 0, y: 28 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.28, duration: 0.55 }}
                  className="relative inline-block text-cobalt"
                >
                  line numbers.
                  <svg viewBox="0 0 300 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full" aria-hidden>
                    <motion.path
                      d="M2 8 H298 M2 3 V12 M298 3 V12"
                      fill="none"
                      strokeWidth="2"
                      className="stroke-signal"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ delay: 0.75, duration: 0.9, ease: 'easeInOut' }}
                    />
                  </svg>
                </motion.span>
              </h1>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.45 }}
                className="mt-8 max-w-lg text-[1.0625rem] leading-relaxed text-ink-2"
              >
                DevPlatform reads a repository, answers questions with cited sources, reviews pull
                requests and turns the findings into work on a shared board.
              </motion.p>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.55 }}
                className="mt-8 flex flex-wrap items-center gap-3"
              >
                {signedIn ? (
                  <Link href="/dashboard" className={buttonClass('primary', 'lg')}>
                    Open workspace <ArrowRight className="size-4" aria-hidden />
                  </Link>
                ) : (
                  <>
                    <DemoButton />
                    <Link href="/register" className={buttonClass('secondary', 'lg')}>Create account</Link>
                  </>
                )}
              </motion.div>
              {!signedIn && <p className="mt-3 text-xs text-ink-3">No sign-up needed. The demo account lasts 24 hours.</p>}
            </div>

            <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.6 }}>
              <TraceDemo />
            </motion.div>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <motion.h2 {...reveal} className="display max-w-xl text-3xl sm:text-4xl">
            From a question to a merged change
          </motion.h2>
          <ol className="mt-12 border-t border-rule">
            {FEATURES.map((feature, i) => (
              <motion.li
                {...reveal}
                key={feature.title}
                className="group grid grid-cols-1 gap-5 border-b border-rule py-9 md:grid-cols-[5rem_1fr_17rem] md:gap-8"
              >
                <div className="flex items-center gap-3 md:block">
                  <span className="label">0{i + 1}</span>
                  <span className="grid size-11 place-items-center rounded-md border border-rule-strong bg-surface text-cobalt transition-all group-hover:-translate-y-0.5 group-hover:border-ink group-hover:shadow-[3px_3px_0_var(--ink)] md:mt-3">
                    <feature.icon className="size-5" aria-hidden />
                  </span>
                </div>
                <div>
                  <h3 className="display text-2xl">{feature.title}</h3>
                  <p className="mt-2 max-w-xl leading-relaxed text-ink-2">{feature.body}</p>
                </div>
                <ul className="space-y-2 text-sm">
                  {feature.detail.map((line) => (
                    <li key={line} className="flex gap-2.5">
                      <span className="mt-[0.5em] h-px w-3 shrink-0 bg-signal" aria-hidden />
                      {line}
                    </li>
                  ))}
                </ul>
              </motion.li>
            ))}
          </ol>
        </section>

        <section id="engineering" className="scroll-mt-20 border-y border-rule bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <motion.div {...reveal}>
              <h2 className="display text-3xl sm:text-4xl">Built to be questioned</h2>
              <p className="mt-3 max-w-xl text-ink-2">
                A model can be wrong, a quota can run out and a stranger can guess an id. The system is designed for all three.
              </p>
            </motion.div>
            <dl className="mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2">
              {NOTES.map(([term, text]) => (
                <motion.div {...reveal} key={term} className="bg-surface p-6">
                  <dt className="label !text-signal-text">{term}</dt>
                  <dd className="mt-2 leading-relaxed">{text}</dd>
                </motion.div>
              ))}
            </dl>
            <p className="mt-6 font-mono text-xs text-ink-3">
              Next.js · React · TypeScript · Express · MongoDB · Redis and BullMQ · Socket.IO · Gemini
            </p>
          </div>
        </section>

        <section className="grid-paper">
          <motion.div {...reveal} className="mx-auto flex max-w-6xl flex-col items-center px-4 py-20 text-center sm:px-6">
            <h2 className="display max-w-lg text-3xl sm:text-4xl">Try it on a repository you know</h2>
            <p className="mt-3 text-ink-2">That is the fastest way to judge whether the answers are right.</p>
            <div className="mt-7">
              {signedIn ? (
                <Link href="/dashboard/ask" className={buttonClass('primary', 'lg')}>Ask a question</Link>
              ) : (
                <DemoButton next="/dashboard/ask" />
              )}
            </div>
          </motion.div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-ink-3 sm:px-6">
          <Logo />
          <a href="https://github.com/bansaldhruv07/DEVPLATFORM" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
            Source on GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
