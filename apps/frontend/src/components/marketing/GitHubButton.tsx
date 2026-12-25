'use client';

import { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { auth } from '@/lib/api';
import { buttonClass, ErrorNote } from '@/components/ui';

const PROBLEMS: Record<string, string> = {
  expired: 'That GitHub sign-in took too long. Please try again.',
  no_email: 'Your GitHub account has no verified email address.',
  email_taken: 'An account with that email exists. Sign in with your password, then connect GitHub in Settings.',
  failed: 'GitHub sign-in failed. Please try again.',
};

/** Shown only when the server has GitHub sign-in configured. */
export function GitHubButton() {
  const [enabled, setEnabled] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    auth.providers().then((p) => setEnabled(p.github)).catch(() => {});
    const reason = new URLSearchParams(window.location.search).get('github');
    // Reading the address is only possible in the browser, after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (reason) setProblem(PROBLEMS[reason] ?? PROBLEMS.failed);
  }, []);

  return (
    <>
      {problem && <div className="mb-3"><ErrorNote>{problem}</ErrorNote></div>}
      {enabled && (
        // A plain link: the sign-in flow is a series of full page loads.
        <a href="/api/v1/auth/github/start" className={`${buttonClass('secondary', 'lg')} mb-2 w-full`}>
          <GitBranch className="size-4" aria-hidden /> Continue with GitHub
        </a>
      )}
    </>
  );
}
