'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage, get, getPage } from './api';

/** Load a resource, with loading and error state and a way to refresh it. */
export const useResource = <T>(url: string | null) => {
  const [state, setState] = useState<{ url: string | null; data?: T; error?: string }>({ url: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    let current = true;

    get<T>(url)
      .then((data) => current && setState({ url, data }))
      .catch((error) => current && setState({ url, error: errorMessage(error) }));

    return () => {
      current = false;
    };
  }, [url, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const setData = useCallback(
    (update: (data: T) => T) =>
      setState((s) => (s.data === undefined ? s : { ...s, data: update(s.data) })),
    []
  );

  // Data belonging to a previous URL is not shown while the new one loads.
  const matches = state.url === url;

  return {
    data: matches ? state.data : undefined,
    error: matches ? state.error : undefined,
    loading: Boolean(url) && (!matches || (state.data === undefined && !state.error)),
    reload,
    setData,
  };
};

interface Paged<D, I> {
  url: string;
  pages: number;
  data?: D;
  items: I[];
  next: string | null;
  error?: string;
}

/**
 * A list that can be extended with older pages. Every page shown is fetched again on
 * reload, so that new records cannot open a gap between two pages.
 * `itemsOf` picks the records out of one page; declare it outside the component.
 */
export const usePaged = <D, I>(url: string, itemsOf: (data: D) => I[]) => {
  const [state, setState] = useState<Paged<D, I>>({ url: '', pages: 0, items: [], next: null });
  const [wanted, setWanted] = useState({ url, pages: 1 });
  const [version, setVersion] = useState(0);
  // A different URL (another filter) starts again from the first page.
  const pages = wanted.url === url ? wanted.pages : 1;

  useEffect(() => {
    let current = true;

    const load = async () => {
      let data: D | undefined;
      let items: I[] = [];
      let next: string | null = null;
      for (let page = 0; page < pages && (page === 0 || next); page++) {
        const path: string = next ? `${url}${url.includes('?') ? '&' : '?'}cursor=${next}` : url;
        const reply = await getPage<D>(path);
        data ??= reply.data;
        items = items.concat(itemsOf(reply.data));
        next = reply.meta?.nextCursor ?? null;
      }
      if (current) setState({ url, pages, data, items, next });
    };
    load().catch((error) => {
      if (!current) return;
      setState((s) => ({
        ...(s.url === url ? s : { url, items: [], next: null }),
        pages,
        error: errorMessage(error),
      }));
    });

    return () => {
      current = false;
    };
  }, [url, pages, version, itemsOf]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const loadMore = useCallback(() => setWanted({ url, pages: pages + 1 }), [url, pages]);
  const setItems = useCallback(
    (update: (items: I[]) => I[]) => setState((s) => ({ ...s, items: update(s.items) })),
    []
  );

  const matches = state.url === url;
  return {
    data: matches ? state.data : undefined,
    items: matches ? state.items : [],
    error: matches ? state.error : undefined,
    loading: !matches || (state.data === undefined && !state.error),
    hasMore: matches && Boolean(state.next),
    loadingMore: matches && state.pages < pages,
    loadMore,
    reload,
    setItems,
  };
};
