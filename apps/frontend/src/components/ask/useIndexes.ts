'use client';

import { useCallback, useEffect } from 'react';
import { api, errorMessage, post } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { useSocket, useSocketEvent } from '@/lib/socket';
import type { RepoIndex } from '@/lib/types';
import { toast } from '@/components/ui/Toaster';

export const isBusy = (index: RepoIndex) =>
  index.status === 'queued' || index.status === 'fetching' || index.status === 'embedding';

/** The user's indexed repositories, kept up to date while any of them are indexing. */
export const useIndexes = () => {
  const { data, error, loading, reload, setData } = useResource<RepoIndex[]>('/indexes');
  const { socket, connected } = useSocket();

  const upsert = useCallback(
    (next: RepoIndex) =>
      setData((list) =>
        list.some((i) => i.id === next.id)
          ? list.map((i) => (i.id === next.id ? next : i))
          : [next, ...list]
      ),
    [setData]
  );

  useSocketEvent<RepoIndex>(socket, 'index:progress', upsert);

  // Polling covers the case where the live connection is down.
  const busy = data?.some(isBusy) ?? false;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(reload, connected ? 12_000 : 3_000);
    return () => clearInterval(timer);
  }, [busy, connected, reload]);

  const add = useCallback(
    async (url: string) => {
      const index = await post<RepoIndex>('/indexes', { url });
      upsert(index);
      return index;
    },
    [upsert]
  );

  const remove = useCallback(
    async (id: string) => {
      try {
        await api.delete(`/indexes/${id}`);
        setData((list) => list.filter((i) => i.id !== id));
      } catch (cause) {
        toast.error(errorMessage(cause));
      }
    },
    [setData]
  );

  return { indexes: data, error, loading, reload, add, remove };
};
