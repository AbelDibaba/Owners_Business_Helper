import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { normalizeEthiopianPhone } from '@obh/shared';
import { ApiError, signIn } from '../../lib/api.ts';
import { Button, ErrorText, Field } from '../../components/ui.tsx';
import { LanguageToggle } from '../../components/LanguageToggle.tsx';

export function SignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const phoneNumber = normalizeEthiopianPhone(phone);
    if (!phoneNumber) return setError(t('signIn.invalidPhone'));
    setBusy(true);
    setError('');
    try {
      await signIn(phoneNumber, password);
      queryClient.removeQueries({ queryKey: ['me'] });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('signIn.wrong') : t('signIn.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-foreground">{t('appName')}</h1>
        <LanguageToggle />
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <h2 className="text-lg font-medium">{t('signIn.title')}</h2>
        <Field id="phone" label={t('signIn.phone')} hint={t('signIn.phoneHint')} type="tel" inputMode="tel"
          autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} required />
        <Field id="password" label={t('signIn.password')} type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} required />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" disabled={busy}>{busy ? t('signIn.submitting') : t('signIn.submit')}</Button>
      </form>
    </main>
  );
}
