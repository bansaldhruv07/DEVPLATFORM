'use client';

import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, TriangleAlert, X } from 'lucide-react';
import { create } from 'zustand';

interface Toast {
  id: number;
  tone: 'good' | 'bad';
  message: string;
  link?: { href: string; label: string };
}

const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));
let nextId = 0;

const dismiss = (id: number) =>
  useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));

const show = (tone: Toast['tone'], message: string, link?: Toast['link']) => {
  const id = ++nextId;
  useToasts.setState((s) => ({ items: [...s.items.slice(-2), { id, tone, message, link }] }));
  setTimeout(() => dismiss(id), tone === 'bad' ? 7000 : 4500);
};

export const toast = {
  success: (message: string, link?: Toast['link']) => show('good', message, link),
  error: (message: string, link?: Toast['link']) => show('bad', message, link),
};

export function Toaster() {
  const items = useToasts((s) => s.items);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-[70] flex flex-col items-end gap-2 sm:left-auto"
    >
      <AnimatePresence>
        {items.map((item) => (
          <motion.div
            key={item.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40 }}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-rule-strong bg-raised px-4 py-3 shadow-panel"
          >
            {item.tone === 'good' ? (
              <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
            )}
            <p className="flex-1 text-sm">
              {item.message}
              {item.link && (
                <Link href={item.link.href} className="ml-2 font-semibold text-cobalt underline underline-offset-2">
                  {item.link.label}
                </Link>
              )}
            </p>
            <button onClick={() => dismiss(item.id)} className="text-ink-3 hover:text-ink" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
