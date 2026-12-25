'use client';

import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { refreshSession } from '@/lib/api';
import { Toaster } from './ui/Toaster';

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // Earlier versions kept the access token in localStorage. Remove any leftover.
    try {
      localStorage.removeItem('auth-storage');
    } catch {
      // Storage can be unavailable in private windows.
    }
    void refreshSession();
  }, []);

  return (
    // Honour the operating system's "reduce motion" setting in every animation.
    <MotionConfig reducedMotion="user" transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}>
      {children}
      <Toaster />
    </MotionConfig>
  );
}
