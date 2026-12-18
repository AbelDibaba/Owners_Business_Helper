import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { READY_MADE_PIPELINES, type ReadyMadePipeline } from '@obh/shared';
import { createPipeline, getModules, listPipelines } from '../../lib/api.ts';
import { Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';

export const pipelinesKey = (businessId: string) => ['pipelines', businessId];

/** The ready-made pipelines' names, as the server gives them (also used to see which are added). */
const READY_MADE_NAME: Record<ReadyMadePipeline, string> = { import_from_china: 'Import from China', local_assembler: 'Local assembler' };

// Business settings → Pipelines (API GET/POST /businesses/{id}/pipelines; PRD principle 3, PIP-1).
// Shown when the Pipelines module is on. Members read the stages; the owner adds ready-made
// pipelines, makes new ones and edits stages (agreed on Day 16).
export function PipelinesSection({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const modules = useQuery({ queryKey: ['modules', businessId], queryFn: () => getModules(businessId) });
  const on = modules.data?.find((m) => m.module === 'pipelines')?.enabled ?? false;
  const pipelines = useQuery({ queryKey: pipelinesKey(businessId), queryFn: () => listPipelines(businessId), enabled: on });
  const add = useMutation({
    mutationFn: (readyMade: ReadyMadePipeline) => createPipeline(businessId, { readyMade }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pipelinesKey(businessId) }),
  });
  if (!on) return null;
  const list = pipelines.data ?? [];
  const missing = READY_MADE_PIPELINES.filter((k) => !list.some((p) => p.name === READY_MADE_NAME[k]));

  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{t('pipelines.title')}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{t('pipelines.hint')}</p>
      {pipelines.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {pipelines.isSuccess && list.length === 0 && <p className="mb-3 text-sm text-muted-foreground">{t('pipelines.none')}</p>}
      <ul className="mb-3 flex flex-col gap-3" aria-label={t('pipelines.title')}>
        {list.map((p) => (
          <li key={p.id} className="rounded-xl border p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">
                {p.name}
                {p.codePrefix && <span className="ml-2 text-sm font-normal text-muted-foreground">{p.codePrefix}-001</span>}
              </span>
              {canEdit && (
                <Link to={`/businesses/${businessId}/pipelines/${p.id}`} className="text-sm font-semibold text-link">{t('pipelines.edit')}</Link>
              )}
            </div>
            <ol className="mt-2 flex flex-wrap gap-1.5 text-sm" aria-label={t('pipelines.stagesOf', { name: p.name })}>
              {p.stages.map((s, i) => (
                <li key={s.id} className="rounded-full bg-accent px-2.5 py-0.5">
                  {i + 1}. {s.name}{s.isOptional ? ` (${t('pipelines.optionalShort')})` : ''}
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {missing.map((k) => (
            <SecondaryButton key={k} disabled={add.isPending} onClick={() => add.mutate(k)}>
              {t('pipelines.addReadyMade', { name: t(`pipelines.readyMade.${k}`) })}
            </SecondaryButton>
          ))}
          <Link to={`/businesses/${businessId}/pipelines/new`}
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('pipelines.new')}
          </Link>
        </div>
      )}
      {add.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
    </Card>
  );
}
