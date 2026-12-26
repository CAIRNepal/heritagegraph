'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { checkNarrator, fetchProviders, StoryApiError, type CheckReply, type ProvidersReply } from '@/lib/stories/api';
import { isLocalUrl } from '@/lib/stories/local-narrator';
import { forgetKey, getKey, hasKey, setKey, spent, type NarratorMode, type NarratorSettings } from '@/lib/stories/settings';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: NarratorSettings;
  onChange: (next: NarratorSettings) => void;
  voices: SpeechSynthesisVoice[];
  /** Open on the "your own model" fields instead of the top of the sheet. */
  focus?: 'own';
}

const LENGTHS: { id: NarratorSettings['length']; key: 'lengthShort' | 'lengthStandard' | 'lengthLong' }[] = [
  { id: 'short', key: 'lengthShort' },
  { id: 'standard', key: 'lengthStandard' },
  { id: 'long', key: 'lengthLong' },
];

const field = 'w-full border border-border bg-background px-3 py-2 text-sm';

/**
 * "Set up your narrator" (spec 010 D12): listening first, then who tells it, then a ceiling.
 * Every visitor sees step one, so the sheet reads as audio setup and not a payment wall.
 */
export function NarratorSheet({ open, onOpenChange, settings, onChange, voices, focus }: Props) {
  const t = useTranslations('storyMode.setup');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-xl overflow-y-auto"
        // The body moves focus to the key fields itself when opened for them.
        onOpenAutoFocus={focus === 'own' ? (e) => e.preventDefault() : undefined}
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-semibold">{t('title')}</DialogTitle>
          <DialogDescription>{t('lead')}</DialogDescription>
        </DialogHeader>
        <NarratorSheetBody open={open} onDone={() => onOpenChange(false)} settings={settings} onChange={onChange} voices={voices} focus={focus} />
      </DialogContent>
    </Dialog>
  );
}

interface BodyProps {
  open: boolean;
  onDone: () => void;
  settings: NarratorSettings;
  onChange: (next: NarratorSettings) => void;
  voices: SpeechSynthesisVoice[];
  focus?: 'own';
}

