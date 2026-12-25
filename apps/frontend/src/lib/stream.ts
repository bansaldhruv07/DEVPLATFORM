'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/store/auth';
import { API_ORIGIN, errorMessage, refreshSession } from './api';

// The payload's shape depends on the event name, which the caller checks.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (event: string, data: any) => void;

/**
 * Read Server-Sent Events from a POST request. The browser's EventSource only does
 * GET and cannot send an Authorization header, so the stream is parsed by hand.
 */
export const streamPost = async (
  path: string,
  body: unknown,
  onEvent: Handler,
  signal: AbortSignal
) => {
  const send = (token: string | null) =>
    fetch(`${API_ORIGIN}/api/v1${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal,
    });

  let response = await send(useAuth.getState().accessToken);
  if (response.status === 401) response = await send(await refreshSession());

  if (!response.ok || !response.body) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.message ?? 'The request failed.');
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;

    // Events are separated by a blank line; keep any half-received event for later.
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop()!;

    for (const block of blocks) {
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!event || data === undefined) continue;
      const payload = JSON.parse(data);
      if (event === 'error') throw new Error(payload.message);
      if (event === 'done') finished = true;
      onEvent(event, payload);
    }
  }

  if (!finished) throw new Error('The answer was cut off. Please try again.');
};

/** State for one streamed request at a time: start it, stop it, show errors. */
export const useStream = () => {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
  }, []);

  // Leaving the page cancels the request, which also stops the model on the server.
  useEffect(() => () => controller.current?.abort(), []);

  const start = useCallback(async (path: string, body: unknown, onEvent: Handler) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setRunning(true);
    setError('');

    try {
      await streamPost(path, body, onEvent, current.signal);
    } catch (cause) {
      if (!current.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (controller.current === current) setRunning(false);
    }
  }, []);

  return { start, stop, running, error, setError };
};
