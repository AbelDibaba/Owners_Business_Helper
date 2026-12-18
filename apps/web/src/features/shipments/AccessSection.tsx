import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, giveAccess, listAccess, removeAccess } from '../../lib/api.ts';
import { Button, Card, ErrorText, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useContacts } from '../contacts/common.tsx';

// "Outside access" on a shipment, for the owner (API GET/POST/DELETE
// /businesses/{id}/records/{recordId}/access; PRD "Owner first", EV step 3). Agreed on Day 20: pick
// the contact (e.g. the clearing agent; it needs a phone); a new login's temporary password is shown
// once to hand over; they may view the shipment, record stages and add files until access is removed.
export function AccessSection({ businessId, recordId }: { businessId: string; recordId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const access = useQuery({ queryKey: ['access', recordId], queryFn: () => listAccess(businessId, recordId) });
  const contacts = useContacts(businessId);
  const [contactId, setContactId] = useState('');
  const [password, setPassword] = useState<{ name: string; phone: string; value: string } | null>(null);
  const [error, setError] = useState('');
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['access', recordId] });
    queryClient.invalidateQueries({ queryKey: ['activity', 'pipeline_record', recordId] });
  };

  const give = useMutation({
    mutationFn: () => giveAccess(businessId, recordId, { contactId }),
    onSuccess: (res) => {
      setContactId('');
      if (res.temporaryPassword) {
        setPassword({ name: res.access.contact.name ?? '', phone: res.access.person.phone ?? '', value: res.temporaryPassword });
      }
      refresh();
    },
    onError: (err) => setError(
      err instanceof ApiError && err.code === 'ALREADY_MEMBER' ? t('access.alreadyMember')
        : err instanceof ApiError && err.code === 'VALIDATION_ERROR' ? t('access.needsPhone') : t('saveFailed')),
  });
  const remove = useMutation({
    mutationFn: (grantId: string) => removeAccess(businessId, recordId, grantId),
    onSuccess: refresh,
    onError: () => setError(t('saveFailed')),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setPassword(null);
    if (!contactId) return setError(t('access.pickContact'));
    give.mutate();
  }

  const given = new Set((access.data ?? []).map((a) => a.contact.id));
  const choices = (contacts.data ?? []).filter((c) => c.phone && !given.has(c.id));
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t('access.title')}</h2>
      <p className="mb-2 text-sm text-muted-foreground">{t('access.hint')}</p>
      {access.isSuccess && access.data.length === 0 && <p className="text-sm text-muted-foreground">{t('access.none')}</p>}
      {access.isSuccess && access.data.length > 0 && (
        <ul className="mb-3 divide-y" aria-label={t('access.title')}>
          {access.data.map((a) => (
            <li key={a.grantId} className="flex items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{a.contact.name}</span>
                <span className="block text-sm text-muted-foreground">{[a.person.phone, t('access.can')].filter(Boolean).join(' · ')}</span>
              </span>
              <SecondaryButton disabled={remove.isPending} className="border-urgent/40 text-urgent hover:bg-urgent-tint"
                onClick={async () => {
                  setError('');
                  if (await confirm({ title: t('access.removeConfirm', { name: a.contact.name ?? '' }), description: t('access.removeHint'), confirmLabel: t('access.remove'), destructive: true })) {
                    remove.mutate(a.grantId);
                  }
                }}>
                {t('access.remove')}
              </SecondaryButton>
            </li>
          ))}
        </ul>
      )}
      {password && (
        <div role="status" className="mb-3 rounded-[10px] border border-high/40 bg-high-tint px-3 py-2 text-sm">
          <p>{t('access.passwordFor', { name: password.name, phone: password.phone })}</p>
          <p className="my-1 font-mono text-lg font-semibold tracking-wider">{password.value}</p>
          <p className="text-muted-foreground">{t('access.passwordOnce')}</p>
        </div>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2" aria-label={t('access.give')}>
        <SelectField id="access-contact" label={t('access.contact')} value={contactId} onChange={(e) => setContactId(e.target.value)}
          options={[{ value: '', label: t('access.pick') }, ...choices.map((c) => ({ value: c.id, label: `${c.name} · ${c.phone}` }))]} />
        {contacts.isSuccess && choices.length === 0 && <p className="text-xs text-muted-foreground">{t('access.noContacts')}</p>}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={give.isPending}>{give.isPending ? t('saving') : t('access.give')}</Button>
      </form>
    </Card>
  );
}
