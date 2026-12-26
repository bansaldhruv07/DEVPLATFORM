'use client';

import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { api, auth, errorMessage } from '@/lib/api';
import { shortDate, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { setTheme, storedTheme, ThemeChoice } from '@/lib/theme';
import { device } from '@/lib/device';
import { useAuth } from '@/store/auth';
import { Badge, Button, buttonClass, Dialog, ErrorNote, Field, PageHeader, Segmented, Skeleton, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

interface Profile {
  id: string;
  name: string;
  email: string;
  isDemo: boolean;
  hasPassword: boolean;
  emailVerified: boolean;
  githubLogin: string | null;
  createdAt: string;
  mutedNotifications: string[];
}

interface SessionRow {
  id: string;
  userAgent: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

/** A settings group: what it is on the left, its controls on the right. */
function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="grid grid-cols-1 gap-4 border-b border-rule py-8 last:border-0 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
      <div>
        <h2 className="display text-lg">{title}</h2>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
      </div>
      <div className="max-w-xl min-w-0">{children}</div>
    </section>
  );
}

function ProfileForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState(profile.name);
  const [saved, setSaved] = useState(profile.name);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== saved && name.trim().length >= 2;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed) return;
    setBusy(true);
    try {
      await api.patch('/account', { name: name.trim() });
      const { user, accessToken, signIn } = useAuth.getState();
      signIn({ ...user!, name: name.trim() }, accessToken!);
      setSaved(name.trim());
      toast.success('Name saved.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <Field label="Name">
        {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={50} className={`${inputClass} h-10`} />}
      </Field>
      <Field label="Email" hint={profile.isDemo ? 'Demo account. It is removed 24 hours after it was made.' : `Member since ${shortDate(profile.createdAt)}`}>
        {(p) => <input {...p} value={profile.email} readOnly className={`${inputClass} h-10 text-ink-3`} />}
      </Field>
      <Button type="submit" busy={busy} disabled={!changed}>Save name</Button>
    </form>
  );
}

