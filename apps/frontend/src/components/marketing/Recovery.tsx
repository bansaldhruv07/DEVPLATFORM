'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { auth, errorMessage } from '@/lib/api';
import { Button, buttonClass, ErrorNote, Field, inputClass } from '@/components/ui';
import { AccountCard } from './AccountCard';

/** The one-time token an email link carries after the "#". */
const linkToken = () => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';

const INCOMPLETE = 'This link is incomplete. Open it again from the email, or ask for a new one.';

const BackToSignIn = () => (
  <p className="mt-6 text-center text-sm text-ink-2">
    <Link href="/login" className="font-semibold text-cobalt underline underline-offset-2">
      Back to sign in
    </Link>
  </p>
);

/** A submit that can fail with a message, and succeeds only once. */
function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await action();
      setDone(true);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return { busy, done, problem, submit };
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [available, setAvailable] = useState(true);
  const form = useSubmit(() => auth.forgotPassword(email.trim()));

  useEffect(() => {
    auth.providers().then((p) => setAvailable(Boolean(p.email))).catch(() => {});
  }, []);

  return (
    <AccountCard title="Forgot your password?" intro="We will email you a link to choose a new one.">
      {!available ? (
        <ErrorNote>Password reset by email is not set up on this server.</ErrorNote>
      ) : form.done ? (
        <p role="status" className="rounded-md border border-rule bg-surface px-3.5 py-3 text-sm">
          If an account uses that address, a link is on its way. It works for 30 minutes.
        </p>
      ) : (
        <form onSubmit={form.submit} className="space-y-4">
          {form.problem && <ErrorNote>{form.problem}</ErrorNote>}
          <Field label="Email">
            {(p) => <input {...p} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} h-11`} />}
          </Field>
          <Button type="submit" variant="primary" size="lg" busy={form.busy} className="w-full">
            Send the link
          </Button>
        </form>
      )}
      <BackToSignIn />
    </AccountCard>
  );
}

export function ResetPassword() {
  const [password, setPassword] = useState('');
  const form = useSubmit(async () => {
    const token = linkToken();
    if (!token) throw new Error(INCOMPLETE);
    await auth.resetPassword(token, password);
    // A full load on purpose: every session has ended, so nothing should stay in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/login?reset=1');
  });

  return (
    <AccountCard title="Choose a new password" intro="This signs you out on every device.">
      <form onSubmit={form.submit} className="space-y-4">
        {form.problem && <ErrorNote>{form.problem}</ErrorNote>}
        <Field label="New password" hint="At least 8 characters">
          {(p) => <input {...p} type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} h-11`} />}
        </Field>
        <Button type="submit" variant="primary" size="lg" busy={form.busy || form.done} className="w-full">
          Save password
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-2">
        <Link href="/forgot-password" className="font-semibold text-cobalt underline underline-offset-2">
          Ask for a new link
        </Link>
      </p>
    </AccountCard>
  );
}

export function VerifyEmail() {
  // A button rather than an automatic request: mail scanners open links by themselves.
  const form = useSubmit(async () => {
    const token = linkToken();
    if (!token) throw new Error(INCOMPLETE);
    await auth.verifyEmail(token);
  });

  return (
    <AccountCard title="Confirm your email" intro="Only continue if you created this account.">
      {form.done ? (
        <>
          <p role="status" className="rounded-md border border-good/40 bg-good-soft px-3.5 py-3 text-sm text-good">
            Your address is confirmed.
          </p>
          <Link href="/dashboard" className={`${buttonClass('primary', 'lg')} mt-4 w-full`}>
            Continue to your workspace
          </Link>
        </>
      ) : (
        <form onSubmit={form.submit} className="space-y-4">
          {form.problem && <ErrorNote>{form.problem}</ErrorNote>}
          <Button type="submit" variant="primary" size="lg" busy={form.busy} className="w-full">
            Confirm my address
          </Button>
        </form>
      )}
    </AccountCard>
  );
}
