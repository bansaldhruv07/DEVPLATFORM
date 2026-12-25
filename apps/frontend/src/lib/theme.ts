export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'theme';

export const storedTheme = (): ThemeChoice => {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
};

/** Apply a choice now and remember it. "System" follows the operating system. */
export const setTheme = (choice: ThemeChoice) => {
  const resolved =
    choice === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : choice;
  const apply = () => (document.documentElement.dataset.theme = resolved);

  // A cross-fade where the browser supports it.
  if ('startViewTransition' in document) document.startViewTransition(apply);
  else apply();

  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // The choice simply will not be remembered.
  }
};

export const toggleTheme = () =>
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
