import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BUSINESS_STATUSES,
  LOCATION_TYPES,
  RUN_MODES,
  type Business,
  type BusinessModule,
  type ChecklistItem,
  type MeResponse,
  type Module,
  type UpdateBusinessRequest,
} from '@obh/shared';
import {
  ApiError,
  archiveBusiness,
  archiveLocation,
  createChecklistItem,
  createLocation,
  getBusiness,
  getModules,
  listChecklist,
  listLocations,
  setModules,
  updateBusiness,
  updateChecklistItem,
} from '../../lib/api.ts';
import { Badge, Button, Card, CheckRow, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { ownsBusiness, statusTone } from './common.ts';
import { LookPicker } from './LookPicker.tsx';
import { BusinessIconTile } from '../../components/BusinessMark.tsx';
import { MembersSection } from './MembersSection.tsx';
import { MoneyCategoriesSection } from './MoneyCategoriesSection.tsx';
import { ContactTypesSection } from './ContactTypesSection.tsx';
import { PipelinesSection } from '../pipelines/PipelinesSection.tsx';
import { ModelsSection } from '../shipments/ModelsSection.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';

// One business: details and status, modules, locations, setup checklist
// (API_Documentation.md §4; PRD BUS-1, BUS-2, BUS-3, CHK-1). Members can read; only the owner edits.
export function BusinessSettingsPage() {
  const { t } = useTranslation();
  const { businessId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const canEdit = ownsBusiness(me, businessId);
  const business = useQuery({ queryKey: ['business', businessId], queryFn: () => getBusiness(businessId) });

  if (business.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (business.isError) {
    const notFound = business.error instanceof ApiError && business.error.status === 404;
    return <p className="text-urgent">{notFound ? t('business.notFound') : t('loadFailed')}</p>;
  }
  const b = business.data;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to="/businesses" className="text-sm text-link">← {t('businesses.title')}</Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <BusinessIconTile color={b.color} icon={b.icon} />
          <h1 className="text-[22px] leading-7 font-bold">{b.name}</h1>
          <Badge tone={statusTone(b.status)}>{t(`business.status.${b.status}`)}</Badge>
          {b.archivedAt && <Badge>{t('business.archived')}</Badge>}
        </div>
      </div>
      <ChecklistSection businessId={businessId} canEdit={canEdit} />
      <MembersSection businessId={businessId} canEdit={canEdit && !b.archivedAt} />
      <DetailsSection business={b} canEdit={canEdit} />
      <ModulesSection businessId={businessId} canEdit={canEdit} />
      <LocationsSection businessId={businessId} canEdit={canEdit} />
      {!b.archivedAt && <PipelinesSection businessId={businessId} canEdit={canEdit} />}
      {!b.archivedAt && <ModelsSection businessId={businessId} me={me} />}
      {canEdit && !b.archivedAt && <MoneyCategoriesSection businessId={businessId} />}
      {canEdit && !b.archivedAt && <ContactTypesSection businessId={businessId} />}
      {canEdit && !b.archivedAt && <ArchiveSection business={b} />}
    </section>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <h2 className="mb-2 text-lg font-semibold">{children}</h2>;
}

// ---------------------------------------------------------------- details

function DetailsSection({ business, canEdit }: { business: Business; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => toForm(business));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => setForm(toForm(business)), [business]);

  const save = useMutation({
    mutationFn: (body: UpdateBusinessRequest) => updateBusiness(business.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(['business', business.id], updated);
      queryClient.invalidateQueries({ queryKey: ['businesses'] });
      queryClient.invalidateQueries({ queryKey: ['me'] });
      setMessage(t('saved'));
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        // Someone saved first: show their version and let the owner redo the change.
        queryClient.setQueryData(['business', business.id], err.details.current as Business);
        setError(t('conflict'));
      } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        setError(t('business.invalid'));
      } else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    save.mutate({
      version: business.version,
      name: form.name.trim(),
      sector: form.sector.trim() || null,
      status: form.status,
      runMode: (form.runMode || null) as UpdateBusinessRequest['runMode'],
      tin: form.tin.trim() || null,
      licenseNo: form.licenseNo.trim() || null,
      fiscalYearStart: form.fiscalYearStart.trim() || null,
      color: form.color,
      icon: form.icon,
      settings: { holdToConfirmAbove: Number(form.holdToConfirmAbove.replace(/[,\s]/g, '')) },
    });
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const holdValid = /^\d{1,3}(,?\d{3})*$|^\d+$/.test(form.holdToConfirmAbove.trim());
  return (
    <Card>
      <SectionTitle>{t('business.details')}</SectionTitle>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset disabled={!canEdit} className="flex flex-col gap-3">
          <Field id="b-name" label={t('business.name')} value={form.name} onChange={set('name')} required maxLength={120} />
          <SelectField
            id="b-status"
            label={t('business.statusLabel')}
            value={form.status}
            onChange={set('status')}
            options={BUSINESS_STATUSES.map((s) => ({ value: s, label: t(`business.status.${s}`) }))}
          />
          <SelectField
            id="b-runMode"
            label={t('business.runMode')}
            value={form.runMode}
            onChange={set('runMode')}
            options={[{ value: '', label: '—' }, ...RUN_MODES.map((m) => ({ value: m, label: t(`business.runModes.${m}`) }))]}
          />
          <Field id="b-sector" label={t('business.sector')} value={form.sector} onChange={set('sector')} maxLength={80} />
          <Field id="b-tin" label={t('business.tin')} value={form.tin} onChange={set('tin')} maxLength={40} inputMode="numeric" />
          <Field id="b-license" label={t('business.licenseNo')} value={form.licenseNo} onChange={set('licenseNo')} maxLength={60} />
          <Field
            id="b-fy"
            label={t('business.fiscalYearStart')}
            hint={t('business.fiscalYearStartHint')}
            value={form.fiscalYearStart}
            onChange={set('fiscalYearStart')}
            placeholder="07-08"
            pattern="(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])"
          />
          <LookPicker idPrefix="b" color={form.color} icon={form.icon} onChange={(look) => setForm({ ...form, ...look })} />
          <Field
            id="b-hold"
            label={t('business.holdAbove')}
            hint={t('business.holdAboveHint')}
            value={form.holdToConfirmAbove}
            onChange={set('holdToConfirmAbove')}
            inputMode="numeric"
            aria-invalid={!holdValid}
            required
          />
        </fieldset>
        <ErrorText>{error}</ErrorText>
        {message && <p role="status" className="text-sm text-link">{message}</p>}
        {canEdit && <Button type="submit" disabled={save.isPending || !holdValid}>{save.isPending ? t('saving') : t('save')}</Button>}
      </form>
    </Card>
  );
}

const toForm = (b: Business) => ({
  name: b.name,
  sector: b.sector ?? '',
  status: b.status,
  runMode: b.runMode ?? '',
  tin: b.tin ?? '',
  licenseNo: b.licenseNo ?? '',
  fiscalYearStart: b.fiscalYearStart ?? '',
  color: b.color,
  icon: b.icon,
  holdToConfirmAbove: b.settings.holdToConfirmAbove.toLocaleString('en-US'),
});

// ---------------------------------------------------------------- modules

function ModulesSection({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const modules = useQuery({ queryKey: ['modules', businessId], queryFn: () => getModules(businessId) });
  const key = ['modules', businessId];
  const toggle = useMutation({
    mutationFn: (m: { module: Module; enabled: boolean }) => setModules(businessId, [m]),
    // Show the switch change at once; the server's answer then replaces it.
    onMutate: (m) =>
      queryClient.setQueryData<BusinessModule[]>(key, (old) => old?.map((x) => (x.module === m.module ? m : x))),
    onSuccess: (data) => queryClient.setQueryData(key, data),
    onError: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  return (
    <Card>
      <SectionTitle>{t('business.modules')}</SectionTitle>
      <p className="mb-1 text-sm text-muted-foreground">{t('business.modulesHint')}</p>
      {modules.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      <ul className="divide-y divide-border">
        {modules.data?.map((m) => (
          <li key={m.module}>
            <CheckRow
              label={t(`modules.${m.module}`)}
              checked={m.enabled}
              disabled={!canEdit || toggle.isPending}
              onChange={(e) => toggle.mutate({ module: m.module, enabled: e.target.checked })}
            />
          </li>
        ))}
      </ul>
      {toggle.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
    </Card>
  );
}

// ---------------------------------------------------------------- locations

function LocationsSection({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const locations = useQuery({ queryKey: ['locations', businessId], queryFn: () => listLocations(businessId) });
  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [town, setTown] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['locations', businessId] });

  const add = useMutation({
    mutationFn: () => createLocation(businessId, { name: name.trim(), type: type || null, town: town.trim() || null }),
    onSuccess: () => {
      setName('');
      setType('');
      setTown('');
      refresh();
    },
  });
  const archive = useMutation({ mutationFn: (id: string) => archiveLocation(businessId, id), onSuccess: refresh });

  return (
    <Card>
      <SectionTitle>{t('business.locations')}</SectionTitle>
      {locations.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('location.none')}</p>}
      <ul className="mb-3 divide-y divide-border" aria-label={t('business.locations')}>
        {locations.data?.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              <span className="block font-medium">{l.name}</span>
              <span className="block text-sm text-muted-foreground">
                {[l.type && t(`location.types.${l.type}`, { defaultValue: l.type }), l.town].filter(Boolean).join(' · ')}
              </span>
            </span>
            {canEdit && (
              <SecondaryButton onClick={() => archive.mutate(l.id)} disabled={archive.isPending}>
                {t('location.remove')}
              </SecondaryButton>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          className="flex flex-col gap-3 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) add.mutate();
          }}
        >
          <Field id="loc-name" label={t('location.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          <SelectField
            id="loc-type"
            label={t('location.type')}
            value={type}
            onChange={(e) => setType(e.target.value)}
            options={[{ value: '', label: '—' }, ...LOCATION_TYPES.map((x) => ({ value: x, label: t(`location.types.${x}`) }))]}
          />
          <Field id="loc-town" label={t('location.town')} value={town} onChange={(e) => setTown(e.target.value)} maxLength={80} />
          {add.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
          <SecondaryButton type="submit" disabled={add.isPending}>{t('location.add')}</SecondaryButton>
        </form>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- setup checklist

function ChecklistSection({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const items = useQuery({ queryKey: ['checklist', businessId], queryFn: () => listChecklist(businessId) });
  const [title, setTitle] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['checklist', businessId] });

  const tick = useMutation({
    mutationFn: (item: ChecklistItem) => updateChecklistItem(businessId, item.id, { version: item.version, done: !item.doneAt }),
    // Tick the box at once; the saved item (with its new version) then replaces it.
    onMutate: (item) =>
      queryClient.setQueryData<ChecklistItem[]>(['checklist', businessId], (old) =>
        old?.map((x) => (x.id === item.id ? { ...x, doneAt: x.doneAt ? null : new Date().toISOString() } : x))),
    onSuccess: (saved) =>
      queryClient.setQueryData<ChecklistItem[]>(['checklist', businessId], (old) => old?.map((x) => (x.id === saved.id ? saved : x))),
    onError: refresh,
  });
  const add = useMutation({
    mutationFn: () => createChecklistItem(businessId, { title: title.trim() }),
    onSuccess: () => {
      setTitle('');
      refresh();
    },
  });

  const done = items.data?.filter((i) => i.doneAt).length ?? 0;
  const total = items.data?.length ?? 0;
  if (total === 0 && !canEdit) return null;

  return (
    <Card>
      <SectionTitle>{t('checklist.title')}</SectionTitle>
      {total > 0 && (
        <div className="mb-2">
          <p className="text-sm text-muted-foreground">{t('checklist.progress', { done, total })}</p>
          <div className="mt-1 h-2 rounded-full bg-muted" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
            <div className="h-2 rounded-full bg-primary" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        </div>
      )}
      <ul className="divide-y divide-border" aria-label={t('checklist.title')}>
        {items.data?.map((i) => (
          <li key={i.id}>
            <CheckRow
              label={<span className={i.doneAt ? 'text-muted-foreground line-through' : ''}>{i.title}</span>}
              hint={i.dueDate ? t('checklist.due', { date: i.dueDate }) : undefined}
              checked={!!i.doneAt}
              disabled={!canEdit || tick.isPending}
              onChange={() => tick.mutate(i)}
            />
          </li>
        ))}
      </ul>
      {tick.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
      {canEdit && (
        <form
          className="mt-3 flex gap-2 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) add.mutate();
          }}
        >
          <input
            aria-label={t('checklist.newItem')}
            placeholder={t('checklist.newItem')}
            className="min-w-0 flex-1 rounded-lg border border-input px-3 py-2"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
          />
          <SecondaryButton type="submit" disabled={add.isPending}>{t('checklist.add')}</SecondaryButton>
        </form>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- archive

function ArchiveSection({ business }: { business: Business }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const archive = useMutation({
    mutationFn: () => archiveBusiness(business.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['me'] });
      queryClient.invalidateQueries({ queryKey: ['businesses'] });
      navigate('/businesses');
    },
  });
  return (
    <Card>
      <SectionTitle>{t('business.archiveTitle')}</SectionTitle>
      <p className="mb-3 text-sm text-muted-foreground">{t('business.archiveHint')}</p>
      <SecondaryButton
        className="border-urgent/40 text-urgent hover:bg-urgent-tint"
        disabled={archive.isPending}
        onClick={async () => {
          if (await confirm({ title: t('business.archiveConfirm', { name: business.name }), confirmLabel: t('business.archive'), destructive: true })) archive.mutate();
        }}
      >
        {t('business.archive')}
      </SecondaryButton>
      {archive.isError && <ErrorText>{t('saveFailed')}</ErrorText>}
    </Card>
  );
}
