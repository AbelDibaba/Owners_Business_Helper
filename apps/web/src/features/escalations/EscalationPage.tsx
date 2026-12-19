import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@obh/shared';
import { ApiError, getEscalation, listActivity, withdrawEscalation } from '../../lib/api.ts';
import { Card, ErrorText, SecondaryButton } from '../../components/ui.tsx';
import { Attachments } from '../documents/Attachments.tsx';
import { NotesSection } from '../notes/NotesSection.tsx';
import { History } from '../../components/History.tsx';
import { DecisionPanel } from './DecisionPanel.tsx';
import { PriorityBadge, StatusBadge, formatMoney, shortDate } from './common.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';

// One escalation with its history (API GET .../escalations/{id} and the activity feed; PRD ESC-1,
// ACT-1), with the one-tap decision buttons (ESC-2, Day 9).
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
  const confirm = useConfirm();
  // An attachment that failed to send from the raise form.
  const location = useLocation();
  const uploadFailed = (location.state as { uploadError?: string } | null)?.uploadError;
  const withdraw = useMutation({
    mutationFn: () => withdrawEscalation(businessId, escalationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['escalations'] });
      navigate('/escalations');
    },
  });

  if (escalation.isPending) return <p className="text-muted-foreground">{t('loading')}</p>;
  if (escalation.isError) {
    const missing = escalation.error instanceof ApiError && escalation.error.status === 404;
    return <p className="text-urgent">{missing ? t('escalations.notFound') : t('loadFailed')}</p>;
  }
  const e = escalation.data;
  const business = me.memberships.find((m) => m.businessId === businessId);
  const mine = e.raisedBy?.id === me.id;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <Link to="/escalations" className="text-sm text-link">← {t('escalations.title')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">{e.code}</span>
          <StatusBadge status={e.status} />
          <PriorityBadge priority={e.priority} />
        </div>
        <h1 className="text-[22px] leading-7 font-bold">{e.title}</h1>
        <p className="text-sm text-muted-foreground">
          {[business?.businessName, e.type && t(`escalations.types.${e.type}`), e.raisedBy?.name, shortDate(e.createdAt)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <Card>
        {e.amount && <p className="text-2xl font-semibold">{formatMoney(e.amount)}</p>}
        {e.description ? <p className="whitespace-pre-wrap">{e.description}</p> : <p className="text-muted-foreground">{t('escalations.noDescription')}</p>}
        {e.decidedBy && (
          <p className="mt-3 rounded-lg bg-background p-2 text-sm">
            {t(`escalations.decidedBy.${e.status}`, { name: e.decidedBy.name ?? '', date: e.decidedAt ? shortDate(e.decidedAt) : '' })}
            {e.decisionNote && <span className="mt-1 block whitespace-pre-wrap">“{e.decisionNote}”</span>}
          </p>
        )}
      </Card>
      <Attachments businessId={businessId} recordType="escalation" recordId={e.id} />
      <NotesSection space={businessId} recordType="escalation" recordId={e.id} />
      <ErrorText>{uploadFailed}</ErrorText>
      <DecisionPanel escalation={e} me={me} />
      <History follow={{ recordType: 'escalation', recordId: escalationId }} items={history.data} hideSummaryFor={['raised']} />
      {mine && e.status === 'open' && (
        <SecondaryButton
          className="self-start"
          disabled={withdraw.isPending}
          onClick={async () => {
            if (await confirm({ title: t('escalations.withdrawConfirm'), confirmLabel: t('escalations.withdraw'), destructive: true })) withdraw.mutate();
          }}
        >
          {t('escalations.withdraw')}
        </SecondaryButton>
      )}
    </section>
  );
}
