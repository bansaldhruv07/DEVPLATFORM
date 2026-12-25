import { create } from 'zustand';
import type { User } from '@/lib/types';

interface AuthState {
  status: 'loading' | 'signedIn' | 'signedOut';
  user: User | null;
  /** Held in memory only. A script injected into the page cannot read it from storage. */
  accessToken: string | null;
  signIn: (user: User, accessToken: string) => void;
  signOut: () => void;
}

export const useAuth = create<AuthState>()((set) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  signIn: (user, accessToken) => set({ status: 'signedIn', user, accessToken }),
  signOut: () => set({ status: 'signedOut', user: null, accessToken: null }),
}));
