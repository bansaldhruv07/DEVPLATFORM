import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuth } from '@/store/auth';
import type { User } from './types';

export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
);

/** Auth calls use this site's own origin, which Next.js forwards to the API. */
const authClient = axios.create({ baseURL: '/api/v1/auth' });

interface Session {
  user: User;
  accessToken: string;
}

const startSession = async (path: string, body?: unknown) => {
  const { data } = await authClient.post<{ data: Session }>(path, body);
  useAuth.getState().signIn(data.data.user, data.data.accessToken);
};

export const auth = {
  login: (body: { email: string; password: string }) => startSession('/login', body),
  register: (body: { name: string; email: string; password: string }) =>
    startSession('/register', body),
  demo: () => startSession('/demo'),
  providers: async () =>
    (await authClient.get<{ data: { github: boolean; email: boolean } }>('/providers')).data.data,
  forgotPassword: async (email: string) => {
    await authClient.post('/password/forgot', { email });
  },
  resetPassword: async (token: string, password: string) => {
    await authClient.post('/password/reset', { token, password });
  },
  verifyEmail: async (token: string) => {
    await authClient.post('/email/verify', { token });
  },
  /** Ends the session, then reloads so that nothing stays in memory. */
  logout: async () => {
    await authClient.post('/logout');
    // A full load, not a client-side navigation, is the point here.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/');
  },
};

let refreshing: Promise<string | null> | null = null;

/**
 * Trade the refresh cookie for a new access token. Simultaneous callers share one
 * request. Resolves to null when there is no valid session.
 */
export const refreshSession = (): Promise<string | null> => {
  refreshing ??= authClient
    .post<{ data: Session }>('/refresh')
    .then(({ data, status }) => {
      // 204: there is no session to restore.
      if (status === 204) {
        useAuth.getState().signOut();
        return null;
      }
      useAuth.getState().signIn(data.data.user, data.data.accessToken);
      return data.data.accessToken;
    })
    .catch((error: AxiosError) => {
      // Only a definite "no" ends the session; a network blip should not.
      if (error.response?.status === 401 || useAuth.getState().status === 'loading') {
        useAuth.getState().signOut();
      }
      return null;
    })
    .finally(() => {
      refreshing = null;
    });

  return refreshing;
};

export const api = axios.create({ baseURL: `${API_ORIGIN}/api/v1` });

type Retriable = InternalAxiosRequestConfig & { retried?: boolean };

let socketId: string | undefined;
/** The server skips this socket when broadcasting changes we made ourselves. */
export const setSocketId = (id: string | undefined) => (socketId = id);

api.interceptors.request.use((config) => {
  const token = useAuth.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (socketId) config.headers['x-socket-id'] = socketId;
  return config;
});

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const request = error.config as Retriable | undefined;
  if (error.response?.status !== 401 || !request || request.retried) throw error;

  request.retried = true;
  if (!(await refreshSession())) throw error;
  return api(request);
});

/** Turn any thrown value into a sentence a person can act on. */
export const errorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    if (!error.response) return 'Cannot reach the server. Check that the API is running.';
    return (error.response.data as { message?: string })?.message ?? 'The request failed.';
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
};

/** GET a resource and unwrap the response envelope. */
export const get = async <T>(url: string) => (await api.get<{ data: T }>(url)).data.data;
/** Like `get`, but keeps what the server says about further pages. */
export const getPage = async <T>(url: string) =>
  (await api.get<{ data: T; meta?: { nextCursor: string | null } }>(url)).data;
export const post = async <T>(url: string, body?: unknown) =>
  (await api.post<{ data: T }>(url, body)).data.data;
