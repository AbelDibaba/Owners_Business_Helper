import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ArrowUpFromLine, Banknote, ListChecks, NotebookPen } from 'lucide-react';
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from '../ui/drawer.tsx';

// The Add sheet (design: "Add · ጨምር"). It lists only what the app can record today (money from
// Day 11, quick log first from Day 14); stage updates and units join it on the days that build them.
export function AddSheet({ trigger }: { trigger: ReactNode }) {
  const { t } = useTranslation();
  const items = [
    { to: '/quick-log/new', label: t('add.quickLog'), Icon: NotebookPen },
    { to: '/money/new', label: t('add.money'), Icon: Banknote },
    { to: '/tasks/new', label: t('add.task'), Icon: ListChecks },
    { to: '/escalations/new', label: t('add.escalation'), Icon: ArrowUpFromLine },
  ];
  return (
    <Drawer>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent>
        <DrawerTitle>{t('add.title')}</DrawerTitle>
        <DrawerDescription className="mb-4">{t('add.hint')}</DrawerDescription>
        <nav aria-label={t('add.title')} className="grid grid-cols-2 gap-3">
          {items.map(({ to, label, Icon }) => (
            <DrawerClose asChild key={to}>
              <Link
                to={to}
                className="flex h-24 flex-col items-center justify-center gap-2 rounded-[14px] border bg-background text-sm font-semibold hover:bg-accent"
              >
                <Icon aria-hidden className="size-6" strokeWidth={1.75} />
                {label}
              </Link>
            </DrawerClose>
          ))}
        </nav>
      </DrawerContent>
    </Drawer>
  );
}
