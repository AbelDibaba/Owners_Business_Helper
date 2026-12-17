import { useSyncExternalStore } from 'react';

// Dark mode is a manual switch saved on this device only (decided Dec 17, 2026). Light by default.
const KEY = 'obh.theme';
export type Theme = 'light' | 'dark';

const listeners = new Set<() => void>();

export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Puts the saved theme on <html>. Called once before the first render, so there is no flash. */
export function applyTheme(theme: Theme = getTheme()) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private mode: the switch still works until the tab closes.
  }
  applyTheme(theme);
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getTheme,
    () => 'light' as Theme,
  );
  return [theme, setTheme];
}
