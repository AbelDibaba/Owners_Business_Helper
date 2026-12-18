import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import type { MeResponse, Pipeline, StageInput } from '@obh/shared';
import { ApiError, createPipeline, listPipelines, replaceStages, updatePipeline } from '../../lib/api.ts';
import { Button, Card, CheckRow, ErrorText, Field, SecondaryButton } from '../../components/ui.tsx';
import { Input } from '../../components/ui/input.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ownsBusiness } from '../businesses/common.ts';
import { pipelinesKey } from './PipelinesSection.tsx';

// Make or change a pipeline and its stages (API POST/PATCH /businesses/{id}/pipelines,
// PUT …/stages; PRD principle 3 "when the real process is learned, the stages change, not the code").
// Agreed on Day 16: name, order, alert limit, optional, final; removed stages are archived and
// stay in history. Owner only.

type StageRow = { key: string; id?: string; name: string; maxDays: string; isOptional: boolean; isFinal: boolean };
const rowOf = (s: Pipeline['stages'][number]): StageRow => ({
  key: s.id, id: s.id, name: s.name, maxDays: s.maxDays ? String(s.maxDays) : '', isOptional: s.isOptional, isFinal: s.isFinal,
});
const newRow = (): StageRow => ({ key: crypto.randomUUID(), name: '', maxDays: '', isOptional: false, isFinal: false });

