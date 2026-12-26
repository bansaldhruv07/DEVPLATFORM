'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { auth, errorMessage } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { GitHubButton } from './GitHubButton';
import { Logo } from '@/components/shell/Logo';
import { ThemeToggle } from '@/components/shell/ThemeToggle';
import { Button, ErrorNote, Field, inputClass } from '@/components/ui';
import { DemoButton } from './DemoButton';
import { TraceDemo } from './TraceDemo';

/** Only follow `next` to a path on this site, never to another host. */
const destination = () => {
  if (typeof window === 'undefined') return '/dashboard';
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/dashboard(\/|\?|$)/.test(next) ? next : '/dashboard';
};

const never = () => () => {};
/** True on the way back from choosing a new password. */
const justReset = () => new URLSearchParams(window.location.search).has('reset');

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const registering = mode === 'register';
  const status = useAuth((s) => s.status);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState<Partial<typeof form>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [canReset, setCanReset] = useState(false);
  const reset = useSyncExternalStore(never, justReset, () => false);

  useEffect(() => {
    if (!registering) auth.providers().then((p) => setCanReset(Boolean(p.email))).catch(() => {});
  }, [registering]);

  useEffect(() => {
    if (status === 'signedIn') router.replace(destination());
  }, [status, router]);

  const validate = () => {
    const found: Partial<typeof form> = {};
    if (registering && form.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = 'Enter a valid email address';
    if (registering && form.password.length < 8) found.password = 'Use at least 8 characters';
    if (!form.password) found.password = 'Enter your password';
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem('');
    if (!validate()) return;
    setBusy(true);
    try {
      if (registering) await auth.register(form);
      else await auth.login({ email: form.email, password: form.password });
    } catch (error) {
      setProblem(errorMessage(error));
      setBusy(false);
    }
  };

  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setForm((f) => ({ ...f, [key]: e.target.value }));
      setErrors((current) => ({ ...current, [key]: undefined }));
    },
  });

  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-5 py-5 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </div>

        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="m-auto w-full max-w-sm py-10">
          <h1 className="display text-3xl">{registering ? 'Create your workspace' : 'Welcome back'}</h1>
          <p className="mt-2 text-sm text-ink-2">
            {registering ? 'It takes under a minute.' : 'Sign in to continue where you left off.'}
          </p>

          <form onSubmit={submit} noValidate className="mt-8 space-y-4">
            {problem && <ErrorNote>{problem}</ErrorNote>}
            {reset && !problem && (
              <p role="status" className="rounded-md border border-good/40 bg-good-soft px-3.5 py-3 text-sm text-good">
                Your password was changed. Sign in with the new one.
              </p>
            )}
            {registering && (
              <Field label="Name" error={errors.name}>
                {(p) => <input {...p} {...bind('name')} autoComplete="name" className={`${inputClass} h-11`} />}
              </Field>
            )}
            <Field label="Email" error={errors.email}>
              {(p) => <input {...p} {...bind('email')} type="email" autoComplete="email" className={`${inputClass} h-11`} />}
            </Field>
            <Field label="Password" error={errors.password} hint={registering ? 'At least 8 characters' : undefined}>
              {(p) => (
                <input {...p} {...bind('password')} type="password" autoComplete={registering ? 'new-password' : 'current-password'} className={`${inputClass} h-11`} />
              )}
            </Field>
            {canReset && !registering && (
              <p className="text-right text-sm">
                <Link href="/forgot-password" className="text-cobalt underline underline-offset-2">
                  Forgot your password?
                </Link>
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" busy={busy} className="w-full">
              {registering ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-rule" />
            <span className="label">or</span>
            <span className="h-px flex-1 bg-rule" />
          </div>
          <GitHubButton />
          <DemoButton variant="secondary" className="w-full" />

          <p className="mt-6 text-center text-sm text-ink-2">
            {registering ? 'Already have an account?' : 'New here?'}{' '}
            <Link href={registering ? '/login' : '/register'} className="font-semibold text-cobalt underline underline-offset-2">
              {registering ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </motion.div>
      </div>

      <aside className="grid-paper hidden items-center justify-center border-l border-rule p-12 lg:flex">
        <div className="w-full max-w-lg">
          <TraceDemo />
        </div>
      </aside>
    </div>
  );
}
