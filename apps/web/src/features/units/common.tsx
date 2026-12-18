import { useTranslation } from 'react-i18next';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { MeResponse, UnitNumbers, UnitStatus, UnitSummary } from '@obh/shared';
import { getModules, listLocations } from '../../lib/api.ts';
import { Badge } from '../../components/ui.tsx';

// Shared pieces of the unit screens (API_Documentation.md §8 units; PRD EV step 5, UNT-1). Agreed on
// Day 19: the Units module's rights add (units.create) and change or move (units.edit) units.

const has = (me: MeResponse, businessId: string, permission: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes(permission)));

export const canAddUnits = (me: MeResponse, businessId: string) => has(me, businessId, 'units.create');
export const canEditUnits = (me: MeResponse, businessId: string) => has(me, businessId, 'units.edit');

/** Businesses with the Units module on. */
export function useUnitBusinesses(me: MeResponse) {
  const modules = useQueries({
    queries: me.memberships.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  return {
    loading: modules.some((q) => q.isPending),
    options: me.memberships
      .filter((_, i) => modules[i]?.data?.find((x) => x.module === 'units')?.enabled ?? false)
      .map((m) => ({ value: m.businessId, label: m.businessName })),
  };
}

export const useLocations = (businessId: string) =>
  useQuery({ queryKey: ['locations', businessId], queryFn: () => listLocations(businessId), enabled: !!businessId });

/** The statuses a person picks when moving a unit (ordered and in transit come from orders and shipments). */
export const MOVE_STATUSES = ['in_stock', 'at_dealer', 'sold', 'returned', 'written_off'] as const satisfies readonly UnitStatus[];

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  const { t } = useTranslation();
  const tone = {
    ordered: 'slate', in_transit: 'amber', in_stock: 'emerald', at_dealer: 'amber', sold: 'slate', returned: 'amber', written_off: 'red',
  } as const;
  return <Badge tone={tone[status]}>{t(`units.status.${status}`)}</Badge>;
}

/** "Chassis LX123" or the model, or "No chassis number yet". */
export function useUnitName() {
  const { t } = useTranslation();
  return (u: Pick<UnitSummary, 'serialNo' | 'product'>) => u.serialNo ?? `${u.product?.name ?? t('units.one')} · ${t('units.noChassis')}`;
}

/** Where it is: the location, the dealer, or nothing. */
export function usePlace() {
  const { t } = useTranslation();
  return (u: Pick<UnitSummary, 'location' | 'holder'>) =>
    u.holder ? t('units.withDealer', { name: u.holder.name }) : u.location?.name ?? '';
}

/**
 * Pasted packing-list lines: one bajaj per line, "chassis, motor, battery" separated by commas, tabs
 * or semicolons (a copy from a spreadsheet gives tabs). Empty lines are skipped.
 */
export function parsePasted(text: string): UnitNumbers[] {
  return text.split(/\r?\n/)
    .map((line) => line.split(/\t|,|;/).map((c) => c.trim()))
    .filter((cells) => cells.some(Boolean))
    .map(([serialNo, motorNo, batteryNo]) => ({
      serialNo: serialNo ? serialNo.toUpperCase() : null,
      motorNo: motorNo ? motorNo.toUpperCase() : null,
      batteryNo: batteryNo ? batteryNo.toUpperCase() : null,
    }));
}

/** Indexes of lines whose chassis number repeats an earlier line. */
export function repeatedLines(rows: UnitNumbers[]) {
  const seen = new Set<string>();
  const out = new Set<number>();
  rows.forEach((r, i) => {
    if (!r.serialNo) return;
    if (seen.has(r.serialNo)) out.add(i); else seen.add(r.serialNo);
  });
  return out;
}

/** Line numbers (from 0) named in a 409 DUPLICATE answer, e.g. `units.3.serialNo`. */
export function duplicateLines(details: Record<string, unknown>) {
  const fields = (details.fields as { path: string }[] | undefined) ?? [];
  return new Set(fields.map((f) => Number(/^units\.(\d+)\./.exec(f.path)?.[1])).filter((n) => !Number.isNaN(n)));
}
