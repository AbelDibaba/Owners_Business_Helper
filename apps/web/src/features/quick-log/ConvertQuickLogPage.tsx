import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GENERAL, QUICK_LOG_TARGETS, type ConvertQuickLogRequest, type DuplicateDetails, type MeResponse, type MoneyEntry, type QuickLog,
  type QuickLogTarget,
} from '@obh/shared';
import { ApiError, convertQuickLog, getQuickLog } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { TaskFields, emptyDraft, type TaskDraft } from '../tasks/TaskFields.tsx';
import { useAssignees } from '../tasks/common.tsx';
import { MoneyFields, cleanAmount, cleanRate, emptyMoneyDraft, type MoneyDraft } from '../money/MoneyFields.tsx';
import { addisToday, formatMoney, useChannelLabel } from '../money/common.tsx';
import { EscalationFields, emptyEscalationDraft, escalationBody, type EscalationDraft } from '../escalations/EscalationFields.tsx';
import { isOwner } from '../businesses/common.ts';
import { firstLine, quickLogPath, recordPath, useTargetLabel } from './common.tsx';
import { useModels } from '../shipments/common.tsx';
import { useLocations } from '../units/common.tsx';

const MODULE: Record<QuickLogTarget, string> = { task: 'tasks', money_entry: 'money', escalation: 'escalations', unit: 'units' };