/** The three steps. Step one (listening) is always shown; the key field exists only for "your own model". */
export function NarratorSheetBody({ open, onDone, settings, onChange, voices, focus }: BodyProps) {
  const t = useTranslations('storyMode.setup');
  const [providers, setProviders] = useState<ProvidersReply | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [checked, setChecked] = useState<CheckReply | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [keyKept, setKeyKept] = useState(false);
  const ownRef = useRef<HTMLDivElement>(null);
  const providerRef = useRef<HTMLSelectElement>(null);
  const focused = useRef(false);

  // Arriving from "Use your own model and API key": show those fields, once per opening.
  useEffect(() => {
    if (!open) {
      focused.current = false;
      return;
    }
    if (focus !== 'own' || settings.mode !== 'own' || focused.current) return;
    // The flag is set when the move happens, so a cancelled frame (Strict Mode) retries.
    const id = requestAnimationFrame(() => {
      focused.current = true;
      ownRef.current?.scrollIntoView({ block: 'center' });
      providerRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [open, focus, settings.mode]);

  useEffect(() => {
    if (!open) return;
    setKeyKept(hasKey());
    fetchProviders().then(setProviders).catch(() => setProviders(null));
  }, [open]);

  const set = (patch: Partial<NarratorSettings>) => onChange({ ...settings, ...patch });
  const modes: { id: NarratorMode; label: string; detail: string; disabled?: boolean }[] = [
    {
      id: 'house',
      label: t('modeHouse'),
      detail: providers?.house.available ? t('houseReady') : t('houseResting'),
    },
    { id: 'template', label: t('modeTemplate'), detail: t('templateDetail') },
    { id: 'own', label: t('modeOwn'), detail: t('ownDetail') },
    { id: 'local', label: t('modeLocal'), detail: t('localDetail') },
  ];

  async function connect() {
    setBusy(true);
    setNote('');
    try {
      setKey(keyInput || getKey(), settings.remember);
      setKeyInput('');
      const r = await checkNarrator(settings.provider, getKey());
      setChecked(r);
      setKeyKept(true);
      set({ model: settings.model || r.default_model });
    } catch (e) {
      setChecked(null);
      setNote(e instanceof StoryApiError ? e.message : t('checkFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
        <section aria-labelledby="ns-listen" className="space-y-3 border-t border-border pt-4">
          <h3 id="ns-listen" className="label-caps">{t('listening')}</h3>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">{t('voice')}</span>
            <select className={field} value={settings.voiceURI} onChange={(e) => set({ voiceURI: e.target.value })}>
              <option value="">{t('voiceAuto')}</option>
              {voices.filter((v) => v.lang.toLowerCase().startsWith('en')).map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">{t('pace', { rate: settings.rate.toFixed(1) })}</span>
            <input type="range" min={0.8} max={1.5} step={0.1} value={settings.rate} onChange={(e) => set({ rate: Number(e.target.value) })} className="w-full accent-primary" />
          </label>
          <fieldset>
            <legend className="mb-1 text-sm text-muted-foreground">{t('length')}</legend>
            <div className="flex flex-wrap gap-2">
              {LENGTHS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={settings.length === l.id}
                  onClick={() => set({ length: l.id })}
                  className={cn('border px-3 py-1.5 text-sm', settings.length === l.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-foreground')}
                >
                  {t(l.key)}
                </button>
              ))}
            </div>
          </fieldset>
        </section>

        <section aria-labelledby="ns-narrator" className="space-y-3 border-t border-border pt-4">
          <h3 id="ns-narrator" className="label-caps">{t('narrator')}</h3>
          <div role="radiogroup" aria-labelledby="ns-narrator" className="grid gap-2">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={settings.mode === m.id}
                onClick={() => set({ mode: m.id })}
                className={cn('flex flex-col items-start border px-3 py-2 text-left', settings.mode === m.id ? 'border-primary bg-accent' : 'border-border hover:border-foreground')}
              >
                <span className="text-sm font-semibold">{m.label}</span>
                <span className="text-xs text-muted-foreground">{m.detail}</span>
              </button>
            ))}
          </div>

          {settings.mode === 'own' && (
            <div ref={ownRef} className="space-y-3 border border-border p-3">
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">{t('provider')}</span>
                <select ref={providerRef} className={field} value={settings.provider} onChange={(e) => { set({ provider: e.target.value, model: '' }); setChecked(null); }}>
                  {(providers?.providers ?? [{ id: settings.provider, name: settings.provider, default_model: '', price: { input: 0, output: 0 } }]).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">{t('key')}</span>
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className={field}
                  value={keyInput}
                  placeholder={keyKept ? t('keyKept') : ''}
                  onChange={(e) => setKeyInput(e.target.value)}
                />
              </label>
              <p className="text-xs text-muted-foreground">{t('keyNote')}</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={settings.remember} onChange={(e) => { set({ remember: e.target.checked }); if (getKey()) setKey(getKey(), e.target.checked); }} />
                {t('remember')}
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className={archivalPrimaryButton} disabled={busy || (!keyInput && !keyKept)} onClick={connect}>{busy ? t('checking') : t('connect')}</Button>
                {keyKept && (
                  <Button type="button" variant="outline" className={archivalSecondaryButton} onClick={() => { forgetKey(); setKeyKept(false); setChecked(null); }}>{t('forget')}</Button>
                )}
              </div>
              {note && <p role="alert" className="text-sm text-destructive">{note}</p>}
              {checked && (
                <div className="space-y-2 text-sm" aria-live="polite">
                  <p>{t('connected', { model: settings.model || checked.default_model, cost: checked.estimate_per_story_usd.toFixed(4) })}</p>
                  <select className={field} aria-label={t('model')} value={settings.model || checked.default_model} onChange={(e) => set({ model: e.target.value })}>
                    {checked.models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}

          {settings.mode === 'local' && (
            <div className="space-y-3 border border-border p-3">
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">{t('localUrl')}</span>
                <input className={field} value={settings.localUrl} onChange={(e) => set({ localUrl: e.target.value })} />
              </label>
              {!isLocalUrl(settings.localUrl) && <p role="alert" className="text-sm text-destructive">{t('localUrlBad')}</p>}
              <label className="block text-sm">
                <span className="mb-1 block text-muted-foreground">{t('localModel')}</span>
                <input className={field} value={settings.localModel} placeholder="llama3.2" onChange={(e) => set({ localModel: e.target.value })} />
              </label>
              <p className="text-xs text-muted-foreground">{t('localNote')}</p>
            </div>
          )}
        </section>

        {settings.mode === 'own' && (
          <section aria-labelledby="ns-ceiling" className="space-y-2 border-t border-border pt-4">
            <h3 id="ns-ceiling" className="label-caps">{t('ceiling')}</h3>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">{t('ceilingLead', { amount: settings.ceilingUsd.toFixed(2) })}</span>
              <input type="range" min={0.01} max={1} step={0.01} value={settings.ceilingUsd} onChange={(e) => set({ ceilingUsd: Number(e.target.value) })} className="w-full accent-primary" />
            </label>
            <p className="text-sm" aria-live="polite">{t('spent', { amount: spent().toFixed(4) })}</p>
          </section>
        )}

        <div className="flex justify-end border-t border-border pt-4">
          <Button type="button" className={archivalPrimaryButton} onClick={onDone}>{t('done')}</Button>
        </div>
    </>
  );
}
