'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage, get } from './api';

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
