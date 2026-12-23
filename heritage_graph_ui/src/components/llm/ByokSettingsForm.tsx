'use client';

import { useTranslations } from 'next-intl';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import { HgIcon } from '@/components/hg-icon';
import { useByokErrorMessage } from '@/components/llm/use-byok-error-message';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { byokChat, listByokModels } from '@/lib/llm/byok-client';
import { BYOK_PROVIDERS, byokProvider, DEFAULT_BYOK_PROVIDER_ID } from '@/lib/llm/byok-providers';
import { useByokStore, type ByokConfig } from '@/lib/llm/byok-store';
import { archivalPrimaryButton, archivalSecondaryButton, archivalTextLink } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

interface ByokSettingsFormProps {
  /** Re-reads the saved settings when this turns true (a dialog opening). */
  active: boolean;
  /** Called after Save or Remove. */
  onDone: () => void;
  /** Narrow layout for the chat panel. */
  compact?: boolean;
  /** The "use my key" switch; off where the caller offers its own choice. */
  showEnableSwitch?: boolean;
}

type Probe = { state: 'idle' | 'busy' } | { state: 'ok'; text: string } | { state: 'error'; text: string };

function draftFrom(config: ByokConfig | null): ByokConfig {
  if (config) return config;
  const p = byokProvider(DEFAULT_BYOK_PROVIDER_ID);
  return { providerId: p.id, baseUrl: p.baseUrl, apiStyle: p.apiStyle, apiKey: '', model: p.modelHint, remember: false };
}

function validBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    // Plain http only for a server on this computer.
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname));
  } catch {
    return false;
  }
}

/**
 * The bring-your-own-key fields: provider, base URL, API key and model, with
 * Test and Save. Used in the settings dialog and inside the assistant panel.
 */