// Turn a quick log into a task, money entry, escalation or unit (API POST
// /businesses/{id}/quick-logs/{id}/convert; PRD principle 9). Agreed on Day 14: the record's usual
// form opens filled from the quick log; saving creates it, moves the photos and links the two in
// one step. A General quick log picks a business for a money entry, escalation or unit (units since Day 19).
export function ConvertQuickLogPage() {
  const { t } = useTranslation();
  const { space = '', quickLogId = '', target = '' } = useParams();
  const log = useQuery({ queryKey: ['quick-log', space, quickLogId], queryFn: () => getQuickLog(space, quickLogId) });
  if (!(QUICK_LOG_TARGETS as readonly string[]).includes(target)) return <Navigate to={`/quick-log/${space}/${quickLogId}`} replace />;
  if (log.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (log.isError) {
    const missing = log.error instanceof ApiError && log.error.status === 404;
    return <p className="text-urgent">{missing ? t('quickLog.notFound') : t('loadFailed')}</p>;
  }
  return <ConvertForm log={log.data} space={space} target={target as QuickLogTarget} />;
}

function ConvertForm({ log, space, target }: { log: QuickLog; space: string; target: QuickLogTarget }) {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const channelLabel = useChannelLabel();
  const targetLabel = useTargetLabel();

  // Where the new record goes: the quick log's business; from General, a business the person may use.
  const may = (businessId: string) => me.memberships.some((m) => m.businessId === businessId
    && (m.permissions.includes('*') || m.permissions.includes(`${MODULE[target]}.create`)));
  const choices = space === GENERAL
    ? [
      ...(target === 'task' && isOwner(me) ? [{ value: GENERAL, label: t('tasks.general') }] : []),
      ...me.memberships.filter((m) => may(m.businessId)).map((m) => ({ value: m.businessId, label: m.businessName })),
    ]
    : [];
  const [chosen, setChosen] = useState<string | null>(null);
  const where = space === GENERAL ? chosen ?? choices[0]?.value ?? '' : space;
  const assignees = useAssignees(me, target === 'task' ? where : '');

  // Filled from the quick log.
  const title = firstLine(log.text);
  const [task, setTask] = useState<TaskDraft>(() => ({ ...emptyDraft(title), description: log.text === title ? '' : log.text }));
  const [money, setMoney] = useState<MoneyDraft>(() => ({
    ...emptyMoneyDraft(addisToday()), direction: 'out',
    amount: log.amount?.amount.replace(/\.00$/, '') ?? '', currency: log.amount?.currency ?? 'ETB',
    description: log.text.slice(0, 1000), contactId: space !== GENERAL ? log.contact?.id ?? '' : '',
  }));
  const [esc, setEsc] = useState<EscalationDraft>(() => ({
    ...emptyEscalationDraft(), title, description: log.text === title ? '' : log.text,
    amount: log.amount?.amount.replace(/\.00$/, '') ?? '',
  }));
  const [unit, setUnit] = useState({ productId: '', locationId: '', serialNo: '', motorNo: '', batteryNo: '' });
  const models = useModels(target === 'unit' && where !== GENERAL ? where : '');
  const locations = useLocations(target === 'unit' && where !== GENERAL ? where : '');
  const [error, setError] = useState('');
  // One id for the new record, so a retry after a lost answer never makes two.
  const [recordId, setRecordId] = useState(() => crypto.randomUUID());
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setRecordId(crypto.randomUUID()); };

  function body(confirmDuplicate: boolean): ConvertQuickLogRequest {
    const businessId = space === GENERAL && where !== GENERAL ? where : undefined;
    if (target === 'task') {
      return { recordType: 'task', businessId, data: {
        id: recordId, title: task.title.trim(), description: task.description.trim() || null, priority: task.priority,
        assigneeUserId: task.assigneeUserId || null, dueDate: task.dueDate || null,
      } };
    }
    if (target === 'escalation') return { recordType: 'escalation', businessId, data: { ...escalationBody(esc), id: recordId } };
    if (target === 'unit') {
      return { recordType: 'unit', businessId, data: {
        id: recordId, productId: unit.productId || null, locationId: unit.locationId || null,
        serialNo: unit.serialNo.trim() || null, motorNo: unit.motorNo.trim() || null, batteryNo: unit.batteryNo.trim() || null,
      } };
    }
    return { recordType: 'money_entry', businessId, data: {
      id: recordId, direction: money.direction, amount: cleanAmount(money.amount)!, currency: money.currency,
      fxRate: money.currency === 'ETB' ? null : cleanRate(money.fxRate), channel: money.channel || null,
      categoryId: money.categoryId || null, locationId: money.locationId || null, contactId: money.contactId || null,
      entryDate: money.entryDate, description: money.description.trim() || null, referenceNo: money.referenceNo.trim() || null,
      confirmDuplicate,
    } };
  }

  const describe = (e: MoneyEntry) =>
    [formatMoney(e.amount.amount, e.amount.currency), channelLabel(e.channel), e.enteredBy?.name].filter(Boolean).join(' · ');
  const save = useMutation({
    mutationFn: (confirmDuplicate: boolean) => convertQuickLog(space, log.id, body(confirmDuplicate)),
    onSuccess: (res) => {
      queryClient.setQueryData(['quick-log', space, log.id], res.quickLog);
      for (const k of ['quick-logs', 'tasks', 'money', 'escalations', 'documents', 'units', 'unit-counts']) queryClient.invalidateQueries({ queryKey: [k] });
      navigate(recordPath(res.record));
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === 'DUPLICATE_SUSPECTED') {
        const d = err.details as unknown as DuplicateDetails;
        const lines = [...d.matches.map(describe), ...(d.hiddenMatches ? [t('money.duplicateHidden', { count: d.hiddenMatches })] : [])];
        const ok = await confirm({
          title: t('money.duplicateTitle'), description: `${t('money.duplicateText')}\n${lines.join('\n')}`, confirmLabel: t('money.saveAnyway'),
        });
        if (ok) save.mutate(true);
        return;
      }
      if (err instanceof ApiError && err.status === 403) setError(t('quickLog.cannotConvert'));
      else if (err instanceof ApiError && err.details.rule === 'module_off') setError(t('quickLog.targetModuleOff'));
      else if (err instanceof ApiError && err.details.rule === 'quick_log_converted') setError(t('quickLog.alreadyConverted'));
      else if (err instanceof ApiError && err.code === 'DUPLICATE') setError(t('units.chassisUsed'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') setError(t('business.invalid'));
      else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (target === 'task' && !task.title.trim()) return setError(t('escalations.titleRequired'));
    if (target === 'escalation' && !esc.title.trim()) return setError(t('escalations.titleRequired'));
    if (target === 'money_entry') {
      if (!cleanAmount(money.amount)) return setError(t('money.amountRequired'));
      if (money.currency !== 'ETB' && !cleanRate(money.fxRate)) return setError(t('money.rateRequired', { currency: money.currency }));
      if (!money.entryDate) return setError(t('money.dateRequired'));
    }
    save.mutate(false);
  }

  if (log.convertedTo || !log.canChange) {
    return (
      <section className="mx-auto flex max-w-xl flex-col gap-4">
        <Link to={quickLogPath(log)} className="text-sm text-link">← {t('quickLog.one')}</Link>
        <ErrorText>{log.convertedTo ? t('quickLog.alreadyConverted') : t('quickLog.cannotChange')}</ErrorText>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <Link to={quickLogPath(log)} className="text-sm text-link">← {t('quickLog.one')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t(`quickLog.convertTitle.${target}`)}</h1>
      </div>
      <Card className="bg-muted/40">
        <p className="text-xs font-semibold text-muted-foreground uppercase">{t('quickLog.from')}</p>
        <p className="whitespace-pre-wrap break-words">{log.text}</p>
        {log.amount && <p className="font-semibold tabular-nums">{formatMoney(log.amount.amount, log.amount.currency)}</p>}
      </Card>
      {space === GENERAL && choices.length === 0 && <ErrorText>{t('quickLog.noBusinessFor', { what: targetLabel(target) })}</ErrorText>}
      {choices.length > 1 && (
        <SelectField id="convert-business" label={t('quickLog.pickBusiness')} value={where} options={choices}
          onChange={(e) => {
            setChosen(e.target.value);
            setMoney({ ...money, categoryId: '', locationId: '', contactId: '' });
            setTask({ ...task, assigneeUserId: '' });
            setUnit({ ...unit, productId: '', locationId: '' });
            setRecordId(crypto.randomUUID());
          }} />
      )}
      {where && target === 'task' && <TaskFields draft={task} onChange={changed(setTask)} assignees={assignees} idPrefix="convert" />}
      {where && target === 'money_entry' && <MoneyFields businessId={where} draft={money} onChange={changed(setMoney)} idPrefix="convert" />}
      {where && target === 'escalation' && <EscalationFields draft={esc} onChange={changed(setEsc)} idPrefix="convert" />}
      {where && target === 'unit' && (
        <Card className="flex flex-col gap-3">
          <SelectField id="convert-model" label={t('units.model')} value={unit.productId} onChange={(e) => changed(setUnit)({ ...unit, productId: e.target.value })}
            options={[{ value: '', label: t('units.noModel') }, ...(models.data ?? []).filter((m) => m.tracking === 'unit').map((m) => ({ value: m.id, label: m.name }))]} />
          <SelectField id="convert-location" label={t('units.location')} value={unit.locationId} onChange={(e) => changed(setUnit)({ ...unit, locationId: e.target.value })}
            options={[{ value: '', label: t('units.noLocation') }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />
          <Field id="convert-chassis" label={t('units.chassis')} value={unit.serialNo} maxLength={60} onChange={(e) => changed(setUnit)({ ...unit, serialNo: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Field id="convert-motor" label={t('units.motor')} value={unit.motorNo} maxLength={60} onChange={(e) => changed(setUnit)({ ...unit, motorNo: e.target.value })} />
            <Field id="convert-battery" label={t('units.battery')} value={unit.batteryNo} maxLength={60} onChange={(e) => changed(setUnit)({ ...unit, batteryNo: e.target.value })} />
          </div>
        </Card>
      )}
      {log.fileCount > 0 && <p className="text-sm text-muted-foreground">{t('quickLog.photosMove', { count: log.fileCount })}</p>}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={save.isPending || !where}>{save.isPending ? t('saving') : t('quickLog.convert')}</Button>
    </form>
  );
}
