import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Location, Member, Role } from '@obh/shared';
import {
  ApiError,
  inviteMember,
  listLocations,
  listMembers,
  listRoles,
  removeMember,
  resetMemberPassword,
  updateMember,
} from '../../lib/api.ts';
import { Badge, Button, Card, CheckRow, ErrorText, Field, SecondaryButton, SelectField } from '../../components/ui.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';

// People in a business: invite by phone with a temporary password, role, money visibility,
// locations, reset password, remove (API_Documentation.md §5; PRD USR-1, USR-2).

/** +251911234567 → 0911 234 567, the way people write it. */
export const localPhone = (e164: string) =>
  e164.startsWith('+251') ? `0${e164.slice(4, 7)} ${e164.slice(7, 10)} ${e164.slice(10)}` : e164;

type Notice = { name: string; phone: string; password: string | null };

export function MembersSection({ businessId, canEdit }: { businessId: string; canEdit: boolean }) {
  const { t } = useTranslation();
  const members = useQuery({ queryKey: ['members', businessId], queryFn: () => listMembers(businessId) });
  const roles = useQuery({ queryKey: ['roles'], queryFn: listRoles, enabled: canEdit });
  const locations = useQuery({ queryKey: ['locations', businessId], queryFn: () => listLocations(businessId) });
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('members.title')}</h2>
        {canEdit && !inviting && !notice && (
          <SecondaryButton onClick={() => setInviting(true)}>{t('members.invite')}</SecondaryButton>
        )}
      </div>

      {notice && <PasswordNotice notice={notice} onDone={() => setNotice(null)} />}
      {inviting && roles.data && (
        <InviteForm
          businessId={businessId}
          roles={roles.data}
          locations={locations.data ?? []}
          onCancel={() => setInviting(false)}
          onInvited={(n) => {
            setInviting(false);
            setNotice(n);
          }}
        />
      )}

      {members.isPending && <p className="text-muted-foreground">{t('loading')}</p>}
      <ul className="divide-y divide-border" aria-label={t('members.title')}>
        {members.data?.map((m) => (
          <MemberRow
            key={m.membershipId}
            businessId={businessId}
            member={m}
            canEdit={canEdit && !m.isOwner}
            roles={roles.data ?? []}
            locations={locations.data ?? []}
            onPassword={setNotice}
          />
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- temporary password, shown once

function PasswordNotice({ notice, onDone }: { notice: Notice; onDone: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const message = notice.password
    ? t('members.message', { url: window.location.origin, phone: localPhone(notice.phone), password: notice.password })
    : '';

  return (
    <div role="status" className="mb-3 rounded-xl border border-border bg-accent p-3">
      {notice.password ? (
        <>
          <p className="font-medium">{t('members.passwordFor', { name: notice.name })}</p>
          <p className="my-2 select-all rounded-lg bg-card px-3 py-2 text-center font-mono text-2xl tracking-wider" aria-label={t('members.temporaryPassword')}>
            {notice.password}
          </p>
          <p className="mb-2 text-sm text-foreground">{t('members.passwordOnce')}</p>
          <div className="flex flex-wrap gap-2">
            <SecondaryButton
              onClick={async () => {
                await navigator.clipboard?.writeText(message).catch(() => undefined);
                setCopied(true);
              }}
            >
              {copied ? t('members.copied') : t('members.copyMessage')}
            </SecondaryButton>
            <SecondaryButton onClick={onDone}>{t('members.done')}</SecondaryButton>
          </div>
        </>
      ) : (
        <>
          <p className="mb-2">{t('members.existingLogin', { name: notice.name })}</p>
          <SecondaryButton onClick={onDone}>{t('members.done')}</SecondaryButton>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- invite

function InviteForm({
  businessId, roles, locations, onCancel, onInvited,
}: {
  businessId: string;
  roles: Role[];
  locations: Location[];
  onCancel: () => void;
  onInvited: (n: Notice) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [roleId, setRoleId] = useState(roles.find((r) => r.name === 'Manager')?.id ?? roles[0]?.id ?? '');
  const [canSeeMoney, setCanSeeMoney] = useState(false);
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [error, setError] = useState('');

  const invite = useMutation({
    mutationFn: () =>
      inviteMember(businessId, {
        fullName: fullName.trim(), phone, roleId, canSeeMoney, locationIds: locationIds.length ? locationIds : null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['members', businessId] });
      onInvited({ name: res.member.fullName ?? fullName, phone: res.member.phone, password: res.temporaryPassword });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'ALREADY_EXISTS') setError(t('members.alreadyMember'));
      else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        const fields = (err.details.fields as Array<{ path: string }> | undefined) ?? [];
        setError(fields.some((f) => f.path === 'phone') ? t('signIn.invalidPhone') : t('business.invalid'));
      } else setError(t('saveFailed'));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    invite.mutate();
  }

  return (
    <form onSubmit={submit} className="mb-3 flex flex-col gap-3 rounded-xl border border-border p-3" aria-label={t('members.invite')}>
      <Field id="inv-name" label={t('members.fullName')} value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={120} />
      <Field
        id="inv-phone"
        label={t('signIn.phone')}
        hint={t('signIn.phoneHint')}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        required
        type="tel"
        inputMode="tel"
        autoComplete="off"
      />
      <SelectField id="inv-role" label={t('members.role')} value={roleId} onChange={(e) => setRoleId(e.target.value)} options={roleOptions(roles, t)} />
      <CheckRow label={t('members.canSeeMoney')} hint={t('members.canSeeMoneyHint')} checked={canSeeMoney} onChange={(e) => setCanSeeMoney(e.target.checked)} />
      <LocationPicker locations={locations} value={locationIds} onChange={setLocationIds} />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button type="submit" disabled={invite.isPending}>{invite.isPending ? t('saving') : t('members.sendInvite')}</Button>
        <SecondaryButton onClick={onCancel}>{t('cancel')}</SecondaryButton>
      </div>
    </form>
  );
}

/** Standard role names are translated; custom roles show the name the owner gave them. */
export const roleName = (name: string, t: TFunction) =>
  t(`roles.names.${name}`, { defaultValue: name });
const roleOptions = (roles: Role[], t: TFunction) =>
  roles.map((r) => ({ value: r.id, label: roleName(r.name, t) }));

function LocationPicker({ locations, value, onChange }: { locations: Location[]; value: string[]; onChange: (ids: string[]) => void }) {
  const { t } = useTranslation();
  if (locations.length === 0) return null;
  return (
    <fieldset>
      <legend className="text-sm font-medium text-foreground">{t('members.locations')}</legend>
      <p className="text-xs text-muted-foreground">{t('members.locationsHint')}</p>
      {locations.map((l) => (
        <CheckRow
          key={l.id}
          label={l.name}
          checked={value.includes(l.id)}
          onChange={(e) => onChange(e.target.checked ? [...value, l.id] : value.filter((x) => x !== l.id))}
        />
      ))}
    </fieldset>
  );
}

// ---------------------------------------------------------------- one member

function MemberRow({
  businessId, member: m, canEdit, roles, locations, onPassword,
}: {
  businessId: string;
  member: Member;
  canEdit: boolean;
  roles: Role[];
  locations: Location[];
  onPassword: (n: Notice) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [roleId, setRoleId] = useState(m.roleId);
  const [canSeeMoney, setCanSeeMoney] = useState(m.canSeeMoney);
  const [locationIds, setLocationIds] = useState<string[]>(m.locationIds ?? []);
  const [error, setError] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['members', businessId] });

  const save = useMutation({
    mutationFn: () =>
      updateMember(businessId, m.membershipId, {
        version: m.version, roleId, canSeeMoney, locationIds: locationIds.length ? locationIds : null,
      }),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
    onError: (err) => {
      setError(err instanceof ApiError && err.code === 'VERSION_CONFLICT' ? t('conflict') : t('saveFailed'));
      refresh();
    },
  });
  const confirm = useConfirm();
  const reset = useMutation({
    mutationFn: () => resetMemberPassword(businessId, m.userId),
    onSuccess: (res) => {
      refresh();
      onPassword({ name: m.fullName ?? localPhone(m.phone), phone: m.phone, password: res.temporaryPassword });
    },
    onError: (err) => setError(err instanceof ApiError && err.status === 403 ? t('members.resetRefused') : t('saveFailed')),
  });
  const remove = useMutation({ mutationFn: () => removeMember(businessId, m.membershipId), onSuccess: refresh });

  const roleLabel = roleName(m.roleName, t);

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{m.fullName ?? localPhone(m.phone)}</span>
        <Badge tone={m.isOwner ? 'emerald' : 'slate'}>{roleLabel}</Badge>
        {!m.isOwner && m.canSeeMoney && <Badge tone="amber">{t('members.seesMoney')}</Badge>}
        {m.mustChangePassword && <Badge tone="amber">{t('members.notSignedInYet')}</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">
        {localPhone(m.phone)}
        {m.locationIds && ` · ${m.locationIds.map((id) => locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ')}`}
      </p>

      {canEdit && !editing && (
        <div className="mt-2 flex flex-wrap gap-2">
          <SecondaryButton onClick={() => setEditing(true)}>{t('members.edit')}</SecondaryButton>
          <SecondaryButton
            disabled={reset.isPending}
            onClick={async () => {
              if (await confirm({ title: t('members.resetConfirm', { name: m.fullName ?? '' }), confirmLabel: t('members.resetPassword'), destructive: true })) reset.mutate();
            }}
          >
            {t('members.resetPassword')}
          </SecondaryButton>
          <SecondaryButton
            className="border-urgent/40 text-urgent hover:bg-urgent-tint"
            disabled={remove.isPending}
            onClick={async () => {
              if (await confirm({ title: t('members.removeConfirm', { name: m.fullName ?? '' }), confirmLabel: t('members.remove'), destructive: true })) remove.mutate();
            }}
          >
            {t('members.remove')}
          </SecondaryButton>
        </div>
      )}

      {editing && (
        <form
          className="mt-2 flex flex-col gap-3 rounded-xl border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            save.mutate();
          }}
        >
          <SelectField id={`role-${m.membershipId}`} label={t('members.role')} value={roleId} onChange={(e) => setRoleId(e.target.value)} options={roleOptions(roles, t)} />
          <CheckRow label={t('members.canSeeMoney')} hint={t('members.canSeeMoneyHint')} checked={canSeeMoney} onChange={(e) => setCanSeeMoney(e.target.checked)} />
          <LocationPicker locations={locations} value={locationIds} onChange={setLocationIds} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? t('saving') : t('save')}</Button>
            <SecondaryButton onClick={() => setEditing(false)}>{t('cancel')}</SecondaryButton>
          </div>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
