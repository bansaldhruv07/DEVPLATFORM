'use client';

import { useState } from 'react';
import { MessagesSquare, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { cx, timeAgo } from '@/lib/format';
import { usePaged } from '@/lib/hooks';
import type { ConversationSummary } from '@/lib/types';
import { Button, Dialog, ErrorNote, LoadMore, Skeleton } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

const same = (items: ConversationSummary[]) => items;

function Conversations({ indexId, current, onOpen, onDeleted }: Omit<Props, 'open' | 'onClose'>) {
  const list = usePaged<ConversationSummary[], ConversationSummary>(`/conversations?indexId=${indexId}`, same);
  const [confirming, setConfirming] = useState<string | null>(null);

  const remove = async (id: string) => {
    try {
      await api.delete(`/conversations/${id}`);
      list.setItems((items) => items.filter((c) => c.id !== id));
      onDeleted(id);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  if (list.loading) return <Skeleton className="h-24" />;
  if (list.error) return <ErrorNote onRetry={list.reload}>{list.error}</ErrorNote>;
  if (list.items.length === 0) return <p className="text-sm text-ink-3">Nothing saved for this repository yet.</p>;

  return (
    <>
      <ul className="divide-y divide-rule">
        {list.items.map((conversation) => (
          <li key={conversation.id} className="flex items-center gap-2 py-2">
            <button onClick={() => onOpen(conversation.id)} className={cx('flex min-w-0 flex-1 items-start gap-2.5 rounded-md p-1.5 text-left hover:bg-sunken', conversation.id === current && 'bg-cobalt-soft')}>
              <MessagesSquare className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{conversation.title}</span>
                <span className="block font-mono text-[0.6875rem] text-ink-3">{timeAgo(conversation.createdAt)}</span>
              </span>
            </button>
            {confirming === conversation.id ? (
              <Button size="sm" variant="danger" autoFocus onBlur={() => setConfirming(null)} onClick={() => remove(conversation.id)}>Delete?</Button>
            ) : (
              <button onClick={() => setConfirming(conversation.id)} aria-label={`Delete conversation: ${conversation.title}`} className="rounded-sm p-1.5 text-ink-3 hover:text-bad">
                <Trash2 className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <LoadMore show={list.hasMore} busy={list.loadingMore} onClick={list.loadMore} />
    </>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  indexId: string;
  current?: string;
  onOpen: (conversationId: string) => void;
  onDeleted: (conversationId: string) => void;
}

/** Saved conversations about the chosen repository. Loaded only when opened. */
export function History({ open, onClose, ...rest }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Saved conversations" side>
      {open && <Conversations {...rest} />}
    </Dialog>
  );
}
