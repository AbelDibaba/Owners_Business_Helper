import { useCallback, useSyncExternalStore } from 'react';

// "Where I am" on Today (agreed on Day 21): the location picked, remembered on this phone until
// changed. null = all locations.
const KEY = 'obh.whereIAm';
const listeners = new Set<() => void>();

export function useWhereIAm(): [string | null, (id: string | null) => void] {
  const value = useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => localStorage.getItem(KEY),
  );
  const set = useCallback((id: string | null) => {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
    listeners.forEach((cb) => cb());
  }, []);
  return [value, set];
}
