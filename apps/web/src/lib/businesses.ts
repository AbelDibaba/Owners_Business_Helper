import { useQuery } from '@tanstack/react-query';
import type { Business } from '@obh/shared';
import { listBusinesses } from './api.ts';

/** The user's businesses with colour, icon and settings, by id (shared cache for the frame and pages). */
export function useBusinessLooks() {
  const q = useQuery({ queryKey: ['businesses', false], queryFn: () => listBusinesses(false) });
  const byId = new Map<string, Business>((q.data ?? []).map((b) => [b.id, b]));
  return byId;
}
