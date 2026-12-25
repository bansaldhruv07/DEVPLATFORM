'use client';

import { Moon, Sun } from 'lucide-react';

export const toggleTheme = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  const apply = () => (document.documentElement.dataset.theme = next);

  // A cross-fade where the browser supports it.
  if ('startViewTransition' in document) document.startViewTransition(apply);
  else apply();

  try {
    localStorage.setItem('theme', next);
  } catch {
    // The choice simply will not be remembered.
  }
};

export function ThemeToggle() {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch between light and dark theme"
      title="Switch theme"
      className="grid size-8 place-items-center rounded-md border border-rule-strong bg-surface text-ink-2 transition-colors hover:border-ink hover:text-ink"
    >
      {/* CSS picks the icon, so server and client render the same markup. */}
      <Moon className="size-4 dark:hidden" />
      <Sun className="hidden size-4 dark:block" />
    </button>
  );
}
