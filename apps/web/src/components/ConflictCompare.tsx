import { useTranslation } from 'react-i18next';
import { Button, SecondaryButton } from './ui.tsx';

export type CompareRow = { label: string; theirs: string; mine: string };

/**
 * "Changed by someone else after you opened it" (PRD CNF-3): both versions side by side, rows that
 * differ marked; the person keeps theirs or saves theirs over with mine. Nothing is overwritten
 * without this step. Reusable on any record page (agreed on Day 18; shipments first).
 */
export function ConflictCompare({ rows, busy, onKeepTheirs, onUseMine }: {
  rows: CompareRow[];
  busy?: boolean;
  onKeepTheirs: () => void;
  onUseMine: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section role="alertdialog" aria-labelledby="conflict-title" className="flex flex-col gap-3 rounded-xl border border-high/40 bg-high-tint p-3">
      <h3 id="conflict-title" className="font-semibold">{t('conflictCompare.title')}</h3>
      <p className="text-sm">{t('conflictCompare.hint')}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1 pr-2 font-medium" scope="col"><span className="sr-only">{t('conflictCompare.field')}</span></th>
            <th className="py-1 pr-2 font-medium" scope="col">{t('conflictCompare.theirs')}</th>
            <th className="py-1 font-medium" scope="col">{t('conflictCompare.mine')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const differs = r.theirs !== r.mine;
            return (
              <tr key={r.label} className={differs ? 'font-semibold' : 'text-muted-foreground'}>
                <th scope="row" className="py-1 pr-2 text-left font-medium">{r.label}</th>
                <td className="py-1 pr-2">{r.theirs || '—'}</td>
                <td className="py-1">{r.mine || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        <SecondaryButton disabled={busy} onClick={onKeepTheirs}>{t('conflictCompare.keepTheirs')}</SecondaryButton>
        <Button className="sm:w-auto" disabled={busy} onClick={onUseMine}>{t('conflictCompare.useMine')}</Button>
      </div>
    </section>
  );
}
