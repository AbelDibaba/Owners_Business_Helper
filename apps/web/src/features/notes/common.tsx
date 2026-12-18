import { GENERAL, type MeResponse, type Note } from '@obh/shared';
import { isOwner } from '../businesses/common.ts';

// Shared pieces of the notes screens (API_Documentation.md §6 "Notes", §13; PRD NOT-1).

const has = (me: MeResponse, businessId: string, permission: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes(permission)));

/** Whether the screens offer "write a note" here (the server checks again, with the record's own rules). */
export const canWriteNotes = (me: MeResponse, space: string) => (space === GENERAL ? isOwner(me) : has(me, space, 'notes.create'));

export const notesKey = (space: string, filter: object) => ['notes', space, filter];

/** The screen of the record a note is on, or null for a note on the business itself. */
export function noteRecordPath(n: Pick<Note, 'businessId' | 'recordType' | 'recordId'>) {
  const space = n.businessId ?? GENERAL;
  if (!n.recordType || !n.recordId) return null;
  if (n.recordType === 'money_entry') return `/businesses/${space}/money/${n.recordId}`;
  if (n.recordType === 'escalation') return `/businesses/${space}/escalations/${n.recordId}`;
  if (n.recordType === 'contact') return `/contacts/${space}/${n.recordId}`;
  if (n.recordType === 'pipeline_record') return `/businesses/${space}/shipments/${n.recordId}`;
  if (n.recordType === 'purchase_order') return `/businesses/${space}/purchase-orders/${n.recordId}`;
  if (n.recordType === 'unit') return `/businesses/${space}/units/${n.recordId}`;
  return `/businesses/${space}/tasks/${n.recordId}`;
}

export const addisToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());

/** "12 Dec 2026" for a yyyy-mm-dd day. */
export const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
