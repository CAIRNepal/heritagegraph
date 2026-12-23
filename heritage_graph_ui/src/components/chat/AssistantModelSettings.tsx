'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';

import { ByokSettingsForm } from '@/components/llm/ByokSettingsForm';
import { HgIcon } from '@/components/hg-icon';
import { useByokStore } from '@/lib/llm/byok-store';
import { cn } from '@/lib/utils';

interface AssistantModelSettingsProps {
  onClose: () => void;
}

type Source = 'site' | 'own';

/**
 * The assistant's model settings, inside the chat panel: which model answers
 * (HeritageGraph's, or the visitor's own provider), and for their own one the
 * provider, base URL, API key and model.
 */
export function AssistantModelSettings({ onClose }: AssistantModelSettingsProps) {
  const t = useTranslations('chat');
  const { config, enabled, setEnabled } = useByokStore();
  const [source, setSource] = useState<Source>(config && enabled ? 'own' : 'site');

  const choose = (next: Source) => {
    setSource(next);
    // A saved key switches on and off at once; a new one waits for Save.
    if (config) setEnabled(next === 'own');
  };

  const options: { id: Source; label: string; hint: string; icon: 'stupa' | 'settings' }[] = [
    { id: 'site', label: t('sourceSite'), hint: t('sourceSiteHint'), icon: 'stupa' },
    { id: 'own', label: t('sourceOwn'), hint: t('sourceOwnHint'), icon: 'settings' },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-3">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[12px] font-semibold text-foreground">{t('modelSettings')}</p>
        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronLeft size={12} aria-hidden />
          {t('backToChat')}
        </button>
      </div>

      <div role="radiogroup" aria-label={t('modelSettings')} className="grid grid-cols-2 gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={source === o.id}
            onClick={() => choose(o.id)}
            className={cn(
              'flex flex-col items-start gap-1 border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              source === o.id ? 'border-primary bg-accent' : 'border-border hover:border-foreground'
            )}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
              <HgIcon name={o.icon} size={13} className="text-primary" />
              {o.label}
            </span>
            <span className="text-[11px] leading-snug text-muted-foreground">{o.hint}</span>
          </button>
        ))}
      </div>

      {source === 'site' ? (
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">{t('sourceSiteBody')}</p>
      ) : (
        <div className="mt-3">
          <ByokSettingsForm active onDone={onClose} compact showEnableSwitch={false} />
        </div>
      )}
    </div>
  );
}
