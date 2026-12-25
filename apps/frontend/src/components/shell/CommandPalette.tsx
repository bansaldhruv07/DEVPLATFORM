'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, LogOut, MessagesSquare, Search, SquareKanban, SunMoon } from 'lucide-react';
import { auth, errorMessage } from '@/lib/api';
import { cx } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { Board, RepoIndex } from '@/lib/types';
import { Dialog } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';
import { PAGES } from './nav';
import { toggleTheme } from './ThemeToggle';

/** Open with Ctrl+K or Cmd+K from anywhere in the workspace. */
export function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  // Loaded only while the palette is open.
  const { data: boards } = useResource<Board[]>(open ? '/boards' : null);
  const { data: repos } = useResource<RepoIndex[]>(open ? '/indexes' : null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuery('');
        setSelected(0);
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const commands = useMemo(() => {
    const all = [
      ...PAGES.map((page) => ({
        label: page.label,
        keywords: page.keywords as string,
        icon: page.icon,
        run: () => router.push(page.href),
      })),
      ...(boards ?? []).map((board) => ({
        label: `Board: ${board.name}`,
        keywords: 'open board kanban',
        icon: SquareKanban,
        run: () => router.push(`/dashboard/kanban?board=${board.id}`),
      })),
      ...(repos ?? [])
        .filter((repo) => repo.status === 'ready')
        .map((repo) => ({
          label: `Ask: ${repo.owner}/${repo.repo}`,
          keywords: 'repository question',
          icon: MessagesSquare,
          run: () => router.push(`/dashboard/ask?repo=${repo.id}`),
        })),
      { label: 'Switch theme', keywords: 'dark light mode', icon: SunMoon, run: toggleTheme },
      { label: 'Sign out', keywords: 'logout leave', icon: LogOut, run: () => void auth.logout().catch((e) => toast.error(errorMessage(e))) },
    ];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((c) => words.every((w) => `${c.label} ${c.keywords}`.toLowerCase().includes(w)));
  }, [query, router, boards, repos]);

  const run = (index: number) => {
    const command = commands[index];
    if (!command) return;
    setOpen(false);
    command.run();
  };

  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Jump to">
      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setSelected((s) => (s + step + commands.length) % Math.max(commands.length, 1));
            }
            if (e.key === 'Enter') run(selected);
          }}
          placeholder="Search pages and actions"
          aria-label="Search pages and actions"
          className="h-11 w-full rounded-md border border-rule-strong bg-raised pl-10 pr-3 text-sm outline-none focus:border-cobalt"
        />
      </div>
      <ul role="listbox" aria-label="Results" className="max-h-[45vh] overflow-y-auto">
        {commands.map((command, i) => (
          <li key={command.label} role="option" aria-selected={i === selected}>
            <button
              onMouseEnter={() => setSelected(i)}
              onClick={() => run(i)}
              className={cx(
                'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm',
                i === selected ? 'bg-cobalt-soft text-ink' : 'text-ink-2'
              )}
            >
              <command.icon className="size-4 text-cobalt" aria-hidden />
              <span className="flex-1">{command.label}</span>
              {i === selected && <CornerDownLeft className="size-3.5 text-ink-3" aria-hidden />}
            </button>
          </li>
        ))}
        {commands.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">No matches</li>}
      </ul>
    </Dialog>
  );
}