export function ByokSettingsForm({
  active,
  onDone,
  compact = false,
  showEnableSwitch = true,
}: ByokSettingsFormProps) {
  const t = useTranslations('byok');
  const errorMessage = useByokErrorMessage();
  const { config, enabled, save, setEnabled, clear } = useByokStore();
  const [draft, setDraft] = useState<ByokConfig>(() => draftFrom(config));
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [probe, setProbe] = useState<Probe>({ state: 'idle' });
  const ids = useId();
  const provider = byokProvider(draft.providerId);

  useEffect(() => {
    if (!active) return;
    setDraft(draftFrom(config));
    setProbe({ state: 'idle' });
    setShowKey(false);
    setModels([]);
  }, [active, config]);

  const set = <K extends keyof ByokConfig>(key: K, value: ByokConfig[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setProbe({ state: 'idle' });
  };

  const pickProvider = (id: string) => {
    const p = byokProvider(id);
    setDraft((d) => ({
      ...d,
      providerId: p.id,
      baseUrl: p.id === 'custom' ? d.baseUrl : p.baseUrl,
      apiStyle: p.apiStyle,
      model: p.modelHint,
    }));
    setModels([]);
    setProbe({ state: 'idle' });
  };

  const urlOk = validBaseUrl(draft.baseUrl);
  const keyOk = !provider.needsKey || draft.apiKey.trim().length > 0;
  const complete = urlOk && keyOk && draft.model.trim().length > 0;
  let host = '';
  try {
    host = new URL(draft.baseUrl).host;
  } catch {
    /* shown as invalid below */
  }

  const loadModels = async () => {
    setProbe({ state: 'busy' });
    try {
      const list = await listByokModels(draft);
      setModels(list);
      setProbe(list.length ? { state: 'ok', text: t('modelsFound', { count: list.length }) } : { state: 'error', text: t('noModels') });
    } catch (e) {
      setProbe({ state: 'error', text: errorMessage(e) });
    }
  };

  const test = async () => {
    setProbe({ state: 'busy' });
    try {
      await byokChat({
        config: draft,
        system: 'Reply with the single word: ready',
        messages: [{ role: 'user', content: 'ping' }],
        maxTokens: 16,
        timeoutMs: 30_000,
      });
      setProbe({ state: 'ok', text: t('testOk') });
    } catch (e) {
      setProbe({ state: 'error', text: errorMessage(e) });
    }
  };

  const onSave = () => {
    save({ ...draft, baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey.trim(), model: draft.model.trim() });
    onDone();
  };

  const onRemove = () => {
    clear();
    onDone();
  };

  return (
    <div className={cn('grid', compact ? 'gap-3 text-sm' : 'gap-4')}>
    {/* Where the key goes is the reason to trust this form, so it leads. */}
    <div className="flex gap-2.5 border border-border bg-muted px-3 py-2.5 text-xs leading-relaxed">
      <HgIcon name="provenance" size={16} className="mt-0.5 shrink-0 text-secondary-foreground" />
      <p>{host ? t('privacy', { host }) : t('privacyNoHost')}</p>
    </div>

    {config && showEnableSwitch && (
      <div className="flex items-center justify-between gap-3 border border-border px-3 py-2">
        <Label htmlFor={`${ids}-enabled`} className="text-sm">
          {t('useMine')}
        </Label>
        <Switch id={`${ids}-enabled`} checked={enabled} onCheckedChange={setEnabled} />
      </div>
    )}

    <div className={cn('grid', compact ? 'gap-3' : 'gap-4')}>
      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-provider`}>{t('provider')}</Label>
        <Select value={draft.providerId} onValueChange={pickProvider}>
          <SelectTrigger id={`${ids}-provider`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BYOK_PROVIDERS.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-url`}>{t('baseUrl')}</Label>
        <Input
          id={`${ids}-url`}
          value={draft.baseUrl}
          onChange={(e) => set('baseUrl', e.target.value)}
          placeholder="https://api.example.com/v1"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={draft.baseUrl !== '' && !urlOk}
          className="font-mono text-xs"
        />
        {draft.baseUrl !== '' && !urlOk && <p className="text-xs text-destructive">{t('baseUrlInvalid')}</p>}
        {provider.id === 'custom' && draft.baseUrl === '' && (
          <p className="text-xs text-muted-foreground">{t('customHint')}</p>
        )}
        {provider.id === 'ollama' && <p className="text-xs text-muted-foreground">{t('ollamaHint')}</p>}
      </div>

      {provider.id !== 'ollama' && (
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor={`${ids}-key`}>
              {t('apiKey')}
              {!provider.needsKey && <span className="ml-1 font-normal text-muted-foreground">{t('optional')}</span>}
            </Label>
            {provider.keyUrl && (
              <a href={provider.keyUrl} target="_blank" rel="noreferrer noopener" className={cn(archivalTextLink, 'text-xs')}>
                {t('getKey', { provider: provider.name })}
              </a>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              id={`${ids}-key`}
              type={showKey ? 'text' : 'password'}
              value={draft.apiKey}
              onChange={(e) => set('apiKey', e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
            />
            {compact ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-9 shrink-0"
                onClick={() => setShowKey((v) => !v)}
                aria-pressed={showKey}
                aria-label={showKey ? t('hideKey') : t('showKey')}
                title={showKey ? t('hideKey') : t('showKey')}
              >
                {showKey ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(archivalSecondaryButton, 'shrink-0')}
                onClick={() => setShowKey((v) => !v)}
                aria-pressed={showKey}
              >
                {showKey ? t('hideKey') : t('showKey')}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-model`}>{t('model')}</Label>
        <div className="flex gap-2">
          <Input
            id={`${ids}-model`}
            value={draft.model}
            onChange={(e) => set('model', e.target.value)}
            placeholder={provider.modelHint || 'model-id'}
            list={`${ids}-models`}
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
          />
          {!compact && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(archivalSecondaryButton, 'shrink-0')}
              onClick={loadModels}
              disabled={!urlOk || probe.state === 'busy'}
            >
              {t('listModels')}
            </Button>
          )}
        </div>
        {compact && (
          <button
            type="button"
            onClick={loadModels}
            disabled={!urlOk || probe.state === 'busy'}
            className={cn(archivalTextLink, 'w-fit text-xs disabled:opacity-50')}
          >
            {t('listModels')}
          </button>
        )}
        <datalist id={`${ids}-models`}>
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </div>

      <div className="flex items-start gap-2">
        <Checkbox
          id={`${ids}-remember`}
          checked={draft.remember}
          onCheckedChange={(v) => set('remember', v === true)}
          className="mt-0.5"
        />
        <div className="grid gap-0.5">
          <Label htmlFor={`${ids}-remember`} className="text-sm">
            {t('remember')}
          </Label>
          <p className="text-xs text-muted-foreground">{t('rememberHint')}</p>
        </div>
      </div>

      {probe.state !== 'idle' && (
        <p
          role="status"
          className={cn(
            'flex items-start gap-2 text-sm',
            probe.state === 'error' && 'text-destructive',
            probe.state === 'ok' && 'text-success',
            probe.state === 'busy' && 'text-muted-foreground',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'mt-1.5 size-2 shrink-0 rounded-full',
              probe.state === 'error' && 'bg-destructive',
              probe.state === 'ok' && 'bg-success',
              probe.state === 'busy' && 'animate-pulse bg-muted-foreground motion-reduce:animate-none',
            )}
          />
          {probe.state === 'ok' || probe.state === 'error' ? probe.text : t('checking')}
        </p>
      )}
    </div>

    <div className={cn('flex flex-wrap items-center gap-2', compact ? 'justify-between' : 'justify-between pt-2')}>
      {config ? (
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} className="text-destructive">
          {t('remove')}
        </Button>
      ) : (
        <span />
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={archivalSecondaryButton}
          onClick={test}
          disabled={!complete || probe.state === 'busy'}
        >
          {t('test')}
        </Button>
        <Button type="button" size="sm" className={archivalPrimaryButton} onClick={onSave} disabled={!complete}>
          {t('save')}
        </Button>
      </div>
    </div>
    </div>
  );
}
