import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { changePassword } from '../../lib/api.ts';
import { Button, ErrorText, Field } from '../../components/ui.tsx';

// Shown after signing in with an owner-issued temporary password (API_Documentation.md §2).
export function ChangePasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 8) return setError(t('changePassword.tooShort'));
    if (next !== confirm) return setError(t('changePassword.noMatch'));
    setBusy(true);
    setError('');
    try {
      await changePassword(current, next);
      queryClient.removeQueries({ queryKey: ['me'] }); // fetch fresh: mustChangePassword is now false
      navigate('/', { replace: true });
    } catch {
      setError(t('changePassword.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-4">
      <h1 className="text-lg font-semibold">{t('changePassword.title')}</h1>
      <p className="text-sm text-muted-foreground">{t('changePassword.intro')}</p>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field id="current" label={t('changePassword.current')} type="password" autoComplete="current-password"
          value={current} onChange={(e) => setCurrent(e.target.value)} />
        <Field id="new" label={t('changePassword.new')} type="password" autoComplete="new-password"
          value={next} onChange={(e) => setNext(e.target.value)} />
        <Field id="confirm" label={t('changePassword.confirm')} type="password" autoComplete="new-password"
          value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy}>{t('changePassword.submit')}</Button>
      </form>
    </main>
  );
}
