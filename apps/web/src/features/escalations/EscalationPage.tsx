import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { ApiError, getEscalation, listActivity, withdrawEscalation } from '../../lib/api.ts';
import { Card, SecondaryButton } from '../../components/ui.tsx';
import { PriorityBadge, StatusBadge, formatMoney, shortDate } from './common.tsx';

// One escalation with its history (API GET .../escalations/{id} and the activity feed; PRD ESC-1,
// ACT-1). The one-tap decision buttons are added on Day 9.
export function EscalationPage() {
  const { t } = useTranslation();
  const { businessId = '', escalationId = '' } = useParams();
  const me = useOutletContext<MeResponse>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const escalation = useQuery({ queryKey: ['escalation', escalationId], queryFn: () => getEscalation(businessId, escalationId) });
  const history = useQuery({
    queryKey: ['activity', 'escalation', escalationId],
    queryFn: () => listActivity(businessId, { recordType: 'escalation', recordId: escalationId }),
  });
  const withdraw = useMutation({
    mutationFn: () => withdrawEscalation(businessId, escalationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['escalations'] });
      navigate('/escalations');
    },
  });

  if (escalation.isPending) return <p className="text-slate-600">{t('loading')}</p>;
  if (escalation.isError) {
    const missing = escalation.error instanceof ApiError && escalation.error.status === 404;
    return <p className="text-red-700">{missing ? t('escalations.notFound') : t('loadFailed')}</p>;
  }
  const e = escalation.data;
  const business = me.memberships.find((m) => m.businessId === businessId);
  const mine = e.raisedBy?.id === me.id;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to="/escalations" className="text-sm text-emerald-800">← {t('escalations.title')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-500">{e.code}</span>
          <StatusBadge status={e.status} />
          <PriorityBadge priority={e.priority} />
        </div>
        <h1 className="text-xl font-semibold">{e.title}</h1>
        <p className="text-sm text-slate-600">
          {[business?.businessName, e.type && t(`escalations.types.${e.type}`), e.raisedBy?.name, shortDate(e.createdAt)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <Card>
        {e.amount && <p className="text-2xl font-semibold">{formatMoney(e.amount)}</p>}
        {e.description ? <p className="whitespace-pre-wrap">{e.description}</p> : <p className="text-slate-500">{t('escalations.noDescription')}</p>}
        {e.decidedBy && (
          <p className="mt-3 rounded-lg bg-slate-50 p-2 text-sm">
            {t(`escalations.decidedBy.${e.status}`, { name: e.decidedBy.name ?? '', date: e.decidedAt ? shortDate(e.decidedAt) : '' })}
            {e.decisionNote && <span className="mt-1 block whitespace-pre-wrap">“{e.decisionNote}”</span>}
          </p>
        )}
      </Card>
      <Card>
        <h2 className="mb-2 text-lg font-semibold">{t('escalations.history')}</h2>
        <ol className="flex flex-col gap-2" aria-label={t('escalations.history')}>
          {history.data?.map((a) => (
            <li key={a.id} className="text-sm">
              <span className="font-medium">{a.actor?.name ?? t('escalations.someone')}</span>{' '}
              {t(`activity.${a.action}`, { defaultValue: a.action })}
              <span className="text-slate-500"> · {shortDate(a.createdAt)}</span>
              {a.summary && a.action !== 'raised' && <span className="block whitespace-pre-wrap text-slate-700">{a.summary}</span>}
            </li>
          ))}
        </ol>
      </Card>
      {mine && e.status === 'open' && (
        <SecondaryButton
          className="self-start"
          disabled={withdraw.isPending}
          onClick={() => window.confirm(t('escalations.withdrawConfirm')) && withdraw.mutate()}
        >
          {t('escalations.withdraw')}
        </SecondaryButton>
      )}
    </section>
  );
}
