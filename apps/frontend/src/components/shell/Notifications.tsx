'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { cx, timeAgo } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { useSocket, useSocketEvent } from '@/lib/socket';
import type { AppNotification } from '@/lib/types';
import { Dialog, ErrorNote, Skeleton } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

interface Inbox {
  items: AppNotification[];
  unread: number;
}

const DOT = { good: 'bg-good', bad: 'bg-bad', info: 'bg-cobalt' };

/** The bell in the header: saved notifications, updated live. */
export function Notifications() {
  const { data, error, reload, setData } = useResource<Inbox>('/notifications');
  const { socket, connected } = useSocket();
  const [open, setOpen] = useState(false);
  const unread = data?.unread ?? 0;

  // Anything sent while the connection was down is picked up when it returns.
  useEffect(() => {
    if (connected) reload();
  }, [connected, reload]);

  useSocketEvent<AppNotification>(socket, 'notification', (item) => {
    reload();
    const link = item.link ? { href: item.link, label: 'Open' } : undefined;
    if (item.tone === 'bad') toast.error(item.title, link);
    else toast.success(item.title, link);
  });

  const markRead = async (id?: string) => {
    setData((inbox) => {
      const items = inbox.items.map((n) => (!id || n.id === id ? { ...n, read: true } : n));
      const newlyRead = inbox.items.filter((n) => !n.read && (!id || n.id === id)).length;
      return { items, unread: id ? Math.max(0, inbox.unread - newlyRead) : 0 };
    });
    try {
      await post('/notifications/read', id ? { id } : {});
    } catch (cause) {
      toast.error(errorMessage(cause));
      reload();
    }
  };

  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          reload();
        }}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative grid size-8 place-items-center rounded-md border border-rule-strong bg-surface text-ink-2 transition-colors hover:border-ink hover:text-ink"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span aria-hidden className="absolute -right-1.5 -top-1.5 min-w-4 rounded-xs bg-signal px-1 text-center font-mono text-[0.625rem] font-bold leading-4 text-[#14110c]">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      <Dialog open={open} onClose={() => setOpen(false)} title="Notifications" side>
        {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
        {!data && !error && <Skeleton className="h-24" />}
        {data?.items.length === 0 && (
          <p className="text-sm text-ink-3">Nothing yet. Finished jobs and people joining your boards appear here.</p>
        )}
        {unread > 0 && (
          <button onClick={() => markRead()} className="mb-3 text-sm font-semibold text-cobalt underline underline-offset-2">
            Mark all as read
          </button>
        )}
        <ul className="divide-y divide-rule">
          {data?.items.map((item) => {
            const content = (
              <>
                <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-[1px]', item.read ? 'bg-rule-strong' : DOT[item.tone])} />
                <span className="min-w-0 flex-1">
                  <span className={cx('block text-sm', !item.read && 'font-semibold')}>
                    {item.title}
                    {!item.read && <span className="sr-only"> (unread)</span>}
                  </span>
                  {item.body && <span className="block text-sm text-ink-2">{item.body}</span>}
                  <span className="block font-mono text-[0.6875rem] text-ink-3">{timeAgo(item.createdAt)}</span>
                </span>
              </>
            );
            const style = 'flex w-full gap-3 py-3 text-left hover:bg-sunken';
            const read = () => {
              if (!item.read) void markRead(item.id);
            };

            return (
              <li key={item.id}>
                {item.link ? (
                  <Link href={item.link} className={style} onClick={() => { read(); setOpen(false); }}>{content}</Link>
                ) : (
                  <button className={style} onClick={read}>{content}</button>
                )}
              </li>
            );
          })}
        </ul>
      </Dialog>
    </>
  );
}
