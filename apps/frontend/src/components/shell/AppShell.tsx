'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Keyboard, LogOut, Menu as MenuIcon, Search, Settings } from 'lucide-react';
import { auth, errorMessage } from '@/lib/api';
import { cx, initials } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { Dialog, Menu } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';
import { CommandPalette } from './CommandPalette';
import { Logo, Mark } from './Logo';
import { NAV } from './nav';
import { Notifications } from './Notifications';
import { Shortcuts } from './Shortcuts';
import { ThemeToggle } from './ThemeToggle';

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  let number = 0;

  return (
    <nav aria-label="Workspace" className="space-y-6">
      {NAV.map((group) => (
        <div key={group.section}>
          <p className="label mb-2 px-3">{group.section}</p>
          <ul className="space-y-px">
            {group.items.map((item) => {
              const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
              number++;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      active ? 'text-ink' : 'text-ink-2 hover:bg-sunken hover:text-ink'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-active"
                        className="absolute inset-0 rounded-md border border-rule-strong bg-raised shadow-panel"
                      >
                        <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-xs bg-signal" />
                      </motion.span>
                    )}
                    <item.icon className={cx('relative size-4', active && 'text-cobalt')} aria-hidden />
                    <span className="relative flex-1">{item.label}</span>
                    <span aria-hidden className="relative font-mono text-[0.625rem] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100">
                      {String(number).padStart(2, '0')}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const signOut = () =>
  auth.logout().catch((error) => toast.error(errorMessage(error)));

function Account() {
  const user = useAuth((s) => s.user)!;

  return (
    <div className="flex items-center gap-3 border-t border-rule pt-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-cobalt font-mono text-xs font-semibold text-cobalt-ink">
        {initials(user.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{user.name}</p>
        <p className="truncate text-xs text-ink-3">{user.isDemo ? 'Demo account · 24 h' : user.email}</p>
      </div>
      <button
        onClick={signOut}
        aria-label="Sign out"
        title="Sign out"
        className="rounded-md p-2 text-ink-3 hover:bg-sunken hover:text-bad"
      >
        <LogOut className="size-4" />
      </button>
    </div>
  );
}

function ProfileMenu() {
  const user = useAuth((s) => s.user)!;

  return (
    <Menu
      label="Your account"
      triggerClass="grid size-8 place-items-center rounded-md bg-cobalt font-mono text-[0.6875rem] font-semibold text-cobalt-ink"
      trigger={<span aria-hidden>{initials(user.name)}</span>}
      header={
        <>
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="truncate text-xs text-ink-3">{user.isDemo ? 'Demo account · 24 h' : user.email}</p>
        </>
      }
      items={[
        { label: 'Settings', href: '/dashboard/settings', icon: <Settings className="size-4" aria-hidden /> },
        {
          label: 'Keyboard shortcuts',
          icon: <Keyboard className="size-4" aria-hidden />,
          // The same key the shortcut listener answers to.
          onSelect: () => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))),
        },
        { label: 'Log out', icon: <LogOut className="size-4" aria-hidden />, onSelect: () => void signOut() },
      ]}
    />
  );
}

/** The signed-in layout. Anyone without a session is sent to the sign-in page. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useAuth((s) => s.status);
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (status !== 'signedOut') return;
    // Remember where they were going, such as an invite link.
    const target = window.location.pathname + window.location.search;
    router.replace(`/login?next=${encodeURIComponent(target)}`);
  }, [status, router]);

  if (status !== 'signedIn') {
    return (
      <div className="grid-paper grid min-h-dvh place-items-center">
        <div role="status" className="flex flex-col items-center gap-4">
          <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }}>
            <Mark className="size-10" />
          </motion.div>
          <p className="label">Opening your workspace</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh lg:pl-60">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-raised focus:px-3 focus:py-2">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-rule bg-surface px-3 pb-4 pt-5 lg:flex">
        <div className="mb-7 px-2">
          <Logo href="/dashboard" />
        </div>
        <div className="flex-1 overflow-y-auto">
          <Navigation />
        </div>
        <Account />
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-rule bg-paper/85 px-4 backdrop-blur sm:px-8">
        <button onClick={() => setMenu(true)} aria-label="Open menu" className="rounded-md p-1.5 hover:bg-sunken lg:hidden">
          <MenuIcon className="size-5" />
        </button>
        <div className="lg:hidden">
          <Logo href="/dashboard" />
        </div>
        <div className="flex-1" />
        <button
          onClick={() => setPalette(true)}
          className="flex h-8 items-center gap-2 rounded-md border border-rule-strong bg-surface px-2.5 text-xs text-ink-3 transition-colors hover:border-ink hover:text-ink sm:w-60"
        >
          <Search className="size-3.5" aria-hidden />
          <span className="hidden flex-1 text-left sm:inline">Search or jump to…</span>
          <kbd className="hidden rounded-xs border border-rule bg-sunken px-1.5 py-0.5 font-mono text-[0.625rem] sm:inline">Ctrl K</kbd>
        </button>
        <Notifications />
        <ThemeToggle />
        <ProfileMenu />
      </header>

      <motion.main
        id="content"
        key={pathname}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto w-full max-w-[84rem] px-4 py-7 sm:px-8"
      >
        {children}
      </motion.main>

      <CommandPalette open={palette} setOpen={setPalette} />
      <Shortcuts />
      <Dialog open={menu} onClose={() => setMenu(false)} title="Menu" side>
        <div className="space-y-6">
          <Navigation onNavigate={() => setMenu(false)} />
          <Account />
        </div>
      </Dialog>
    </div>
  );
}
