'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/store/auth';
import { API_ORIGIN, refreshSession, setSocketId } from './api';

let shared: Socket | null = null;
let users = 0;

const create = () => {
  const socket = io(API_ORIGIN, {
    // Called on every (re)connect, so an expired token is never reused.
    auth: (send) => send({ token: useAuth.getState().accessToken }),
  });

  socket.on('connect', () => setSocketId(socket.id));
  socket.on('connect_error', async (error) => {
    // The server refused the token: get a fresh one and try again once.
    if (error.message === 'unauthorized' && (await refreshSession())) {
      setTimeout(() => socket.connect(), 1000);
    }
  });

  return socket;
};

/** One connection shared by every screen that needs live updates. */
export const useSocket = () => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    shared ??= create();
    users++;
    const current = shared;
    const update = () => setConnected(current.connected);

    // The connection is an external system that only exists in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(current);
    update();
    current.on('connect', update);
    current.on('disconnect', update);

    return () => {
      current.off('connect', update);
      current.off('disconnect', update);
      if (--users === 0) {
        current.disconnect();
        shared = null;
        setSocketId(undefined);
      }
    };
  }, []);

  return { socket, connected };
};

/** Subscribe to one event, always calling the latest version of the handler. */
export const useSocketEvent = <T>(socket: Socket | null, event: string, handler: (data: T) => void) => {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });

  useEffect(() => {
    if (!socket) return;
    const listener = (data: T) => latest.current(data);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [socket, event]);
};
