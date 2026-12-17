import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useOutletContext } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIONS, MODULES, type MeResponse, type Permission, type Role } from '@obh/shared';
import { ApiError, createRole, listRoles, updateRole } from '../../lib/api.ts';
import { Button, Card, ErrorText, Field } from '../../components/ui.tsx';
import { isOwner } from '../businesses/common.ts';
import { roleName } from '../businesses/MembersSection.tsx';

// Roles and their permissions (API_Documentation.md §5 /roles; PRD USR-1 "including custom roles").
// Owner only. Money amounts stay hidden unless the member's "can see money" is ticked (USR-2).
export function RolesPage() {
  const { t } = useTranslation();
  const me = useOutletContext<MeResponse>();
  const queryClient = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: listRoles, enabled: isOwner(me) });
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const add = useMutation({
    mutationFn: () => createRole({ name: name.trim(), permissions: [] }),
    onSuccess: () => {
      setName('');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => setError(err instanceof ApiError && err.code === 'ALREADY_EXISTS' ? t('roles.nameTaken') : t('saveFailed')),
  });

  if (!isOwner(me)) return <Navigate to="/" replace />;
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <h1 className="text-[22px] leading-7 font-bold">{t('roles.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('roles.intro')}</p>
      </div>
      {roles.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      {roles.data?.map((r) => <RoleCard key={r.id} role={r} />)}
      <Card>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            if (name.trim()) add.mutate();
          }}
        >
          <Field id="new-role" label={t('roles.newRole')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={add.isPending}>{t('roles.add')}</Button>
        </form>
      </Card>
    </section>
  );
}

const key = (p: { module: string; action: string }) => `${p.module}.${p.action}`;

function RoleCard({ role }: { role: Role }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [perms, setPerms] = useState(() => new Map(role.permissions.map((p) => [key(p), p])));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const changed =
    perms.size !== role.permissions.length || role.permissions.some((p) => !perms.has(key(p)));

  const save = useMutation({
    mutationFn: () => updateRole(role.id, { version: role.version, permissions: [...perms.values()] }),
    onSuccess: (saved) => {
      queryClient.setQueryData<Role[]>(['roles'], (old) => old?.map((r) => (r.id === saved.id ? saved : r)));
      setPerms(new Map(saved.permissions.map((p) => [key(p), p])));
      setMessage(t('saved'));
    },
    onError: (err) => {
      setError(err instanceof ApiError && err.code === 'VERSION_CONFLICT' ? t('conflict') : t('saveFailed'));
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
  });

  function toggle(module: Permission['module'], action: Permission['action']) {
    setMessage('');
    const next = new Map(perms);
    const k = key({ module, action });
    if (next.has(k)) next.delete(k);
    else next.set(k, { module, action, scope: 'all' });
    setPerms(next);
  }

  return (
    <Card>
      <h2 className="mb-2 text-lg font-semibold">{roleName(role.name, t)}</h2>
      <ul className="divide-y divide-border" aria-label={t('roles.permissionsOf', { name: roleName(role.name, t) })}>
        {MODULES.map((module) => (
          <li key={module} className="py-2">
            <p className="mb-1 text-sm font-medium">{t(`modules.${module}`)}</p>
            <div className="flex flex-wrap gap-1">
              {ACTIONS.map((action) => {
                const on = perms.has(key({ module, action }));
                return (
                  <button
                    key={action}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${t(`modules.${module}`)}: ${t(`roles.actions.${action}`)}`}
                    onClick={() => toggle(module, action)}
                    className={`rounded-full border px-3 py-1 text-sm ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground'}`}
                  >
                    {t(`roles.actions.${action}`)}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      <ErrorText>{error}</ErrorText>
      {message && <p role="status" className="text-sm text-link">{message}</p>}
      {changed && (
        <Button className="mt-2" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? t('saving') : t('roles.save')}
        </Button>
      )}
    </Card>
  );
}
