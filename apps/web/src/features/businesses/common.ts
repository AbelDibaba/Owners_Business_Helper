import type { Business, MeResponse } from '@obh/shared';

/** Whether the user owns an account (true even before his first business exists). */
export const isOwner = (me: MeResponse) => me.account?.isOwner ?? false;
/** An outside party in this business (e.g. the clearing agent): they reach only records granted to them (Day 20). */
export const isOutsideIn = (me: MeResponse, businessId: string) =>
  !!me.memberships.find((m) => m.businessId === businessId)?.contactId;
/** Only an outside party everywhere: the app shows them just the shipments shared with them. */
export const isOutsideOnly = (me: MeResponse) =>
  me.memberships.length > 0 && me.memberships.every((m) => m.contactId) && !isOwner(me);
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
