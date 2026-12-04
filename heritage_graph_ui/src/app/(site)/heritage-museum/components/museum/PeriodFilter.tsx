'use client';

import { useTranslations } from 'next-intl';

import { useAtlasWords } from '@/app/(site)/atlas/components/atlas-words';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ERAS, type EraId } from '@/lib/heritage-atlas/atlas-model';

const ANY = '__any';

interface PeriodFilterProps {
  era: EraId | null;
  onEra: (era: EraId | null) => void;
  /** Records per period after search and kind, before this filter. */
  counts: Record<EraId, number>;
}

/**
 * Show one period. It filters every lens, not only the map: the exhibit's
 * Previous/Next, the time walk and the map all walk the same records.
 *
 * A menu, not a row of chips: six chips, most of them empty, used to take a
 * third of the rail's height away from the list they filter.
 */
export function PeriodFilter({ era, onEra, counts }: PeriodFilterProps) {
  const { t, eraName, eraSpan } = useAtlasWords();
  const tf = useTranslations('heritageMuseum.filters');
  return (
    <Select value={era ?? ANY} onValueChange={(v) => onEra(v === ANY ? null : (v as EraId))}>
      <SelectTrigger size="sm" aria-label={t('whenTitle')} className="w-full min-w-0 rounded-none bg-card">
        <SelectValue>{era ? eraName(era) : tf('anyPeriod')}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="rounded-none">
        <SelectItem value={ANY}>{tf('anyPeriod')}</SelectItem>
        {ERAS.map((e) => {
          const n = counts[e.id];
          return (
            <SelectItem key={e.id} value={e.id} disabled={n === 0 && era !== e.id}>
              <span className="flex w-full items-baseline gap-2">
                <span>{eraName(e.id)}</span>
                <span className="text-xs text-muted-foreground">{eraSpan(e.id)}</span>
                <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{n}</span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
