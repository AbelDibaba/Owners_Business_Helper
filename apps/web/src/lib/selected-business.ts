import { useCallback, useSyncExternalStore } from 'react';

// The business chosen in the switcher, kept per browser. null = all businesses.
const KEY = 'obh.business';
const listeners = new Set<() => void>();

export function useSelectedBusiness(): [string | null, (id: string | null) => void] {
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
