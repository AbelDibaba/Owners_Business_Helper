import type { Business, MeResponse } from '@obh/shared';

/** The owner holds every permission ("*") in the businesses he owns. */
export const isOwner = (me: MeResponse) => me.memberships.some((m) => m.permissions.includes('*'));
export const ownsBusiness = (me: MeResponse, businessId: string) =>
  me.memberships.some((m) => m.businessId === businessId && m.permissions.includes('*'));

const TONES = { registering: 'amber', active: 'emerald', paused: 'slate', closed: 'red' } as const;
export const statusTone = (status: Business['status']) => TONES[status];

/** Translation keys for the built-in templates (ids from the Day 6 migration); saved templates show their own name. */
export const BUILT_IN_TEMPLATE_KEYS: Record<string, string> = {
  '01930000-0000-7000-8000-000000000001': 'importAndSales',
  '01930000-0000-7000-8000-000000000002': 'distribution',
  '01930000-0000-7000-8000-000000000003': 'structuredOrganization',
  '01930000-0000-7000-8000-000000000004': 'blank',
};
