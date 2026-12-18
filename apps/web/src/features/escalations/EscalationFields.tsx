import { useTranslation } from 'react-i18next';
import { ESCALATION_TYPES, PRIORITIES, type CreateEscalationRequest } from '@obh/shared';
import { Field, SelectField } from '../../components/ui.tsx';

// The fields of a new escalation, shared by "Raise an escalation" and turning a quick log into one.

export type EscalationDraft = {
  type: CreateEscalationRequest['type'];
  title: string;
  description: string;
  amount: string;
  priority: NonNullable<CreateEscalationRequest['priority']>;
};
export const emptyEscalationDraft = (): EscalationDraft => ({ type: 'approval', title: '', description: '', amount: '', priority: 'normal' });

export function EscalationFields({ draft, onChange, idPrefix }: {
  draft: EscalationDraft; onChange: (d: EscalationDraft) => void; idPrefix: string;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<EscalationDraft>) => onChange({ ...draft, ...patch });
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-foreground">{t('escalations.type')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {ESCALATION_TYPES.map((x) => (
            <label key={x} className={`flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 ${draft.type === x ? 'border-primary ring-1 ring-ring' : 'border-border'}`}>
              <input type="radio" name={`${idPrefix}-type`} className="h-5 w-5 accent-primary" checked={draft.type === x} onChange={() => set({ type: x })} />
              {t(`escalations.types.${x}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id={`${idPrefix}-title`} label={t('escalations.titleLabel')} value={draft.title} onChange={(e) => set({ title: e.target.value })} required maxLength={200} />
      <label htmlFor={`${idPrefix}-description`} className="block">
        <span className="mb-1 block text-sm font-medium text-foreground">{t('escalations.description')}</span>
        <textarea
          id={`${idPrefix}-description`}
          rows={4}
          className="w-full rounded-lg border border-input px-3 py-3 text-base focus:border-ring focus:outline-none"
          value={draft.description}
          onChange={(e) => set({ description: e.target.value })}
          maxLength={4000}
        />
      </label>
      <Field
        id={`${idPrefix}-amount`}
        label={t('escalations.amount')}
        hint={t('escalations.amountHint')}
        value={draft.amount}
        onChange={(e) => set({ amount: e.target.value })}
        inputMode="decimal"
      />
      <SelectField
        id={`${idPrefix}-priority`}
        label={t('escalations.priority')}
        value={draft.priority}
        onChange={(e) => set({ priority: e.target.value as EscalationDraft['priority'] })}
        options={PRIORITIES.map((p) => ({ value: p, label: t(`escalations.priorities.${p}`) }))}
      />
    </>
  );
}

/** The request body from a draft (amount without commas or spaces). */
export const escalationBody = (d: EscalationDraft): CreateEscalationRequest => ({
  type: d.type, title: d.title.trim(), priority: d.priority, description: d.description.trim() || null,
  amount: d.amount.replace(/[,\s]/g, '') || null,
});