export function PipelineEditorPage() {
  const { t } = useTranslation();
  const { businessId = '', pipelineId = 'new' } = useParams();
  const pipelines = useQuery({ queryKey: [...pipelinesKey(businessId), 'all'], queryFn: () => listPipelines(businessId, true) });
  if (pipelineId === 'new') return <Editor businessId={businessId} pipeline={null} />;
  if (pipelines.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  const pipeline = pipelines.data?.find((p) => p.id === pipelineId);
  if (!pipeline) return <p className="text-urgent">{t('pipelines.notFound')}</p>;
  return <Editor key={`${pipeline.id}-${pipeline.version}`} businessId={businessId} pipeline={pipeline} />;
}

function Editor({ businessId, pipeline }: { businessId: string; pipeline: Pipeline | null }) {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [name, setName] = useState(pipeline?.name ?? '');
  const [recordLabel, setRecordLabel] = useState(pipeline?.recordLabel ?? '');
  const [codePrefix, setCodePrefix] = useState(pipeline?.codePrefix ?? '');
  const [rows, setRows] = useState<StageRow[]>(() => (pipeline ? pipeline.stages.map(rowOf) : [newRow(), newRow()]));
  const [error, setError] = useState('');
  const back = `/businesses/${businessId}`;

  const set = (i: number, patch: Partial<StageRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setRows(next);
  };
  const stages = (): StageInput[] => rows.filter((r) => r.name.trim()).map((r) => ({
    ...(r.id ? { id: r.id } : {}), name: r.name.trim(), maxDays: r.maxDays ? Number(r.maxDays) : null,
    isOptional: r.isOptional, isFinal: r.isFinal,
  }));
  const done = () => {
    queryClient.invalidateQueries({ queryKey: pipelinesKey(businessId) });
    navigate(back);
  };
  const onError = (err: Error) => {
    if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
      queryClient.invalidateQueries({ queryKey: pipelinesKey(businessId) });
      setError(t('conflict'));
    } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
      const fields = (err.details.fields as Array<{ path: string; message: string }> | undefined) ?? [];
      setError(fields.some((f) => f.message.includes('same name')) ? t('pipelines.sameName') : t('pipelines.invalid'));
    } else if (err instanceof ApiError && err.status === 403) setError(t('pipelines.ownerOnly'));
    else setError(t('saveFailed'));
  };

  const save = useMutation({
    mutationFn: async () => {
      const details = { name: name.trim(), recordLabel: recordLabel.trim() || null, codePrefix: codePrefix.trim().toUpperCase() };
      if (!pipeline) return createPipeline(businessId, { ...details, stages: stages() });
      let version = pipeline.version;
      if (details.name !== pipeline.name || details.recordLabel !== pipeline.recordLabel || details.codePrefix !== pipeline.codePrefix) {
        version = (await updatePipeline(businessId, pipeline.id, { version, ...details })).version;
      }
      return replaceStages(businessId, pipeline.id, { version, stages: stages() });
    },
    onSuccess: done,
    onError,
  });
  const archive = useMutation({
    mutationFn: () => updatePipeline(businessId, pipeline!.id, { version: pipeline!.version, archived: true }),
    onSuccess: done,
    onError,
  });

  if (!ownsBusiness(me, businessId)) return <p className="text-urgent">{t('pipelines.ownerOnly')}</p>;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError(t('pipelines.nameRequired'));
    if (!/^[A-Za-z]{1,4}$/.test(codePrefix.trim())) return setError(t('pipelines.prefixHint'));
    if (stages().length === 0) return setError(t('pipelines.stageRequired'));
    if (rows.some((r) => r.maxDays && !(Number(r.maxDays) >= 1))) return setError(t('pipelines.invalid'));
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to={back} className="text-sm text-link">← {t('pipelines.backToSettings')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{pipeline ? t('pipelines.editTitle') : t('pipelines.newTitle')}</h1>
      </div>
      <Card className="flex flex-col gap-3">
        <Field id="pl-name" label={t('pipelines.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        <div className="grid grid-cols-2 gap-3">
          <Field id="pl-label" label={t('pipelines.recordLabel')} hint={t('pipelines.recordLabelHint')} value={recordLabel}
            onChange={(e) => setRecordLabel(e.target.value)} maxLength={40} />
          <Field id="pl-prefix" label={t('pipelines.codePrefix')} hint={t('pipelines.prefixHint')} value={codePrefix}
            onChange={(e) => setCodePrefix(e.target.value.toUpperCase())} maxLength={4} required />
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">{t('pipelines.stages')}</h2>
        <p className="mb-3 text-sm text-muted-foreground">{t('pipelines.stagesHint')}</p>
        <ol className="flex flex-col gap-3" aria-label={t('pipelines.stages')}>
          {rows.map((r, i) => (
            <li key={r.key} className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex items-center gap-2">
                <span className="w-6 text-sm font-semibold text-muted-foreground">{i + 1}.</span>
                <Input aria-label={t('pipelines.stageName', { n: i + 1 })} value={r.name} maxLength={80}
                  onChange={(e) => set(i, { name: e.target.value })} />
                <button type="button" className="rounded-md p-2 hover:bg-accent disabled:opacity-30" disabled={i === 0}
                  aria-label={t('pipelines.moveUp', { n: i + 1 })} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
                <button type="button" className="rounded-md p-2 hover:bg-accent disabled:opacity-30" disabled={i === rows.length - 1}
                  aria-label={t('pipelines.moveDown', { n: i + 1 })} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
                <button type="button" className="rounded-md p-2 text-urgent hover:bg-urgent-tint"
                  aria-label={t('pipelines.removeStage', { n: i + 1 })} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 pl-8">
                <label className="flex items-center gap-2 text-sm">
                  {t('pipelines.maxDays')}
                  <Input type="number" min={1} className="h-9 w-20" aria-label={t('pipelines.maxDaysOf', { n: i + 1 })}
                    value={r.maxDays} onChange={(e) => set(i, { maxDays: e.target.value })} />
                </label>
                <CheckRow label={t('pipelines.optional')} checked={r.isOptional} onChange={(e) => set(i, { isOptional: e.target.checked })} />
                <CheckRow label={t('pipelines.final')} checked={r.isFinal} onChange={(e) => set(i, { isFinal: e.target.checked })} />
              </div>
            </li>
          ))}
        </ol>
        <SecondaryButton className="mt-3" onClick={() => setRows([...rows, newRow()])}>{t('pipelines.addStage')}</SecondaryButton>
        {pipeline && <p className="mt-2 text-xs text-muted-foreground">{t('pipelines.removedKept')}</p>}
      </Card>

      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="sm:w-auto" disabled={save.isPending}>{save.isPending ? t('saving') : t('pipelines.save')}</Button>
        {pipeline && (
          <SecondaryButton
            className="border-urgent/40 text-urgent hover:bg-urgent-tint"
            disabled={archive.isPending}
            onClick={async () => {
              if (await confirm({ title: t('pipelines.archiveConfirm', { name: pipeline.name }), confirmLabel: t('pipelines.archive'), destructive: true })) archive.mutate();
            }}
          >
            {t('pipelines.archive')}
          </SecondaryButton>
        )}
      </div>
    </form>
  );
}
