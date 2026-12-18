import { useTranslation } from 'react-i18next';
import { useQueries, useQuery } from '@tanstack/react-query';
import { SOURCING_TYPE_LIST, type MeResponse, type Pipeline, type PurchaseOrder, type ShipmentSummary } from '@obh/shared';
import { getModules, listOptions, listPipelines, listProducts } from '../../lib/api.ts';
import { Badge } from '../../components/ui.tsx';

// Shared pieces of the shipment, purchase order and model screens (API_Documentation.md §7, §8;
// agreed on Day 17: orders and shipments follow the Pipelines module's rights, models the Units module's).

const has = (me: MeResponse, businessId: string, permission: string) =>
  me.memberships.some((m) => m.businessId === businessId && (m.permissions.includes('*') || m.permissions.includes(permission)));

export const canAddShipments = (me: MeResponse, businessId: string) => has(me, businessId, 'pipelines.create');
export const canEditShipments = (me: MeResponse, businessId: string) => has(me, businessId, 'pipelines.edit');
export const canAddModels = (me: MeResponse, businessId: string) => has(me, businessId, 'units.create');
export const canEditModels = (me: MeResponse, businessId: string) => has(me, businessId, 'units.edit');

/** Businesses with the Pipelines module on (a switched-off module shows no shipments or orders). */
export function usePipelineBusinesses(me: MeResponse) {
  const modules = useQueries({
    queries: me.memberships.map((m) => ({ queryKey: ['modules', m.businessId], queryFn: () => getModules(m.businessId) })),
  });
  return {
    loading: modules.some((q) => q.isPending),
    options: me.memberships
      .filter((_, i) => modules[i]?.data?.find((x) => x.module === 'pipelines')?.enabled ?? false)
      .map((m) => ({ value: m.businessId, label: m.businessName })),
  };
}

export const pipelinesOf = (businessId: string) => ({
  queryKey: ['pipelines', businessId], queryFn: () => listPipelines(businessId), enabled: !!businessId,
});
export const usePipelines = (businessId: string) => useQuery(pipelinesOf(businessId));
export const useModels = (businessId: string) =>
  useQuery({ queryKey: ['products', businessId], queryFn: () => listProducts(businessId), enabled: !!businessId });
export const useSourcingTypes = (businessId: string) =>
  useQuery({ queryKey: ['lists', businessId, SOURCING_TYPE_LIST], queryFn: () => listOptions(businessId, SOURCING_TYPE_LIST), enabled: !!businessId });

/** The pipeline the order form suggests for a sourcing type (agreed on Day 17); the person may pick another, or none. */
export function suggestedPipeline(pipelines: Pipeline[], sourcingType: string) {
  const name = sourcingType === 'import' ? 'Import from China' : sourcingType === 'local_purchase' ? 'Local assembler' : null;
  return name ? pipelines.find((p) => p.name === name)?.id ?? '' : '';
}

export function ShipmentStatusBadge({ status }: { status: ShipmentSummary['status'] }) {
  const { t } = useTranslation();
  const tone = { active: 'amber', done: 'emerald', cancelled: 'slate' } as const;
  return <Badge tone={tone[status]}>{t(`shipments.status.${status}`)}</Badge>;
}

export function OrderStatusBadge({ status }: { status: PurchaseOrder['status'] }) {
  const { t } = useTranslation();
  const tone = { open: 'amber', received: 'emerald', cancelled: 'slate' } as const;
  return <Badge tone={tone[status]}>{t(`orders.status.${status}`)}</Badge>;
}

/** "SH-012 · Spare batch" or just the code. */
export const shipmentName = (s: Pick<ShipmentSummary, 'code' | 'title'>) => [s.code, s.title].filter(Boolean).join(' · ');
