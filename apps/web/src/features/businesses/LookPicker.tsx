import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { BUSINESS_COLORS, BUSINESS_ICONS, type BusinessColor, type BusinessIcon } from '@obh/shared';
import { BUSINESS_ICON_COMPONENTS, bizStyle } from '../../components/BusinessMark.tsx';
import { cn } from '../../lib/utils.ts';

/** Default look for a built-in template (key from BUILT_IN_TEMPLATE_KEYS). */
export const TEMPLATE_LOOKS: Record<string, { color: BusinessColor; icon: BusinessIcon }> = {
  importAndSales: { color: 'blue', icon: 'bajaj' },
  distribution: { color: 'magenta', icon: 'bottle' },
  structuredOrganization: { color: 'teal', icon: 'bank' },
  blank: { color: 'slate', icon: 'building' },
};

/**
 * Colour and icon picker for a business (Database_Design.md `business.color` / `.icon`): eight
 * tested colours and a short icon list, as radio buttons so they work with keyboard and screen readers.
 */
export function LookPicker({
  color, icon, onChange, disabled, idPrefix,
}: {
  color: BusinessColor;
  icon: BusinessIcon;
  onChange: (look: { color: BusinessColor; icon: BusinessIcon }) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <fieldset disabled={disabled}>
        <legend className="mb-1 text-sm font-medium">{t('business.color')}</legend>
        <div className="flex flex-wrap gap-2">
          {BUSINESS_COLORS.map((c) => (
            <label key={c} style={bizStyle(c)} className="relative cursor-pointer" title={t(`business.colors.${c}`)}>
              <input
                type="radio" name={`${idPrefix}-color`} value={c} checked={color === c}
                onChange={() => onChange({ color: c, icon })}
                className="peer sr-only"
                aria-label={t(`business.colors.${c}`)}
              />
              <span className="flex size-11 items-center justify-center rounded-full bg-[var(--biz)] text-white ring-offset-2 ring-offset-card peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring dark:text-background">
                {color === c && <Check aria-hidden className="size-5" strokeWidth={3} />}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={disabled}>
        <legend className="mb-1 text-sm font-medium">{t('business.icon')}</legend>
        <div className="flex flex-wrap gap-2" style={bizStyle(color)}>
          {BUSINESS_ICONS.map((i) => {
            const Icon = BUSINESS_ICON_COMPONENTS[i];
            return (
              <label key={i} className="cursor-pointer" title={t(`business.icons.${i}`)}>
                <input
                  type="radio" name={`${idPrefix}-icon`} value={i} checked={icon === i}
                  onChange={() => onChange({ color, icon: i })}
                  className="peer sr-only"
                  aria-label={t(`business.icons.${i}`)}
                />
                <span
                  className={cn(
                    'flex size-11 items-center justify-center rounded-[10px] border peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring',
                    icon === i ? 'border-[var(--biz)] bg-[var(--biz-tint)] text-[var(--biz)]' : 'bg-card text-muted-foreground',
                  )}
                >
                  <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
