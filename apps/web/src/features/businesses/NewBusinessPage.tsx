import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCATION_TYPES, RUN_MODES, type BusinessColor, type BusinessIcon, type CreateBusinessRequest } from '@obh/shared';
import { createBusiness, listTemplates } from '../../lib/api.ts';
import { Button, CheckRow, ErrorText, Field, SelectField } from '../../components/ui.tsx';
import { BUILT_IN_TEMPLATE_KEYS } from './common.ts';
import { LookPicker, TEMPLATE_LOOKS } from './LookPicker.tsx';

// Create a business from a template (API POST /businesses; PRD BUS-1, CHK-1, principle 5).
export function NewBusinessPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: ['templates'], queryFn: listTemplates });
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [alreadyOperating, setAlreadyOperating] = useState(false);
  const [runMode, setRunMode] = useState<string>('managed');
  const [locationName, setLocationName] = useState('');
  const [locationType, setLocationType] = useState<string>('');
  const [town, setTown] = useState('');
  const [error, setError] = useState('');
  // The creator picks the colour and icon; until they do, the template suggests one.
  const [look, setLook] = useState<{ color: BusinessColor; icon: BusinessIcon } | null>(null);

  const chosen = templateId ?? templates.data?.[0]?.id ?? null;
  const template = templates.data?.find((x) => x.id === chosen);
  const shownLook = look ?? TEMPLATE_LOOKS[BUILT_IN_TEMPLATE_KEYS[chosen ?? ''] ?? 'blank'] ?? TEMPLATE_LOOKS.blank!;

  const create = useMutation({
    mutationFn: (body: CreateBusinessRequest) => createBusiness(body),
    onSuccess: async (business) => {
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await queryClient.invalidateQueries({ queryKey: ['businesses'] });
      navigate(`/businesses/${business.id}`);
    },
    onError: () => setError(t('newBusiness.failed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError(t('newBusiness.nameRequired'));
    create.mutate({
      name: name.trim(),
      templateId: chosen ?? undefined,
      alreadyOperating,
      runMode: runMode as CreateBusinessRequest['runMode'],
      color: shownLook.color,
      icon: shownLook.icon,
      locations: locationName.trim()
        ? [{ name: locationName.trim(), type: locationType || null, town: town.trim() || null }]
        : undefined,
    });
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-5">
      <div>
        <Link to="/businesses" className="text-sm text-link">← {t('businesses.title')}</Link>
        <h1 className="text-[22px] leading-7 font-bold">{t('newBusiness.title')}</h1>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-foreground">{t('newBusiness.template')}</legend>
        {templates.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
        {templates.data?.map((tp) => (
          <label
            key={tp.id}
            className={`flex cursor-pointer gap-3 rounded-xl border bg-card p-3 ${tp.id === chosen ? 'border-primary ring-1 ring-ring' : 'border-border'}`}
          >
            <input type="radio" name="template" className="mt-1 h-5 w-5 accent-primary" checked={tp.id === chosen} onChange={() => setTemplateId(tp.id)} />
            <span>
              <span className="block font-medium">
                {BUILT_IN_TEMPLATE_KEYS[tp.id] ? t(`templates.${BUILT_IN_TEMPLATE_KEYS[tp.id]}.name`) : tp.name}
              </span>
              <span className="block text-sm text-muted-foreground">
                {BUILT_IN_TEMPLATE_KEYS[tp.id] ? t(`templates.${BUILT_IN_TEMPLATE_KEYS[tp.id]}.description`) : tp.description}
              </span>
            </span>
          </label>
        ))}
        {template && (
          <p className="text-xs text-muted-foreground">
            {t('newBusiness.switchesOn', { modules: template.modules.map((m) => t(`modules.${m}`)).join(', ') })}
            {template.checklist.length > 0 && ` ${t('newBusiness.checklistCount', { count: template.checklist.length })}`}
          </p>
        )}
      </fieldset>

      <Field id="name" label={t('business.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
      <LookPicker idPrefix="new" color={shownLook.color} icon={shownLook.icon} onChange={setLook} />
      <CheckRow
        label={t('newBusiness.alreadyOperating')}
        hint={t('newBusiness.alreadyOperatingHint')}
        checked={alreadyOperating}
        onChange={(e) => setAlreadyOperating(e.target.checked)}
      />
      <SelectField
        id="runMode"
        label={t('business.runMode')}
        value={runMode}
        onChange={(e) => setRunMode(e.target.value)}
        options={RUN_MODES.map((m) => ({ value: m, label: t(`business.runModes.${m}`) }))}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium text-foreground">{t('newBusiness.firstLocation')}</legend>
        <Field id="locationName" label={t('location.name')} value={locationName} onChange={(e) => setLocationName(e.target.value)} maxLength={120} />
        <SelectField
          id="locationType"
          label={t('location.type')}
          value={locationType}
          onChange={(e) => setLocationType(e.target.value)}
          options={[{ value: '', label: '—' }, ...LOCATION_TYPES.map((x) => ({ value: x, label: t(`location.types.${x}`) }))]}
        />
        <Field id="town" label={t('location.town')} value={town} onChange={(e) => setTown(e.target.value)} maxLength={80} />
      </fieldset>

      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={create.isPending}>{create.isPending ? t('saving') : t('newBusiness.submit')}</Button>
    </form>
  );
}