function EmailStatus({ verified }: { verified: boolean }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  if (verified) {
    return (
      <p className="mt-4">
        <Badge tone="good">email confirmed</Badge>
      </p>
    );
  }

  const send = async () => {
    setBusy(true);
    try {
      await api.post('/auth/email/resend');
      setSent(true);
      toast.success('Confirmation link sent.');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/40 bg-warn-soft px-3.5 py-3">
      <p className="text-sm">{sent ? 'Check your inbox for the link.' : 'Your email address is not confirmed.'}</p>
      <Button size="sm" busy={busy} disabled={sent} onClick={send}>Send confirmation link</Button>
    </div>
  );
}

function Appearance() {
  const [theme, setChoice] = useState<ThemeChoice>(storedTheme);
  return (
    <Segmented
      label="Theme"
      value={theme}
      onChange={(next) => {
        setChoice(next);
        setTheme(next);
      }}
      options={[
        { value: 'system', label: <><Monitor className="size-3.5" aria-hidden /> System</> },
        { value: 'light', label: <><Sun className="size-3.5" aria-hidden /> Light</> },
        { value: 'dark', label: <><Moon className="size-3.5" aria-hidden /> Dark</> },
      ]}
    />
  );
}

const NOTIFICATIONS = [
  { category: 'jobs', label: 'Indexing finished or failed' },
  { category: 'analyses', label: 'A review or issue analysis finished after you left the page' },
  { category: 'tasks', label: 'Someone assigned you a task' },
  { category: 'projects', label: 'Someone joined your project' },
  { category: 'repositories', label: 'A connected repository changed on GitHub' },
];

function NotificationChoices({ initial }: { initial: string[] }) {
  const [muted, setMuted] = useState(initial);
  const [busy, setBusy] = useState(false);

  const toggle = async (category: string) => {
    const before = muted;
    const next = before.includes(category) ? before.filter((c) => c !== category) : [...before, category];
    setMuted(next);
    setBusy(true);
    try {
      await api.put('/account/notifications', { muted: next });
    } catch (error) {
      setMuted(before);
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
      {NOTIFICATIONS.map(({ category, label }) => (
        <li key={category}>
          <label className="flex cursor-pointer items-center gap-3 px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              checked={!muted.includes(category)}
              disabled={busy}
              onChange={() => toggle(category)}
              className="size-4 accent-cobalt"
            />
            {label}
          </label>
        </li>
      ))}
    </ul>
  );
}

function PasswordForm({ hasPassword, onSaved }: { hasPassword: boolean; onSaved: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next.length < 8) return setProblem('Use at least 8 characters.');
    setBusy(true);
    setProblem('');
    try {
      await api.post('/account/password', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      toast.success('Password changed. Other devices have been signed out.');
      onSaved();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {hasPassword && (
        <Field label="Current password">
          {(p) => <input {...p} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={`${inputClass} h-10`} />}
        </Field>
      )}
      <Field label="New password" hint="At least 8 characters">
        {(p) => <input {...p} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} maxLength={72} className={`${inputClass} h-10`} />}
      </Field>
      <Button type="submit" busy={busy} disabled={(hasPassword && !current) || !next}>{hasPassword ? 'Change password' : 'Set password'}</Button>
    </form>
  );
}

function Sessions() {
  const { data, error, loading, reload } = useResource<SessionRow[]>('/auth/sessions');

  const end = async (id: string) => {
    try {
      await api.delete(`/auth/sessions/${id}`);
      toast.success('That device has been signed out.');
      reload();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  const endAll = async () => {
    try {
      await api.post('/auth/logout-all');
      // A full load on purpose: nothing from the old session should stay in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login');
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  if (loading) return <Skeleton className="h-28" />;
  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;

  return (
    <>
      <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
        {data?.map((session) => (
          <li key={session.id} className="flex items-center gap-3 px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{device(session.userAgent)}</p>
              <p className="font-mono text-[0.6875rem] text-ink-3">
                signed in {timeAgo(session.createdAt)} · active {timeAgo(session.lastUsedAt)}
              </p>
            </div>
            {session.current ? (
              <Badge tone="good">this device</Badge>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => end(session.id)}>Sign out</Button>
            )}
          </li>
        ))}
      </ul>
      <Button size="sm" className="mt-3" onClick={endAll}>Sign out everywhere</Button>
    </>
  );
}

function DeleteAccount({ needsPassword }: { needsPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const remove = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await api.delete('/account', { data: needsPassword ? { password } : {} });
      // A full load on purpose: nothing from the old session should stay in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/');
    } catch (error) {
      setProblem(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>Delete account…</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Delete your account">
        <form onSubmit={remove} className="space-y-4">
          <p className="text-sm text-ink-2">
            This removes your repositories, reviews and boards. Boards that other people use are handed to one of
            them. It cannot be undone.
          </p>
          {problem && <ErrorNote>{problem}</ErrorNote>}
          {needsPassword && (
            <Field label="Your password">
              {(p) => <input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} h-10`} />}
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="danger" busy={busy} disabled={needsPassword && !password}>Delete account</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function GitHubConnection({ login, onChanged }: { login: string | null; onChanged: () => void }) {
  const disconnect = async () => {
    try {
      await api.delete('/account/github');
      toast.success('GitHub disconnected.');
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return login ? (
    <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-surface px-3.5 py-3">
      <p className="text-sm">Connected as <strong>{login}</strong></p>
      <Button size="sm" variant="danger" onClick={disconnect}>Disconnect</Button>
    </div>
  ) : (
    <a href="/api/v1/auth/github/start?link=1" className={buttonClass('secondary')}>Connect GitHub</a>
  );
}

export default function SettingsPage() {
  const user = useAuth((s) => s.user)!;
  const profile = useResource<Profile>('/account');
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(false);

  useEffect(() => {
    auth
      .providers()
      .then((p) => {
        setGithubEnabled(p.github);
        setEmailEnabled(Boolean(p.email));
      })
      .catch(() => {});
  }, []);

  return (
    <>
      <PageHeader eyebrow="Account" title="Settings">
        Your profile, how the app looks and where you are signed in.
      </PageHeader>

      <Section title="Profile" description="Your name is shown to people on your boards.">
        {profile.error && <ErrorNote onRetry={profile.reload}>{profile.error}</ErrorNote>}
        {profile.loading && <Skeleton className="h-40" />}
        {profile.data && <ProfileForm profile={profile.data} />}
        {profile.data && emailEnabled && !user.isDemo && <EmailStatus verified={profile.data.emailVerified} />}
      </Section>
      <Section title="Notifications" description="What appears under the bell.">
        {profile.loading && <Skeleton className="h-40" />}
        {profile.data && <NotificationChoices initial={profile.data.mutedNotifications} />}
      </Section>
      <Section title="Appearance" description="Saved in this browser.">
        <Appearance />
      </Section>
      {!user.isDemo && profile.data && (
        <Section title="Password" description="Changing it signs out your other devices.">
          <PasswordForm hasPassword={profile.data.hasPassword} onSaved={profile.reload} />
        </Section>
      )}
      {githubEnabled && !user.isDemo && profile.data && (
        <Section title="GitHub" description="Reach your private repositories with your own permissions.">
          <GitHubConnection login={profile.data.githubLogin} onChanged={profile.reload} />
        </Section>
      )}
      <Section title="Signed-in devices" description="Sessions end by themselves after 30 days.">
        <Sessions />
      </Section>
      <Section title="Delete account" description="Permanent.">
        <DeleteAccount needsPassword={!user.isDemo && (profile.data?.hasPassword ?? true)} />
      </Section>
    </>
  );
}
